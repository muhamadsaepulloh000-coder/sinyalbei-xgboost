"""Real ML Engine for SinyalBEI (aligned with Proposal Bab 3.3.7–3.4.1):
1. XGBoost Regressor (Tabel 3.8: n_estimators=500, lr=0.05, max_depth=5, tree_method=hist, early stopping, TreeSHAP)
2. Conformal Prediction: Inductive Split CP + Sliding-Window Adaptive CP (delayed residual release s + h <= t)
3. Volume Anomaly Detection: One-directional Rolling Z-Score + Isolation Forest (log_volume, vol_ratio_ma20, vol_zscore_20)
4. ADWIN (delta=0.002) Concept Drift Detection with 20-trading-day Waspada persistence (drift_recent)
5. Strict Walk-Forward Validation + 6-Variant Ablation Study (V0 Naive .. V5 Full System) + Moving Block Bootstrap
"""

from __future__ import annotations

import json
from collections import deque
from datetime import datetime, timezone
from typing import Callable, Deque, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
import xgboost as xgb

from ..core.config import (
    DEFAULT_ALPHA,
    DEFAULT_CP_WINDOW,
    DEFAULT_HORIZON,
    DEFAULT_IF_BLOCK,
    DEFAULT_MIN_HISTORY_ROWS,
    DEFAULT_RETRAIN_STEP,
    DEFAULT_TRAIN_WINDOW,
    DEFAULT_Z_BLOCK,
    MODEL_DIR,
)
from ..data.repository import get_conn, get_ohlcv_df_rows
from .features import FEATURE_COLUMNS, FEATURE_LABELS, build_causal_features, split_feature_rows
from ..domain.decision_engine import evaluate_bab3_decision
from ..domain.idx_rules import round_to_tick
from ..domain.universe import IHSG_SYMBOL

from ..backtest.bootstrap import evaluate_ablation_bootstrap
from ..backtest.engine import simulate_bab3_portfolio
from ..backtest.metrics import _classification_metrics
from .anomaly import _classify_anomaly, iforest_anomaly_scores, scalar_if_score
from .conformal import _conformal_quantile
from .drift import ADWINDetector
from .registry import ModelRegistry
from .baseline import (
    evaluate_baseline,
    evaluate_promotion_gate,
    get_available_baselines,
)


def _past_training_slice(
    labeled: pd.DataFrame, test_start_date: str, train_window: int
) -> pd.DataFrame:
    """Return the latest training rows whose labels mature before the test date."""
    eligible = labeled.loc[labeled["target_date"] < test_start_date]
    return eligible.iloc[-train_window:]


def _is_label_mature(target_date: str, current_date: str) -> bool:
    """A forward label is observable only once its target trading date has passed."""
    return target_date <= current_date


def _promotion_run_status(promotion: Dict) -> str:
    return "completed" if promotion.get("promote") is True else "candidate"


def _build_xgb_model(seed: int = 42, early_stopping_rounds: Optional[int] = None) -> xgb.XGBRegressor:
    kwargs: Dict = dict(
        n_estimators=500,
        max_depth=5,
        learning_rate=0.05,
        subsample=0.8,
        colsample_bytree=0.8,
        min_child_weight=5,
        reg_lambda=1.0,
        objective="reg:squarederror",
        tree_method="hist",
        random_state=seed,
        n_jobs=2,
        verbosity=0,
    )
    if early_stopping_rounds is not None:
        kwargs["early_stopping_rounds"] = early_stopping_rounds
    return xgb.XGBRegressor(**kwargs)


def _compute_treeshap(
    model: xgb.XGBRegressor, x_row: np.ndarray, row_df: pd.DataFrame
) -> List[Dict]:
    booster = model.get_booster()
    dmat = xgb.DMatrix(x_row, feature_names=FEATURE_COLUMNS)
    contribs = booster.predict(dmat, pred_contribs=True)[0][:-1]  # exclude bias term
    items = []
    for idx, col in enumerate(FEATURE_COLUMNS):
        raw_val = float(row_df.iloc[0][col])
        items.append(
            {
                "feature": FEATURE_LABELS.get(col, col),
                "code": col,
                "value": round(raw_val, 2),
                "shap": round(float(contribs[idx]), 3),
            }
        )
    items.sort(key=lambda d: abs(d["shap"]), reverse=True)
    return items[:7]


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
        return (
            "diblokir",
            "no_trade",
            "NO TRADE (status)",
            0.0,
            f"Emiten berstatus {trading_status}; seluruh sinyal beli dikunci.",
        )
    if gate_status == "diblokir":
        extra = (
            f" Prediksi XGBoost sebenarnya {pred_ret:+.2f}%, tetapi ditahan filter risiko."
            if pred_ret > 1.2
            else ""
        )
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
            notes.append(
                f"Prediksi {pred_ret:+.2f}% melampaui biaya round-trip BEI (0,40%) dengan volume wajar dan pita CP terukur."
            )
        return final_gate, "buy", lbl, mult, " ".join(notes)
    if pred_ret <= -min_ret and cp_upper <= 2.5:
        notes.append(
            f"Ekspektasi return negatif ({pred_ret:+.2f}%) dengan ruang naik CP terbatas ({cp_upper:+.2f}%)."
        )
        return final_gate, "sell", "SELL / Hindari", 0.0, " ".join(notes)

    if not notes:
        notes.append(
            f"Prediksi {pred_ret:+.2f}% belum cukup meyakinkan dibanding batas bawah CP ({cp_lower:+.2f}%)."
        )
    return final_gate, "hold", "HOLD", mult if mult < 1.0 else 0.0, " ".join(notes)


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
            (
                run_id,
                started_at,
                horizon,
                alpha,
                cp_method,
                z_block,
                if_block,
                train_window,
                cp_window,
            ),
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
        raise ValueError(
            "Belum ada data OHLCV memadai di SQLite. Jalankan sinkronisasi data BEI terlebih dahulu."
        )

    # Accumulators across all issuers for portfolio ablation & calibration diagnostics
    all_oos_y: List[float] = []
    all_oos_pred: List[float] = []
    all_oos_abs_err: List[float] = []
    all_oos_width_sliding: List[float] = []
    all_oos_covered_sliding: List[int] = []
    all_oos_covered_split: List[int] = []
    all_oos_baseline_preds: Dict[str, List[float]] = {
        name: [] for name in get_available_baselines()
    }

    # Per-date candidate signal buckets by ablation variant (Bab 3 Tabel 3.9 & 3.27)
    variant_keys = ["naive", "xgb_only", "xgb_cp", "xgb_vol", "xgb_cp_vol", "full_sys"]
    variant_signals: Dict[str, Dict[str, List[Dict]]] = {v: {} for v in variant_keys}
    variant_preds: Dict[str, Tuple[List[float], List[float]]] = {v: ([], []) for v in variant_keys}
    variant_blocked: Dict[str, int] = {v: 0 for v in variant_keys}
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

    # Bab 3.3.9 Tabel 3.8: Isolation Forest uses log_volume, vol_ratio_ma20, vol_zscore_20
    anom_cols = ["log_volume", "vol_ratio_ma20", "vol_zscore_20"]

    for idx_i, iss in enumerate(issuers):
        ticker = iss["ticker"]
        if progress_cb:
            progress_cb(
                f"Melatih XGBoost + CP + ADWIN: {ticker} ({idx_i + 1}/{total})", idx_i, total
            )

        try:
            raw_rows = get_ohlcv_df_rows(ticker)
            if len(raw_rows) < DEFAULT_MIN_HISTORY_ROWS:
                failed += 1
                continue

            df_raw = pd.DataFrame(raw_rows)
            feat_df = build_causal_features(df_raw, ihsg_df, horizon=horizon)
            # Align vol_next for Bab 3 simulator suspension check (volume at t+1)
            feat_df["vol_next"] = feat_df["volume"].astype(float).shift(-1)
            feat_df["close_exit"] = feat_df["close_price"].astype(float).shift(-horizon)
            labeled, latest_row = split_feature_rows(feat_df)
            # Prefer executable Open_{t+1} -> Close_{t+h} target per Bab 3.3.8
            y_col = "target_ret_o2c" if "target_ret_o2c" in labeled.columns else "target_ret"
            labeled = labeled.replace([np.inf, -np.inf], np.nan).dropna(subset=[y_col]).copy()
            if "is_corp_action_jump" in labeled.columns:
                labeled = labeled[labeled["is_corp_action_jump"] == 0].copy()
            labeled = labeled.reset_index(drop=True)
            if len(labeled) < 180 or latest_row.empty:
                failed += 1
                continue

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
            baseline_oos_preds: Dict[str, List[float]] = {
                name: [] for name in get_available_baselines()
            }

            residual_buffer: List[float] = []
            pending_residuals: Deque[Tuple[str, float, str]] = deque()
            static_split_q: Dict[float, float] = {}
            adwin = ADWINDetector(delta=0.002, max_window=eff_cal, min_subwindow=14)
            last_drift_idx: Optional[int] = None

            cur_model = None
            cur_if = None
            last_train_end = -999

            # Seed initial residual buffer from end of initial training slice (using holdout calibration split)
            init_cal_start = max(60, start_oos - eff_cal)
            cal_start_date = str(labeled.iloc[init_cal_start]["trade_date"])
            oos_start_date = str(labeled.iloc[start_oos]["trade_date"])
            init_train = _past_training_slice(labeled, cal_start_date, eff_train)
            if len(init_train) >= 60:
                m_init = _build_xgb_model(seed=42 + idx_i)
                m_init.fit(
                    init_train[FEATURE_COLUMNS],
                    init_train[y_col],
                )
                cal_slice = labeled.iloc[init_cal_start:start_oos]
                cal_slice = cal_slice.loc[cal_slice["target_date"] < oos_start_date]
                if not cal_slice.empty:
                    p_cal = m_init.predict(cal_slice[FEATURE_COLUMNS])
                    r_cal = np.abs(cal_slice[y_col].to_numpy() - p_cal)
                    residual_buffer = [float(x) for x in r_cal]
                    for a in alpha_grid:
                        static_split_q[a] = _conformal_quantile(r_cal, a)

            if not static_split_q:
                for a in alpha_grid:
                    static_split_q[a] = 5.0

            # Walk forward in chunks of DEFAULT_RETRAIN_STEP (strictly causal: residual enters only when s + h <= t)
            t = start_oos
            while t < len(labeled):
                block_end = min(len(labeled), t + DEFAULT_RETRAIN_STEP)
                test_start_date = str(labeled.iloc[t]["trade_date"])

                if cur_model is None or (t - last_train_end) >= DEFAULT_RETRAIN_STEP:
                    tr_slice = _past_training_slice(labeled, test_start_date, eff_train)
                    if len(tr_slice) >= 120:
                        val_cut = max(60, int(len(tr_slice) * 0.85))
                        fit_slice = _past_training_slice(
                            tr_slice.iloc[:val_cut],
                            str(tr_slice.iloc[val_cut]["trade_date"]),
                            len(tr_slice),
                        )
                        cur_model = _build_xgb_model(seed=42 + idx_i, early_stopping_rounds=50)
                        cur_model.fit(
                            fit_slice[FEATURE_COLUMNS],
                            fit_slice[y_col],
                            eval_set=[(tr_slice.iloc[val_cut:][FEATURE_COLUMNS], tr_slice.iloc[val_cut:][y_col])],
                            verbose=False,
                        )
                    else:
                        cur_model = _build_xgb_model(seed=42 + idx_i)
                        cur_model.fit(tr_slice[FEATURE_COLUMNS], tr_slice[y_col])

                    # Isolation Forest fit strictly on past training data (Tabel 3.8)
                    cur_if = IsolationForest(
                        n_estimators=100,
                        max_samples=min(256, len(tr_slice)),
                        contamination=0.05,
                        random_state=42 + idx_i,
                    )
                    cur_if.fit(tr_slice[anom_cols].fillna(0.0).to_numpy())
                    last_train_end = t

                blk = labeled.iloc[t:block_end]
                preds_blk = cur_model.predict(blk[FEATURE_COLUMNS])
                baseline_models = get_available_baselines()
                for baseline_name, baseline_model in baseline_models.items():
                    baseline_model.fit(
                        tr_slice[FEATURE_COLUMNS].to_numpy(),
                        tr_slice[y_col].to_numpy(dtype=float),
                    )
                    baseline_oos_preds[baseline_name].extend(
                        baseline_model.predict(blk[FEATURE_COLUMNS].to_numpy()).tolist()
                    )
                if_scores = iforest_anomaly_scores(
                    cur_if.decision_function(blk[anom_cols].fillna(0.0).to_numpy())
                )

                for j in range(len(blk)):
                    cur_idx = t + j
                    row = blk.iloc[j]
                    dt = str(row["trade_date"])

                    # Release matured residuals strictly when s + horizon <= cur_idx (zero leakage!)
                    while pending_residuals and _is_label_mature(pending_residuals[0][0], dt):
                        target_dt, matured_err, matured_dt = pending_residuals.popleft()
                        residual_buffer.append(matured_err)
                        if len(residual_buffer) > eff_cal:
                            residual_buffer.pop(0)
                        drift_evt = adwin.update(matured_err)
                        if drift_evt:
                            last_drift_idx = cur_idx
                            adwin_to_save.append(
                                (
                                    run_id,
                                    ticker,
                                    matured_dt,
                                    drift_evt["old_mean"],
                                    drift_evt["new_mean"],
                                    drift_evt["window_len"],
                                )
                            )

                    y_true = float(row[y_col])
                    y_pred = float(preds_blk[j])
                    z_v = float(row["vol_zscore_20"])
                    if_v = float(if_scores[j])
                    drift_recent_now = last_drift_idx is not None and (cur_idx - last_drift_idx) <= 20
                    drift_flag = 1 if drift_recent_now else 0

                    buf_arr = np.asarray(
                        residual_buffer[-eff_cal:] if residual_buffer else [5.0], dtype=float
                    )
                    q_slide = _conformal_quantile(buf_arr, alpha)
                    q_split = static_split_q[alpha]
                    q_use = q_slide if cp_method == "sliding_cp" else q_split

                    lo = y_pred - q_use
                    hi = y_pred + q_use
                    abs_err = abs(y_true - y_pred)

                    # Calibration curve tracking
                    for a in alpha_grid:
                        qa_s = static_split_q[a]
                        qa_ad = _conformal_quantile(buf_arr, a)
                        cal_hits_split[a].append(int((y_pred - qa_s) <= y_true <= (y_pred + qa_s)))
                        cal_hits_sliding[a].append(
                            int((y_pred - qa_ad) <= y_true <= (y_pred + qa_ad))
                        )
                        cal_widths[a].append(2.0 * qa_ad)

                    # Queue residual for delayed release after horizon h closes
                    pending_residuals.append((str(row["target_date"]), abs_err, dt))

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
                    all_oos_covered_sliding.append(
                        int((y_pred - q_slide) <= y_true <= (y_pred + q_slide))
                    )
                    all_oos_covered_split.append(
                        int((y_pred - q_split) <= y_true <= (y_pred + q_split))
                    )
                    all_oos_dates_set.add(dt)

                    # Bab 3.3.9 Tabel 3.9: 6-variant ablation candidates for portfolio simulator
                    open_next_v = float(row["open_next"]) if pd.notna(row.get("open_next")) else float(row["close_price"])
                    close_sig_v = float(row["close_price"])
                    close_exit_v = float(row["close_exit"]) if pd.notna(row.get("close_exit")) else close_sig_v * (1.0 + y_true / 100.0)
                    vol_next_v = float(row["vol_next"]) if pd.notna(row.get("vol_next")) else float(row["volume"])
                    exit_dt_v = str(row["target_date"])

                    is_anom_block = z_v >= z_block or (z_v > 0.0 and if_v >= if_block)
                    cp_ok_bab3 = lo >= -1.5  # Tabel 3.9: V2 adds cp_lower threshold without width filter

                    base_cand = {
                        "ticker": ticker,
                        "pred_return_pct": y_pred,
                        "open_next": open_next_v,
                        "close_exit": close_exit_v,
                        "close_signal": close_sig_v,
                        "vol_next": vol_next_v,
                        "exit_date": exit_dt_v,
                    }

                    # V0: Naive (predict 0 / never buys)
                    variant_preds["naive"][0].append(y_true)
                    variant_preds["naive"][1].append(0.0)

                    # V1: XGBoost Only
                    if y_pred >= 1.2:
                        variant_signals["xgb_only"].setdefault(dt, []).append({**base_cand, "size_multiplier": 1.0, "allowed": True})
                        variant_preds["xgb_only"][0].append(y_true)
                        variant_preds["xgb_only"][1].append(y_pred)

                    # V2: XGBoost + CP (no width filter, no volume filter)
                    if y_pred >= 1.2:
                        if cp_ok_bab3:
                            variant_signals["xgb_cp"].setdefault(dt, []).append({**base_cand, "size_multiplier": 1.0, "allowed": True})
                            variant_preds["xgb_cp"][0].append(y_true)
                            variant_preds["xgb_cp"][1].append(y_pred)
                        else:
                            variant_blocked["xgb_cp"] += 1

                    # V3: XGBoost + Volume Anomaly Filter (no CP)
                    if y_pred >= 1.2:
                        if not is_anom_block:
                            variant_signals["xgb_vol"].setdefault(dt, []).append({**base_cand, "size_multiplier": 1.0, "allowed": True})
                            variant_preds["xgb_vol"][0].append(y_true)
                            variant_preds["xgb_vol"][1].append(y_pred)
                        else:
                            variant_blocked["xgb_vol"] += 1

                    # V4: XGBoost + CP + Volume Filter (no issuer status, no ADWIN, no 50% multiplier)
                    if y_pred >= 1.2:
                        if cp_ok_bab3 and not is_anom_block:
                            variant_signals["xgb_cp_vol"].setdefault(dt, []).append({**base_cand, "size_multiplier": 1.0, "allowed": True})
                            variant_preds["xgb_cp_vol"][0].append(y_true)
                            variant_preds["xgb_cp_vol"][1].append(y_pred)
                        else:
                            variant_blocked["xgb_cp_vol"] += 1

                    # V5: Full System (CP + Volume + issuer status + ADWIN drift_recent Waspada + 50% sizing)
                    dec_v5 = evaluate_bab3_decision(
                        trading_status=iss["trading_status"],
                        z_score=z_v,
                        if_score=if_v,
                        pred_return_pct=y_pred,
                        cp_lower_pct=lo,
                        drift_recent=drift_recent_now,
                        z_warn=z_warn,
                        z_block=z_block,
                        if_warn=if_warn,
                        if_block=if_block,
                    )
                    if dec_v5["decision"] == "buy":
                        variant_signals["full_sys"].setdefault(dt, []).append({**base_cand, "size_multiplier": dec_v5["size_multiplier"], "allowed": True})
                        variant_preds["full_sys"][0].append(y_true)
                        variant_preds["full_sys"][1].append(y_pred)
                        if len(sample_trades) < 60 and j == 0:
                            net_sample = ((close_exit_v * (1.0 - 0.0010) * (1.0 - 0.0025)) / (open_next_v * (1.0 + 0.0010) * (1.0 + 0.0015)) - 1.0) * 100.0 if open_next_v > 0 else 0.0
                            sample_trades.append(
                                {
                                    "ticker": ticker,
                                    "entry_date": dt,
                                    "exit_date": exit_dt_v,
                                    "entry_price": round(open_next_v, 2),
                                    "exit_price": round(close_exit_v, 2),
                                    "gross_ret_pct": round(y_true, 2),
                                    "net_ret_pct": round(net_sample, 2),
                                    "exit_reason": "Target tercapai"
                                    if net_sample >= 1.0
                                    else ("Stop loss CP" if net_sample <= -2.0 else f"Time-stop H+{horizon}"),
                                    "vol_zscore": round(z_v, 2),
                                }
                            )
                    elif y_pred >= 1.2:
                        variant_blocked["full_sys"] += 1
                        if is_anom_block and len(sample_trades) < 60 and j == 0:
                            sample_trades.append(
                                {
                                    "ticker": ticker,
                                    "entry_date": dt,
                                    "exit_date": dt,
                                    "entry_price": round(close_sig_v, 2),
                                    "exit_price": round(close_sig_v, 2),
                                    "gross_ret_pct": 0.0,
                                    "net_ret_pct": 0.0,
                                    "exit_reason": "Batal anomali",
                                    "vol_zscore": round(z_v, 2),
                                }
                            )

                t = block_end

            # Final model fitted on ALL labeled historical rows strictly before latest live row!
            final_train_slice = labeled.iloc[max(0, len(labeled) - eff_train) :]
            if len(final_train_slice) >= 120:
                val_cut = max(60, int(len(final_train_slice) * 0.85))
                final_model = _build_xgb_model(seed=42 + idx_i, early_stopping_rounds=50)
                final_model.fit(
                    final_train_slice.iloc[:val_cut][FEATURE_COLUMNS],
                    final_train_slice.iloc[:val_cut][y_col],
                    eval_set=[(final_train_slice.iloc[val_cut:][FEATURE_COLUMNS], final_train_slice.iloc[val_cut:][y_col])],
                    verbose=False,
                )
            else:
                final_model = _build_xgb_model(seed=42 + idx_i)
                final_model.fit(final_train_slice[FEATURE_COLUMNS], final_train_slice[y_col])
            final_if = IsolationForest(
                n_estimators=100,
                max_samples=min(256, len(final_train_slice)),
                contamination=0.05,
                random_state=42 + idx_i,
            )
            final_if.fit(final_train_slice[anom_cols].fillna(0.0).to_numpy())

            x_latest = latest_row[FEATURE_COLUMNS]
            pred_live = float(final_model.predict(x_latest)[0])
            if_score_live = scalar_if_score(
                float(final_if.decision_function(latest_row[anom_cols].fillna(0.0).to_numpy())[0])
            )

            q_arr = np.asarray(
                residual_buffer[-eff_cal:] if residual_buffer else [5.0], dtype=float
            )
            q_live = _conformal_quantile(q_arr, alpha) if cp_method == "sliding_cp" else static_split_q[alpha]

            cp_lo_pct = pred_live - q_live
            cp_hi_pct = pred_live + q_live
            cp_width = cp_hi_pct - cp_lo_pct

            spot = float(latest_row.iloc[0]["close_price"])
            prev_close = float(feat_df.iloc[-2]["close_price"]) if len(feat_df) >= 2 else spot
            chg_pct = ((spot - prev_close) / prev_close * 100.0) if prev_close > 0 else 0.0
            z_live = float(latest_row.iloc[0]["vol_zscore_20"])
            vr_live = float(latest_row.iloc[0]["vol_ratio_ma20"])
            as_of_date = str(latest_row.iloc[0]["trade_date"])

            drift_recent_live = 1 if (last_drift_idx is not None and (len(labeled) - last_drift_idx) <= 20) else 0
            gate_raw, anom_type, anom_note = _classify_anomaly(
                z_live, if_score_live, chg_pct, z_warn, z_block, if_warn, if_block
            )
            dec_live = evaluate_bab3_decision(
                trading_status=iss["trading_status"],
                z_score=z_live,
                if_score=if_score_live,
                pred_return_pct=pred_live,
                cp_lower_pct=cp_lo_pct,
                drift_recent=bool(drift_recent_live),
                z_warn=z_warn,
                z_block=z_block,
                if_warn=if_warn,
                if_block=if_block,
            )
            gate_final = dec_live["gate"]
            decision = dec_live["decision"]
            dec_label = dec_live["label"]
            mult = dec_live["size_multiplier"]
            rationale_parts = []
            if iss["trading_status"] != "aktif":
                rationale_parts.append(f"Emiten berstatus {iss['trading_status']}; sinyal dikunci.")
            elif gate_raw == "diblokir":
                rationale_parts.append(anom_note)
            elif decision == "buy":
                rationale_parts.append(
                    f"Prediksi {pred_live:+.2f}% dan CP bawah {cp_lo_pct:+.2f}% memenuhi ambang Bab 3."
                )
            elif decision == "sell":
                rationale_parts.append(f"Prediksi negatif tajam ({pred_live:+.2f}% <= -3,0%).")
            else:
                rationale_parts.append(
                    f"Prediksi {pred_live:+.2f}% / CP bawah {cp_lo_pct:+.2f}% belum memenuhi ambang beli."
                )
            if drift_recent_live and gate_final == "waspada":
                rationale_parts.append("Drift ADWIN terdeteksi dalam 20 hari perdagangan terakhir (Waspada).")
            rationale = " ".join(rationale_parts)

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
            baseline_metrics = {
                name: evaluate_baseline(yt_arr, np.asarray(predictions, dtype=float), prefix=name)
                for name, predictions in baseline_oos_preds.items()
            }
            for name, predictions in baseline_oos_preds.items():
                all_oos_baseline_preds[name].extend(predictions)

            # Persist reproducible joblib model artifact + metadata per ticker/run
            try:
                ModelRegistry(MODEL_DIR).save_model_object(
                    ticker,
                    run_id,
                    final_model,
                    {
                        "ticker": ticker,
                        "run_id": run_id,
                        "horizon": horizon,
                        "alpha": alpha,
                        "cp_method": cp_method,
                        "q_hat_pct": round(q_live, 4),
                        "features": list(FEATURE_COLUMNS),
                        "train_rows": int(len(final_train_slice)),
                        "train_period": [
                            str(final_train_slice.iloc[0]["trade_date"]),
                            str(final_train_slice.iloc[-1]["trade_date"]),
                        ],
                        "as_of_date": as_of_date,
                        "hyperparameters": final_model.get_params(),
                        "metrics": {
                            "oos_mae_pct": round(oos_mae, 3),
                            "oos_rmse_pct": round(oos_rmse, 3),
                            "oos_dir_acc_pct": round(oos_dir, 2),
                            "oos_coverage_pct": round(oos_cov, 2),
                            "oos_count": int(len(yt_arr)),
                            "horizon": int(horizon),
                            "baseline_comparison": baseline_metrics,
                        },
                    },
                )
            except Exception:
                pass

            signals_to_save.append(
                (
                    run_id,
                    ticker,
                    as_of_date,
                    horizon,
                    round(spot, 2),
                    round(prev_close, 2),
                    round(chg_pct, 2),
                    round(pred_live, 2),
                    pred_price,
                    round(cp_lo_pct, 2),
                    round(cp_hi_pct, 2),
                    cp_lo_price,
                    cp_hi_price,
                    round(cp_width, 2),
                    round(q_live, 2),
                    round(vr_live, 2),
                    round(z_live, 2),
                    round(if_score_live, 3),
                    anom_type,
                    gate_final,
                    decision,
                    dec_label,
                    mult,
                    rr,
                    rationale,
                    json.dumps(shap_items, ensure_ascii=False),
                    round(oos_mae, 2),
                    round(oos_rmse, 2),
                    round(oos_dir, 1),
                    round(oos_cov, 1),
                    adwin.drift_count,
                    drift_recent_live,
                )
            )

            # Store last 12 OOS dates for ticker signal history table
            for k in range(max(0, len(oos_dates) - 12), len(oos_dates)):
                is_blk_h = oos_z[k] >= z_block or (oos_z[k] > 0.0 and oos_if[k] >= if_block)
                dec_h = (
                    "NO TRADE"
                    if is_blk_h
                    else (
                        "BUY"
                        if oos_preds[k] >= 1.2
                        else ("SELL" if oos_preds[k] <= -3.0 else "HOLD")
                    )
                )
                close_k = float(
                    labeled.loc[labeled["trade_date"] == oos_dates[k], "close_price"].iloc[0]
                )
                history_to_save.append(
                    (
                        run_id,
                        ticker,
                        oos_dates[k],
                        round(close_k, 2),
                        round(oos_preds[k], 2),
                        round(oos_trues[k], 2),
                        round(oos_lowers[k], 2),
                        round(oos_uppers[k], 2),
                        int(oos_lowers[k] <= oos_trues[k] <= oos_uppers[k]),
                        round(oos_z[k], 2),
                        round(oos_if[k], 3),
                        dec_h,
                        oos_drifts[k],
                    )
                )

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
                ihsg_map[str(r["trade_date"])] = round(
                    (float(r["close_price"]) / base_ihsg) * 100.0, 2
                )

    ablation_rows: List[tuple] = []
    curves: Dict[str, List[float]] = {}
    variant_stats: Dict[str, Dict] = {}
    yt_all = np.asarray(all_oos_y, dtype=float)
    yp_all = np.asarray(all_oos_pred, dtype=float)
    base_mae = float(np.mean(np.abs(yt_all - yp_all))) if len(yt_all) else 0.0
    base_rmse = float(np.sqrt(np.mean((yt_all - yp_all) ** 2))) if len(yt_all) else 0.0
    picp_slide = float(np.mean(all_oos_covered_sliding) * 100.0) if all_oos_covered_sliding else 0.0
    mpiw_slide = float(np.mean(all_oos_width_sliding)) if all_oos_width_sliding else 0.0

    variant_labels = {
        "naive": "V0 · Naïve (HOLD / prediksi 0)",
        "xgb_only": "V1 · XGBoost Only",
        "xgb_cp": "V2 · XGBoost + Conformal Prediction",
        "xgb_vol": "V3 · XGBoost + Filter Anomali Volume",
        "xgb_cp_vol": "V4 · XGBoost + CP + Filter Anomali",
        "full_sys": "V5 · Sistem Lengkap (CP + Vol + Status + ADWIN)",
    }

    for v in variant_keys:
        if v == "naive":
            c_vals = [100.0] * len(sorted_dates)
            stats = {
                "total_return_pct": 0.0,
                "cagr_pct": 0.0,
                "sharpe_ratio": None,
                "max_drawdown_pct": 0.0,
                "win_rate_pct": None,
                "avg_trade_ret_pct": None,
                "profit_factor": None,
                "total_trades": 0,
                "blocked_trades": 0,
                "capacity_rejected": 0,
            }
            mae = float(np.mean(np.abs(yt_all))) if len(yt_all) else 0.0
            rmse = float(np.sqrt(np.mean(yt_all**2))) if len(yt_all) else 0.0
            cm = {"dir_acc": 50.0, "precision": 0.0, "recall": 0.0, "f1": 0.0}
            picp, mpiw = None, None
        else:
            c_vals, stats = simulate_bab3_portfolio(
                variant_signals[v],
                sorted_dates,
                max_positions=10,
                position_weight=0.10,
                buy_fee=0.0015,
                sell_fee=0.0025,
                slippage=0.0010,
                max_open_jump_ratio=1.20,
            )
            vy, vp = variant_preds[v]
            cm = (
                _classification_metrics(np.asarray(vy), np.asarray(vp))
                if vy
                else {"dir_acc": 0.0, "precision": 0.0, "recall": 0.0, "f1": 0.0}
            )
            mae, rmse = base_mae, base_rmse
            picp = picp_slide if v in ("xgb_cp", "xgb_cp_vol", "full_sys") else None
            mpiw = mpiw_slide if v in ("xgb_cp", "xgb_cp_vol", "full_sys") else None

        curves[v] = c_vals
        variant_stats[v] = stats
        ablation_rows.append(
            (
                run_id,
                "PORTFOLIO",
                v,
                variant_labels[v],
                round(mae, 2),
                round(rmse, 2),
                cm["dir_acc"],
                cm["precision"],
                cm["recall"],
                cm["f1"],
                round(picp, 2) if picp is not None else None,
                round(mpiw, 2) if mpiw is not None else None,
                stats["total_return_pct"],
                stats["cagr_pct"],
                stats["sharpe_ratio"],
                stats["max_drawdown_pct"],
                stats["win_rate_pct"],
                stats["avg_trade_ret_pct"],
                stats["total_trades"],
                variant_blocked[v] + stats["blocked_trades"],
                stats["profit_factor"],
                stats["capacity_rejected"],
            )
        )

    # Moving Block Bootstrap (block=20, reps=2000, Holm-Bonferroni over 5 paired comparisons)
    bootstrap_results = evaluate_ablation_bootstrap(
        {
            "v1_xgb_only": curves["xgb_only"],
            "v2_xgb_cp": curves["xgb_cp"],
            "v3_xgb_vol": curves["xgb_vol"],
            "v4_xgb_cp_vol": curves["xgb_cp_vol"],
            "v5_full_sys": curves["full_sys"],
        },
        block_size=20,
        n_reps=2000,
    )
    bootstrap_rows = [
        (
            run_id,
            b["comparison"],
            1 if b["is_primary"] else 0,
            b["mean_diff_pct"],
            b["ci_low_pct"],
            b["ci_high_pct"],
            b["p_value"],
            b["p_value_holm"],
            1 if b["significant_95"] else 0,
            b["n_days"],
            b["n_reps"],
        )
        for b in bootstrap_results
    ]

    # Build backtest series rows including V5 full_sys
    series_rows: List[tuple] = []
    last_ihsg = 100.0
    for i, dt in enumerate(sorted_dates):
        if dt in ihsg_map:
            last_ihsg = ihsg_map[dt]
        series_rows.append(
            (
                run_id,
                dt,
                last_ihsg,
                curves["naive"][i],
                curves["xgb_only"][i],
                curves["xgb_cp"][i],
                curves["xgb_vol"][i],
                curves["xgb_cp_vol"][i],
                curves["full_sys"][i],
            )
        )

    # Calibration curve rows across alpha_grid
    cal_rows: List[tuple] = []
    sample_res_arr = np.asarray(all_oos_abs_err, dtype=float)
    for a in alpha_grid:
        s_emp = float(np.mean(cal_hits_split[a]) * 100.0) if cal_hits_split[a] else 0.0
        ad_emp = float(np.mean(cal_hits_sliding[a]) * 100.0) if cal_hits_sliding[a] else 0.0
        mw = float(np.mean(cal_widths[a])) if cal_widths[a] else 0.0
        qh = _conformal_quantile(sample_res_arr, a) if len(sample_res_arr) else 0.0
        cal_rows.append(
            (
                run_id,
                a,
                round((1.0 - a) * 100.0, 1),
                round(s_emp, 2),
                round(ad_emp, 2),
                round(mw, 2),
                round(qh, 2),
            )
        )

    # Persist all results transactionally
    finished_at = datetime.now(timezone.utc).isoformat()
    res_subsample = [
        (run_id, round(float(x), 3))
        for x in all_oos_abs_err[:: max(1, len(all_oos_abs_err) // 800)]
    ]
    baseline_comparison = {
        name: evaluate_baseline(
            np.asarray(all_oos_y, dtype=float),
            np.asarray(predictions, dtype=float),
            prefix=name,
        )
        for name, predictions in all_oos_baseline_preds.items()
    }
    candidate_evidence = {
        "sample_count": len(all_oos_y),
        "oos_mae_pct": base_mae,
        "coverage_pct": picp_slide,
        "fee_aware_return_pct": variant_stats.get("full_sys", {}).get("total_return_pct"),
        "fee_aware_max_drawdown_pct": variant_stats.get("full_sys", {}).get("max_drawdown_pct"),
    }
    zero_baseline_mae = baseline_comparison.get("naive_zero", {}).get("naive_zero_mae")
    if zero_baseline_mae is not None and base_mae >= zero_baseline_mae:
        promotion = {"promote": False, "reason": "primary_oos_metric_not_better_than_naive_zero"}
    else:
        promotion = evaluate_promotion_gate(
            candidate_evidence,
            incumbent=None,
            same_oos_dates=False,
        )
    run_status = _promotion_run_status(promotion)

    summary = {
        "tickers_trained": trained_ok,
        "tickers_failed": failed,
        "total_oos_preds": len(all_oos_y),
        "oos_mae_pct": round(base_mae, 2),
        "oos_rmse_pct": round(base_rmse, 2),
        "empirical_coverage_sliding_pct": round(picp_slide, 2),
        "empirical_coverage_split_pct": round(float(np.mean(all_oos_covered_split) * 100.0), 2)
        if all_oos_covered_split
        else 0.0,
        "mean_width_pct": round(mpiw_slide, 2),
        "adwin_total_drifts": len(adwin_to_save),
        "date_range": [sorted_dates[0], sorted_dates[-1]] if sorted_dates else [],
        "baseline_comparison": baseline_comparison,
        "promotion": {
            **promotion,
            "run_status": run_status,
            "evidence": candidate_evidence,
        },
    }

    with get_conn() as conn:
        conn.executemany(
            """
            INSERT OR REPLACE INTO signals (
                run_id, ticker, as_of_date, horizon_days, spot_price, prev_close, change_pct,
                pred_return_pct, pred_price, cp_lower_pct, cp_upper_pct, cp_lower_price,
                cp_upper_price, cp_width_pct, q_hat_pct, vol_ratio_ma20, vol_zscore_20,
                iforest_score, anomaly_type, gate_status, decision, decision_label,
                size_multiplier, reward_to_risk, rationale, shap_json, oos_mae_pct,
                oos_rmse_pct, oos_dir_acc_pct, oos_coverage_pct, adwin_drifts, drift_recent
            ) VALUES (
                ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
            )
            """,
            signals_to_save,
        )
        conn.executemany(
            "INSERT OR REPLACE INTO signal_history VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            history_to_save,
        )
        conn.executemany(
            """
            INSERT OR REPLACE INTO ablation_metrics (
                run_id, scope, variant, label, mae_pct, rmse_pct, dir_acc_pct,
                precision_pct, recall_pct, f1_pct, picp_pct, mpiw_pct,
                total_return_pct, cagr_pct, sharpe_ratio, max_drawdown_pct,
                win_rate_pct, avg_trade_ret_pct, total_trades, blocked_trades,
                profit_factor, capacity_rejected
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            ablation_rows,
        )
        conn.executemany(
            """
            INSERT OR REPLACE INTO backtest_series (
                run_id, trade_date, ihsg_idx, naive_idx, xgb_only, xgb_cp, xgb_vol, xgb_cp_vol, full_sys
            ) VALUES (?,?,?,?,?,?,?,?,?)
            """,
            series_rows,
        )
        conn.executemany(
            """
            INSERT INTO bootstrap_comparisons (
                run_id, comparison, is_primary, mean_diff_pct, ci_low_pct, ci_high_pct,
                p_value, p_value_holm, significant_95, n_days, n_reps
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
            """,
            bootstrap_rows,
        )
        conn.executemany(
            """
            INSERT INTO backtest_trades (run_id, ticker, entry_date, exit_date, entry_price, exit_price, gross_ret_pct, net_ret_pct, exit_reason, vol_zscore)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            """,
            [
                (
                    run_id,
                    t["ticker"],
                    t["entry_date"],
                    t["exit_date"],
                    t["entry_price"],
                    t["exit_price"],
                    t["gross_ret_pct"],
                    t["net_ret_pct"],
                    t["exit_reason"],
                    t["vol_zscore"],
                )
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
            SET finished_at=?, status=?, tickers_trained=?, tickers_failed=?,
                total_oos_preds=?, summary_json=?, message=?
            WHERE run_id=?
            """,
            (
                finished_at,
                run_status,
                trained_ok,
                failed,
                len(all_oos_y),
                json.dumps(summary),
                (
                    f"Selesai dan dipromosikan: {trained_ok} emiten."
                    if run_status == "completed"
                    else f"Training selesai sebagai kandidat (tidak dipromosikan): {promotion['reason']}."
                ),
                run_id,
            ),
        )

    if progress_cb:
        progress_cb(
            f"Pipeline selesai: {trained_ok} emiten, {len(all_oos_y)} prediksi OOS.", total, total
        )
    return {"run_id": run_id, **summary}
