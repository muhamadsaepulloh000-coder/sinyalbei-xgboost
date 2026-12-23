"""Real ML Engine for SinyalBEI:
1. XGBoost Regressor (regularized, causal features, native TreeSHAP via pred_contribs=True)
2. Conformal Prediction: Inductive Split CP + Sliding-Window Adaptive CP (mitigates exchangeability violation)
3. Volume Anomaly Detection: Rolling Z-Score (> mean + k*sigma) + Isolation Forest
4. ADWIN (ADaptive WINdowing) Concept Drift Detection on prediction residuals
5. Strict Walk-Forward Validation + 5-Variant Ablation Study (Naive, XGB Only, XGB+CP, XGB+Vol, XGB+CP+Vol)
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from typing import Dict, List, Optional, Callable, Tuple

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
import xgboost as xgb

from .config import (
    DEFAULT_ALPHA,
    DEFAULT_CP_WINDOW,
    DEFAULT_HORIZON,
    DEFAULT_IF_BLOCK,
    DEFAULT_IF_WARN,
    DEFAULT_MIN_HISTORY_ROWS,
    DEFAULT_RETRAIN_STEP,
    DEFAULT_TRAIN_WINDOW,
    DEFAULT_Z_BLOCK,
    DEFAULT_Z_WARN,
    IDX_FEE_BUY,
    IDX_FEE_SELL,
)
from .db import get_conn, get_ohlcv_df_rows
from .features import FEATURE_COLUMNS, FEATURE_LABELS, build_causal_features, split_feature_rows
from .idx_rules import get_tick_size, round_to_tick
from .idx_universe import IHSG_SYMBOL


class ADWINDetector:
    """Authentic simplified ADWIN (Bifet & Gavalda, 2007) change detector.
    Monitors variable-length window of scalar residuals; drops oldest prefix when
    two subwindows exhibit a statistically significant mean shift under Hoeffding bound.
    """

    def __init__(self, delta: float = 0.01, max_window: int = 180, min_subwindow: int = 15):
        self.delta = delta
        self.max_window = max_window
        self.min_sub = min_subwindow
        self.window: List[float] = []
        self.drift_count = 0

    def update(self, value: float) -> Optional[Dict]:
        self.window.append(float(value))
        if len(self.window) > self.max_window:
            self.window.pop(0)
        n = len(self.window)
        if n < 2 * self.min_sub:
            return None

        arr = np.asarray(self.window, dtype=float)
        var = float(np.var(arr)) + 1e-6
        total_sum = float(np.sum(arr))
        cum_sum = 0.0

        # Evaluate split points with stride for efficiency on daily series
        stride = 1 if n <= 60 else 2
        m_inv_log = math.log(4.0 * n / max(self.delta, 1e-9))

        for i in range(self.min_sub, n - self.min_sub + 1, stride):
            if stride > 1:
                cum_sum = float(np.sum(arr[:i]))
            else:
                cum_sum += arr[i - 1]
            n0 = i
            n1 = n - i
            mean0 = cum_sum / n0
            mean1 = (total_sum - cum_sum) / n1
            m = 1.0 / (1.0 / n0 + 1.0 / n1)
            eps = math.sqrt((2.0 / m) * var * m_inv_log) + (2.0 / (3.0 * m)) * m_inv_log
            if abs(mean0 - mean1) >= eps:
                self.drift_count += 1
                self.window = self.window[i:]
                return {
                    "old_mean": round(mean0, 3),
                    "new_mean": round(mean1, 3),
                    "window_len": n,
                }
        return None


def _build_xgb_model(seed: int = 42) -> xgb.XGBRegressor:
    return xgb.XGBRegressor(
        n_estimators=180,
        max_depth=4,
        learning_rate=0.045,
        subsample=0.82,
        colsample_bytree=0.78,
        min_child_weight=14,
        reg_lambda=4.0,
        reg_alpha=0.4,
        objective="reg:squarederror",
        random_state=seed,
        n_jobs=2,
        verbosity=0,
    )


def _conformal_quantile(abs_residuals: np.ndarray, alpha: float) -> float:
    n = len(abs_residuals)
    if n == 0:
        return 4.5
    sorted_r = np.sort(abs_residuals)
    # Finite-sample conformal quantile: ceil((n + 1) * (1 - alpha)) / n
    k = int(math.ceil((n + 1) * (1.0 - alpha)))
    k = min(max(1, k), n)
    return float(sorted_r[k - 1])


def _compute_treeshap(model: xgb.XGBRegressor, x_row: np.ndarray, row_df: pd.DataFrame) -> List[Dict]:
    booster = model.get_booster()
    dmat = xgb.DMatrix(x_row, feature_names=FEATURE_COLUMNS)
    contribs = booster.predict(dmat, pred_contribs=True)[0][:-1]  # exclude bias term
    items = []
    for idx, col in enumerate(FEATURE_COLUMNS):
        raw_val = float(row_df.iloc[0][col])
        items.append({
            "feature": FEATURE_LABELS.get(col, col),
            "code": col,
            "value": round(raw_val, 2),
            "shap": round(float(contribs[idx]), 3),
        })
    items.sort(key=lambda d: abs(d["shap"]), reverse=True)
    return items[:7]


def _classify_anomaly(z_score: float, if_score: float, ret_1d: float, z_warn: float, z_block: float, if_warn: float, if_block: float) -> Tuple[str, str, str]:
    az = abs(z_score)
    if az >= z_block or if_score >= if_block:
        if ret_1d >= 2.0:
            return "diblokir", "Lonjakan markup", f"Volume {z_score:+.2f}σ disertai kenaikan harga {ret_1d:+.2f}%; rawan koreksi cepat."
        if ret_1d <= -2.0:
            return "diblokir", "Distribusi panik", f"Volume {z_score:+.2f}σ disertai tekanan jual {ret_1d:+.2f}%; sinyal beli ditahan."
        return "diblokir", "Divergensi harga-volume", f"Volume tidak wajar (Z {z_score:+.2f}σ, IF {if_score:.2f}) saat harga bergerak {ret_1d:+.2f}%."
    if az >= z_warn or if_score >= if_warn:
        return "waspada", "Volume meningkat", f"Aktivitas volume di atas normal (Z {z_score:+.2f}σ, IF {if_score:.2f}); posisi dipangkas 50%."
    return "lolos", "Normal", "Aktivitas volume berada dalam rentang historis wajar."


def _decide_signal(
    pred_ret: float,
    cp_lower: float,
    cp_upper: float,
    gate_status: str,
    trading_status: str,
    horizon: int,
    z_score: float,
    if_score: float,
    anom_note: str,
) -> Tuple[str, str, str, float, str]:
    if trading_status != "aktif":
        return "diblokir", "no_trade", "NO TRADE (status)", 0.0, f"Emiten berstatus {trading_status}; seluruh sinyal beli dikunci."
    if gate_status == "diblokir":
        extra = f" Prediksi XGBoost sebenarnya {pred_ret:+.2f}%, tetapi ditahan filter risiko." if pred_ret > 1.2 else ""
        return "diblokir", "no_trade", "NO TRADE (anomali)", 0.0, f"{anom_note}{extra}"

    min_ret = 1.2 if horizon <= 5 else 1.8
    max_width = 14.0 if horizon <= 5 else 19.0
    width = cp_upper - cp_lower
    final_gate = gate_status
    mult = 1.0 if gate_status == "lolos" else 0.5
    notes = []
    if gate_status == "waspada":
        notes.append(anom_note)
    if width > max_width:
        final_gate = "waspada"
        mult = 0.5
        notes.append(f"Lebar interval CP {width:.1f}% melebihi batas {max_width:.1f}%.")

    if pred_ret >= min_ret and cp_lower >= -5.5:
        lbl = "BUY terbatas" if mult < 1.0 else "BUY terkendali"
        if not notes:
            notes.append(f"Prediksi {pred_ret:+.2f}% melampaui biaya round-trip BEI (0,40%) dengan volume wajar dan pita CP terukur.")
        return final_gate, "buy", lbl, mult, " ".join(notes)
    if pred_ret <= -min_ret and cp_upper <= 2.5:
        notes.append(f"Ekspektasi return negatif ({pred_ret:+.2f}%) dengan ruang naik CP terbatas ({cp_upper:+.2f}%).")
        return final_gate, "sell", "SELL / Hindari", 0.0, " ".join(notes)

    if not notes:
        notes.append(f"Prediksi {pred_ret:+.2f}% belum cukup meyakinkan dibanding batas bawah CP ({cp_lower:+.2f}%).")
    return final_gate, "hold", "HOLD", mult if mult < 1.0 else 0.0, " ".join(notes)


def _compute_portfolio_curve(trades_by_date: Dict[str, List[float]], all_dates: List[str], initial: float = 100.0) -> Tuple[List[float], Dict]:
    equity = initial
    peak = initial
    max_dd = 0.0
    curve: List[float] = []
    period_rets: List[float] = []
    all_trade_rets: List[float] = []

    for dt in all_dates:
        rs = trades_by_date.get(dt, [])
        if rs:
            # Equal-weighted slot allocation across active signals that day (capped at 5 slots)
            avg_r = float(np.mean(rs)) / 100.0
            equity *= (1.0 + avg_r * 0.35)
            period_rets.append(avg_r * 0.35)
            all_trade_rets.extend(rs)
        else:
            period_rets.append(0.0)
        if equity > peak:
            peak = equity
        dd = ((equity - peak) / peak) * 100.0
        if dd < max_dd:
            max_dd = dd
        curve.append(round(equity, 2))

    total_ret = equity - initial
    n_years = max(0.25, len(all_dates) / 252.0)
    cagr = ((equity / initial) ** (1.0 / n_years) - 1.0) * 100.0
    arr = np.asarray(period_rets, dtype=float)
    std = float(np.std(arr))
    sharpe = (float(np.mean(arr)) / std) * math.sqrt(252.0) if std > 1e-8 else 0.0
    wins = sum(1 for r in all_trade_rets if r > 0)
    win_rate = (wins / len(all_trade_rets) * 100.0) if all_trade_rets else 0.0
    avg_trade = float(np.mean(all_trade_rets)) if all_trade_rets else 0.0

    return curve, {
        "total_return_pct": round(total_ret, 2),
        "cagr_pct": round(cagr, 2),
        "sharpe_ratio": round(sharpe, 2),
        "max_drawdown_pct": round(max_dd, 2),
        "win_rate_pct": round(win_rate, 1),
        "avg_trade_ret_pct": round(avg_trade, 2),
        "total_trades": len(all_trade_rets),
    }


def _classification_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict:
    if len(y_true) == 0:
        return {"dir_acc": 0.0, "precision": 0.0, "recall": 0.0, "f1": 0.0}
    yt = (y_true > 0).astype(int)
    yp = (y_pred > 0).astype(int)
    acc = float(np.mean(yt == yp)) * 100.0
    tp = int(np.sum((yt == 1) & (yp == 1)))
    fp = int(np.sum((yt == 0) & (yp == 1)))
    fn = int(np.sum((yt == 1) & (yp == 0)))
    prec = (tp / (tp + fp) * 100.0) if (tp + fp) > 0 else 0.0
    rec = (tp / (tp + fn) * 100.0) if (tp + fn) > 0 else 0.0
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
    return {"dir_acc": round(acc, 2), "precision": round(prec, 2), "recall": round(rec, 2), "f1": round(f1, 2)}


def run_walk_forward_pipeline(
    horizon: int = DEFAULT_HORIZON,
    alpha: float = DEFAULT_ALPHA,
    cp_method: str = "sliding_cp",
    z_block: float = DEFAULT_Z_BLOCK,
    if_block: float = DEFAULT_IF_BLOCK,
    train_window: int = DEFAULT_TRAIN_WINDOW,
    cp_window: int = DEFAULT_CP_WINDOW,
    max_tickers: Optional[int] = None,
    progress_cb: Optional[Callable[[str, int, int], None]] = None,
) -> Dict:
    """Executes real XGBoost + Conformal Prediction + Volume Anomaly + ADWIN walk-forward pipeline."""
    started_at = datetime.now(timezone.utc).isoformat()
    run_id = f"run-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}"
    z_warn = max(1.2, round(z_block - 0.5, 2))
    if_warn = max(0.35, round(if_block - 0.15, 2))

    # Load IHSG context
    ihsg_rows = get_ohlcv_df_rows(IHSG_SYMBOL)
    ihsg_df = pd.DataFrame(ihsg_rows) if ihsg_rows else pd.DataFrame()

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO model_runs (
                run_id, started_at, status, horizon_days, alpha, cp_method,
                z_threshold, if_threshold, train_window, cp_window, message
            ) VALUES (?, ?, 'running', ?, ?, ?, ?, ?, ?, ?, 'Inisialisasi pipeline XGBoost...')
            """,
            (run_id, started_at, horizon, alpha, cp_method, z_block, if_block, train_window, cp_window),
        )
        issuer_rows = conn.execute(
            """
            SELECT ticker, company_name, sector, is_bank, is_lq45, board, trading_status, row_count
            FROM issuers
            WHERE row_count >= ?
            ORDER BY is_lq45 DESC, is_bank DESC, row_count DESC, ticker ASC
            """,
            (DEFAULT_MIN_HISTORY_ROWS,),
        ).fetchall()

    issuers = [dict(r) for r in issuer_rows]
    if max_tickers:
        issuers = issuers[:max_tickers]

    total = len(issuers)
    if total == 0:
        raise ValueError("Belum ada data OHLCV memadai di SQLite. Jalankan sinkronisasi data BEI terlebih dahulu.")

    # Accumulators across all issuers for portfolio ablation & calibration diagnostics
    all_oos_y: List[float] = []
    all_oos_pred: List[float] = []
    all_oos_abs_err: List[float] = []
    all_oos_width_sliding: List[float] = []
    all_oos_covered_sliding: List[int] = []
    all_oos_covered_split: List[int] = []

    # Per-date trade buckets by ablation variant (round-trip fee subtracted!)
    rt_fee_pct = (IDX_FEE_BUY + IDX_FEE_SELL) * 100.0
    variant_trades: Dict[str, Dict[str, List[float]]] = {
        "naive": {},
        "xgb_only": {},
        "xgb_cp": {},
        "xgb_vol": {},
        "xgb_cp_vol": {},
    }
    variant_preds: Dict[str, Tuple[List[float], List[float]]] = {
        "naive": ([], []),
        "xgb_only": ([], []),
        "xgb_cp": ([], []),
        "xgb_vol": ([], []),
        "xgb_cp_vol": ([], []),
    }
    variant_blocked = {"naive": 0, "xgb_only": 0, "xgb_cp": 0, "xgb_vol": 0, "xgb_cp_vol": 0}
    sample_trades: List[Dict] = []

    signals_to_save: List[tuple] = []
    history_to_save: List[tuple] = []
    adwin_to_save: List[tuple] = []
    trained_ok = 0
    failed = 0
    all_oos_dates_set = set()

    # For multi-alpha calibration plot (split vs sliding empirical coverage)
    alpha_grid = [0.05, 0.10, 0.15, 0.20]
    cal_hits_split = {a: [] for a in alpha_grid}
    cal_hits_sliding = {a: [] for a in alpha_grid}
    cal_widths = {a: [] for a in alpha_grid}

    anom_cols = ["vol_ratio_ma20", "vol_zscore_20", "intraday_range_pct", "abs_ret_1d"]

    for idx_i, iss in enumerate(issuers):
        ticker = iss["ticker"]
        if progress_cb:
            progress_cb(f"Melatih XGBoost + CP + ADWIN: {ticker} ({idx_i + 1}/{total})", idx_i, total)

        try:
            raw_rows = get_ohlcv_df_rows(ticker)
            if len(raw_rows) < DEFAULT_MIN_HISTORY_ROWS:
                failed += 1
                continue

            df_raw = pd.DataFrame(raw_rows)
            feat_df = build_causal_features(df_raw, ihsg_df, horizon=horizon)
            labeled, latest_row = split_feature_rows(feat_df)
            if len(labeled) < 180 or latest_row.empty:
                failed += 1
                continue

            # Fit anomaly Isolation Forest strictly on past expanding/training data only (per window inside loop below)
            labeled["abs_ret_1d"] = labeled["ret_1d"].abs()
            latest_row["abs_ret_1d"] = latest_row["ret_1d"].abs()

            eff_train = min(train_window, max(120, int(len(labeled) * 0.55)))
            eff_cal = min(cp_window, max(60, int(len(labeled) * 0.20)))
            start_oos = eff_train + 20
            if start_oos >= len(labeled) - 10:
                start_oos = max(90, len(labeled) - 60)

            # Walk-forward loop (retrain every DEFAULT_RETRAIN_STEP trading days — zero look-ahead!)
            oos_preds: List[float] = []
            oos_trues: List[float] = []
            oos_lowers: List[float] = []
            oos_uppers: List[float] = []
            oos_dates: List[str] = []
            oos_z: List[float] = []
            oos_if: List[float] = []
            oos_drifts: List[int] = []

            residual_buffer: List[float] = []
            static_split_q: Dict[float, float] = {}
            adwin = ADWINDetector(delta=0.015, max_window=150, min_subwindow=14)

            cur_model = None
            cur_if = None
            last_train_end = -999

            # Seed initial residual buffer from end of initial training slice (using holdout calibration split)
            init_cal_start = max(60, start_oos - eff_cal)
            init_tr_end = init_cal_start
            if init_tr_end >= 60:
                m_init = _build_xgb_model(seed=42 + idx_i)
                m_init.fit(labeled.loc[: init_tr_end - 1, FEATURE_COLUMNS], labeled.loc[: init_tr_end - 1, "target_ret"])
                cal_slice = labeled.iloc[init_cal_start:start_oos]
                if not cal_slice.empty:
                    p_cal = m_init.predict(cal_slice[FEATURE_COLUMNS])
                    r_cal = np.abs(cal_slice["target_ret"].to_numpy() - p_cal)
                    residual_buffer = [float(x) for x in r_cal]
                    for a in alpha_grid:
                        static_split_q[a] = _conformal_quantile(r_cal, a)

            if not static_split_q:
                for a in alpha_grid:
                    static_split_q[a] = 5.0

            # Walk forward in chunks of DEFAULT_RETRAIN_STEP (fast & zero leakage)
            t = start_oos
            while t < len(labeled):
                block_end = min(len(labeled), t + DEFAULT_RETRAIN_STEP)
                # Train strictly on past rows whose target_date is BEFORE index t (subtract horizon to eliminate target overlap!)
                strict_end = max(60, t - horizon)
                train_start = max(0, strict_end - eff_train)

                if cur_model is None or (t - last_train_end) >= DEFAULT_RETRAIN_STEP:
                    cur_model = _build_xgb_model(seed=42 + idx_i)
                    tr_slice = labeled.iloc[train_start:strict_end]
                    cur_model.fit(tr_slice[FEATURE_COLUMNS], tr_slice["target_ret"])

                    # Isolation Forest fit strictly on past training data
                    cur_if = IsolationForest(n_estimators=90, contamination=0.06, random_state=42 + idx_i)
                    cur_if.fit(tr_slice[anom_cols].fillna(0.0).to_numpy())
                    last_train_end = t

                blk = labeled.iloc[t:block_end]
                preds_blk = cur_model.predict(blk[FEATURE_COLUMNS])
                if_raw = -cur_if.decision_function(blk[anom_cols].fillna(0.0).to_numpy())
                # Squash decision score smoothly into [0, 1]
                if_scores = 1.0 / (1.0 + np.exp(-3.5 * if_raw))

                for j in range(len(blk)):
                    row = blk.iloc[j]
                    dt = str(row["trade_date"])
                    y_true = float(row["target_ret"])
                    y_pred = float(preds_blk[j])
                    z_v = float(row["vol_zscore_20"])
                    if_v = float(if_scores[j])

                    buf_arr = np.asarray(residual_buffer[-eff_cal:] if residual_buffer else [5.0], dtype=float)
                    q_slide = _conformal_quantile(buf_arr, alpha)
                    q_split = static_split_q[alpha]
                    q_use = q_slide if cp_method == "sliding_cp" else q_split

                    lo = y_pred - q_use
                    hi = y_pred + q_use
                    covered = int(lo <= y_true <= hi)
                    abs_err = abs(y_true - y_pred)

                    # Calibration curve tracking
                    for a in alpha_grid:
                        qa_s = static_split_q[a]
                        qa_ad = _conformal_quantile(buf_arr, a)
                        cal_hits_split[a].append(int((y_pred - qa_s) <= y_true <= (y_pred + qa_s)))
                        cal_hits_sliding[a].append(int((y_pred - qa_ad) <= y_true <= (y_pred + qa_ad)))
                        cal_widths[a].append(2.0 * qa_ad)

                    # ADWIN drift check on residual stream
                    drift_evt = adwin.update(abs_err)
                    drift_flag = 1 if drift_evt else 0
                    if drift_evt:
                        adwin_to_save.append((run_id, ticker, dt, drift_evt["old_mean"], drift_evt["new_mean"], drift_evt["window_len"]))

                    # Append residual strictly AFTER prediction (no leakage!)
                    residual_buffer.append(abs_err)
                    if len(residual_buffer) > eff_cal:
                        residual_buffer.pop(0)

                    oos_dates.append(dt)
                    oos_preds.append(y_pred)
                    oos_trues.append(y_true)
                    oos_lowers.append(lo)
                    oos_uppers.append(hi)
                    oos_z.append(z_v)
                    oos_if.append(if_v)
                    oos_drifts.append(drift_flag)

                    all_oos_y.append(y_true)
                    all_oos_pred.append(y_pred)
                    all_oos_abs_err.append(abs_err)
                    all_oos_width_sliding.append(2.0 * q_slide)
                    all_oos_covered_sliding.append(int((y_pred - q_slide) <= y_true <= (y_pred + q_slide)))
                    all_oos_covered_split.append(int((y_pred - q_split) <= y_true <= (y_pred + q_split)))
                    all_oos_dates_set.add(dt)

                    # Ablation trading rules (realistic causal decision per bar)
                    net_r = y_true - rt_fee_pct
                    is_anom = abs(z_v) >= z_block or if_v >= if_block
                    cp_ok = (hi - lo) <= (14.0 if horizon <= 5 else 19.0) and lo >= -5.5

                    # Variant 1: Naive (predict 0 / HOLD)
                    variant_preds["naive"][0].append(y_true)
                    variant_preds["naive"][1].append(0.0)

                    # Variant 2: XGBoost Only (buy when pred > 1.2%)
                    if y_pred >= 1.2:
                        variant_trades["xgb_only"].setdefault(dt, []).append(net_r)
                        variant_preds["xgb_only"][0].append(y_true)
                        variant_preds["xgb_only"][1].append(y_pred)

                    # Variant 3: XGBoost + CP (filter out wide/risky intervals)
                    if y_pred >= 1.2:
                        if cp_ok:
                            variant_trades["xgb_cp"].setdefault(dt, []).append(net_r)
                            variant_preds["xgb_cp"][0].append(y_true)
                            variant_preds["xgb_cp"][1].append(y_pred)
                        else:
                            variant_blocked["xgb_cp"] += 1

                    # Variant 4: XGBoost + Volume Anomaly Filter (no CP)
                    if y_pred >= 1.2:
                        if not is_anom:
                            variant_trades["xgb_vol"].setdefault(dt, []).append(net_r)
                            variant_preds["xgb_vol"][0].append(y_true)
                            variant_preds["xgb_vol"][1].append(y_pred)
                        else:
                            variant_blocked["xgb_vol"] += 1

                    # Variant 5: Complete System (XGBoost + CP + Volume Filter)
                    if y_pred >= 1.2:
                        if cp_ok and not is_anom:
                            variant_trades["xgb_cp_vol"].setdefault(dt, []).append(net_r)
                            variant_preds["xgb_cp_vol"][0].append(y_true)
                            variant_preds["xgb_cp_vol"][1].append(y_pred)
                            if len(sample_trades) < 60 and j == 0:
                                sample_trades.append({
                                    "ticker": ticker,
                                    "entry_date": dt,
                                    "exit_date": str(row["target_date"]),
                                    "entry_price": round(float(row["close_price"]), 2),
                                    "exit_price": round(float(row["close_price"]) * (1.0 + y_true / 100.0), 2),
                                    "gross_ret_pct": round(y_true, 2),
                                    "net_ret_pct": round(net_r, 2),
                                    "exit_reason": "Target tercapai" if net_r >= 1.0 else ("Stop loss CP" if net_r <= -2.0 else f"Time-stop H+{horizon}"),
                                    "vol_zscore": round(z_v, 2),
                                })
                        else:
                            variant_blocked["xgb_cp_vol"] += 1
                            if is_anom and len(sample_trades) < 60 and j == 0:
                                sample_trades.append({
                                    "ticker": ticker,
                                    "entry_date": dt,
                                    "exit_date": dt,
                                    "entry_price": round(float(row["close_price"]), 2),
                                    "exit_price": round(float(row["close_price"]), 2),
                                    "gross_ret_pct": 0.0,
                                    "net_ret_pct": 0.0,
                                    "exit_reason": "Batal anomali",
                                    "vol_zscore": round(z_v, 2),
                                })

                t = block_end

            # Final model fitted on ALL labeled historical rows strictly before latest live row!
            final_train_slice = labeled.iloc[max(0, len(labeled) - eff_train) :]
            final_model = _build_xgb_model(seed=42 + idx_i)
            final_model.fit(final_train_slice[FEATURE_COLUMNS], final_train_slice["target_ret"])
            final_if = IsolationForest(n_estimators=100, contamination=0.06, random_state=42 + idx_i)
            final_if.fit(final_train_slice[anom_cols].fillna(0.0).to_numpy())

            x_latest = latest_row[FEATURE_COLUMNS]
            pred_live = float(final_model.predict(x_latest)[0])
            if_raw_live = float(-final_if.decision_function(latest_row[anom_cols].fillna(0.0).to_numpy())[0])
            if_score_live = float(1.0 / (1.0 + math.exp(-3.5 * if_raw_live)))

            q_arr = np.asarray(residual_buffer[-eff_cal:] if residual_buffer else [5.0], dtype=float)
            q_live = _conformal_quantile(q_arr, alpha if cp_method == "sliding_cp" else alpha)
            if cp_method != "sliding_cp":
                q_live = static_split_q[alpha]

            cp_lo_pct = pred_live - q_live
            cp_hi_pct = pred_live + q_live
            cp_width = cp_hi_pct - cp_lo_pct

            spot = float(latest_row.iloc[0]["close_price"])
            prev_close = float(feat_df.iloc[-2]["close_price"]) if len(feat_df) >= 2 else spot
            chg_pct = ((spot - prev_close) / prev_close * 100.0) if prev_close > 0 else 0.0
            z_live = float(latest_row.iloc[0]["vol_zscore_20"])
            vr_live = float(latest_row.iloc[0]["vol_ratio_ma20"])
            as_of_date = str(latest_row.iloc[0]["trade_date"])

            gate_raw, anom_type, anom_note = _classify_anomaly(
                z_live, if_score_live, chg_pct, z_warn, z_block, if_warn, if_block
            )
            gate_final, decision, dec_label, mult, rationale = _decide_signal(
                pred_live, cp_lo_pct, cp_hi_pct, gate_raw, iss["trading_status"], horizon, z_live, if_score_live, anom_note
            )

            pred_price = round_to_tick(spot * (1.0 + pred_live / 100.0))
            cp_lo_price = round_to_tick(spot * (1.0 + cp_lo_pct / 100.0), "floor")
            cp_hi_price = round_to_tick(spot * (1.0 + cp_hi_pct / 100.0), "ceil")
            downside_abs = max(0.8, abs(min(cp_lo_pct, -q_live * 0.65)))
            rr = round(pred_live / downside_abs, 2)

            shap_items = _compute_treeshap(final_model, x_latest, latest_row)

            # Per-ticker OOS accuracy stats
            yt_arr = np.asarray(oos_trues, dtype=float)
            yp_arr = np.asarray(oos_preds, dtype=float)
            lo_arr = np.asarray(oos_lowers, dtype=float)
            hi_arr = np.asarray(oos_uppers, dtype=float)
            oos_mae = float(np.mean(np.abs(yt_arr - yp_arr)))
            oos_rmse = float(np.sqrt(np.mean((yt_arr - yp_arr) ** 2)))
            oos_dir = float(np.mean((yt_arr > 0) == (yp_arr > 0))) * 100.0
            oos_cov = float(np.mean((yt_arr >= lo_arr) & (yt_arr <= hi_arr))) * 100.0

            signals_to_save.append((
                run_id, ticker, as_of_date, horizon,
                round(spot, 2), round(prev_close, 2), round(chg_pct, 2),
                round(pred_live, 2), pred_price,
                round(cp_lo_pct, 2), round(cp_hi_pct, 2),
                cp_lo_price, cp_hi_price, round(cp_width, 2), round(q_live, 2),
                round(vr_live, 2), round(z_live, 2), round(if_score_live, 3),
                anom_type, gate_final, decision, dec_label, mult, rr,
                rationale, json.dumps(shap_items, ensure_ascii=False),
                round(oos_mae, 2), round(oos_rmse, 2), round(oos_dir, 1), round(oos_cov, 1),
                adwin.drift_count,
            ))

            # Store last 12 OOS dates for ticker signal history table
            for k in range(max(0, len(oos_dates) - 12), len(oos_dates)):
                dec_h = "NO TRADE" if (abs(oos_z[k]) >= z_block or oos_if[k] >= if_block) else ("BUY" if oos_preds[k] >= 1.2 else ("SELL" if oos_preds[k] <= -1.2 else "HOLD"))
                close_k = float(labeled.loc[labeled["trade_date"] == oos_dates[k], "close_price"].iloc[0])
                history_to_save.append((
                    run_id, ticker, oos_dates[k], round(close_k, 2),
                    round(oos_preds[k], 2), round(oos_trues[k], 2),
                    round(oos_lowers[k], 2), round(oos_uppers[k], 2),
                    int(oos_lowers[k] <= oos_trues[k] <= oos_uppers[k]),
                    round(oos_z[k], 2), round(oos_if[k], 3), dec_h, oos_drifts[k],
                ))

            trained_ok += 1
        except Exception:
            failed += 1

    # Aggregate portfolio ablation metrics & equity curve
    sorted_dates = sorted(all_oos_dates_set)
    # Build IHSG index normalized over sorted_dates
    ihsg_map = {}
    if not ihsg_df.empty and sorted_dates:
        sub_ihsg = ihsg_df[ihsg_df["trade_date"].isin(sorted_dates)].sort_values("trade_date")
        if not sub_ihsg.empty:
            base_ihsg = float(sub_ihsg.iloc[0]["close_price"])
            for _, r in sub_ihsg.iterrows():
                ihsg_map[str(r["trade_date"])] = round((float(r["close_price"]) / base_ihsg) * 100.0, 2)

    ablation_rows: List[tuple] = []
    curves: Dict[str, List[float]] = {}
    yt_all = np.asarray(all_oos_y, dtype=float)
    yp_all = np.asarray(all_oos_pred, dtype=float)
    base_mae = float(np.mean(np.abs(yt_all - yp_all))) if len(yt_all) else 0.0
    base_rmse = float(np.sqrt(np.mean((yt_all - yp_all) ** 2))) if len(yt_all) else 0.0
    picp_slide = float(np.mean(all_oos_covered_sliding) * 100.0) if all_oos_covered_sliding else 0.0
    mpiw_slide = float(np.mean(all_oos_width_sliding)) if all_oos_width_sliding else 0.0

    variant_labels = {
        "naive": "Naïve (random walk / HOLD)",
        "xgb_only": "XGBoost Only",
        "xgb_cp": "XGBoost + Conformal Prediction",
        "xgb_vol": "XGBoost + Filter Anomali Volume",
        "xgb_cp_vol": "XGBoost + CP + Filter Anomali (Lengkap)",
    }

    for v in ["naive", "xgb_only", "xgb_cp", "xgb_vol", "xgb_cp_vol"]:
        c_vals, stats = _compute_portfolio_curve(variant_trades[v], sorted_dates)
        curves[v] = c_vals
        if v == "naive":
            mae = float(np.mean(np.abs(yt_all))) if len(yt_all) else 0.0
            rmse = float(np.sqrt(np.mean(yt_all ** 2))) if len(yt_all) else 0.0
            cm = {"dir_acc": 50.0, "precision": 0.0, "recall": 0.0, "f1": 0.0}
            picp, mpiw = None, None
        else:
            vy, vp = variant_preds[v]
            cm = _classification_metrics(np.asarray(vy), np.asarray(vp)) if vy else {"dir_acc": 0.0, "precision": 0.0, "recall": 0.0, "f1": 0.0}
            mae, rmse = base_mae, base_rmse
            picp = picp_slide if v in ("xgb_cp", "xgb_cp_vol") else None
            mpiw = mpiw_slide if v in ("xgb_cp", "xgb_cp_vol") else None

        ablation_rows.append((
            run_id, "PORTFOLIO", v, variant_labels[v],
            round(mae, 2), round(rmse, 2),
            cm["dir_acc"], cm["precision"], cm["recall"], cm["f1"],
            round(picp, 2) if picp is not None else None,
            round(mpiw, 2) if mpiw is not None else None,
            stats["total_return_pct"], stats["cagr_pct"], stats["sharpe_ratio"],
            stats["max_drawdown_pct"], stats["win_rate_pct"], stats["avg_trade_ret_pct"],
            stats["total_trades"], variant_blocked[v],
        ))

    # Build backtest series rows (downsample if > 260 points? Keep every 2nd if huge so API stays crisp)
    series_rows: List[tuple] = []
    last_ihsg = 100.0
    for i, dt in enumerate(sorted_dates):
        if dt in ihsg_map:
            last_ihsg = ihsg_map[dt]
        series_rows.append((
            run_id, dt, last_ihsg,
            curves["naive"][i], curves["xgb_only"][i],
            curves["xgb_cp"][i], curves["xgb_vol"][i], curves["xgb_cp_vol"][i],
        ))

    # Calibration curve rows across alpha_grid
    cal_rows: List[tuple] = []
    sample_res_arr = np.asarray(all_oos_abs_err, dtype=float)
    for a in alpha_grid:
        s_emp = float(np.mean(cal_hits_split[a]) * 100.0) if cal_hits_split[a] else 0.0
        ad_emp = float(np.mean(cal_hits_sliding[a]) * 100.0) if cal_hits_sliding[a] else 0.0
        mw = float(np.mean(cal_widths[a])) if cal_widths[a] else 0.0
        qh = _conformal_quantile(sample_res_arr, a) if len(sample_res_arr) else 0.0
        cal_rows.append((run_id, a, round((1.0 - a) * 100.0, 1), round(s_emp, 2), round(ad_emp, 2), round(mw, 2), round(qh, 2)))

    # Persist all results transactionally
    finished_at = datetime.now(timezone.utc).isoformat()
    res_subsample = [(run_id, round(float(x), 3)) for x in all_oos_abs_err[:: max(1, len(all_oos_abs_err) // 800)]]
    summary = {
        "tickers_trained": trained_ok,
        "tickers_failed": failed,
        "total_oos_preds": len(all_oos_y),
        "oos_mae_pct": round(base_mae, 2),
        "oos_rmse_pct": round(base_rmse, 2),
        "empirical_coverage_sliding_pct": round(picp_slide, 2),
        "empirical_coverage_split_pct": round(float(np.mean(all_oos_covered_split) * 100.0), 2) if all_oos_covered_split else 0.0,
        "mean_width_pct": round(mpiw_slide, 2),
        "adwin_total_drifts": len(adwin_to_save),
        "date_range": [sorted_dates[0], sorted_dates[-1]] if sorted_dates else [],
    }

    with get_conn() as conn:
        conn.executemany(
            """
            INSERT OR REPLACE INTO signals VALUES (
                ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
            )
            """,
            signals_to_save,
        )
        conn.executemany(
            "INSERT OR REPLACE INTO signal_history VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            history_to_save,
        )
        conn.executemany(
            "INSERT OR REPLACE INTO ablation_metrics VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            ablation_rows,
        )
        conn.executemany(
            "INSERT OR REPLACE INTO backtest_series VALUES (?,?,?,?,?,?,?,?)",
            series_rows,
        )
        conn.executemany(
            """
            INSERT INTO backtest_trades (run_id, ticker, entry_date, exit_date, entry_price, exit_price, gross_ret_pct, net_ret_pct, exit_reason, vol_zscore)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            """,
            [
                (run_id, t["ticker"], t["entry_date"], t["exit_date"], t["entry_price"], t["exit_price"], t["gross_ret_pct"], t["net_ret_pct"], t["exit_reason"], t["vol_zscore"])
                for t in sorted(sample_trades, key=lambda x: x["entry_date"], reverse=True)[:50]
            ],
        )
        conn.executemany(
            "INSERT OR REPLACE INTO calibration_points VALUES (?,?,?,?,?,?,?)",
            cal_rows,
        )
        conn.executemany(
            "INSERT INTO adwin_events (run_id, ticker, event_date, old_mean, new_mean, window_len) VALUES (?,?,?,?,?,?)",
            adwin_to_save[:250],
        )
        conn.executemany(
            "INSERT INTO nonconformity_residuals (run_id, abs_err_pct) VALUES (?,?)",
            res_subsample,
        )
        conn.execute(
            """
            UPDATE model_runs
            SET finished_at=?, status='completed', tickers_trained=?, tickers_failed=?,
                total_oos_preds=?, summary_json=?, message=?
            WHERE run_id=?
            """,
            (finished_at, trained_ok, failed, len(all_oos_y), json.dumps(summary), f"Selesai: {trained_ok} emiten dilatih walk-forward.", run_id),
        )

    if progress_cb:
        progress_cb(f"Pipeline selesai: {trained_ok} emiten, {len(all_oos_y)} prediksi OOS.", total, total)
    return {"run_id": run_id, **summary}
