"""Parameterized, volatility-adaptive multi-horizon Decision Engine for SinyalBEI (v2.2).

Supports:
- Risk profiles: konservatif (default) | moderat | agresif
- Volatility/regime-adaptive thresholds (ATR%, realized vol, trend regime)
- Multi-horizon consensus (active XGBoost horizon + causal H=5/H=20 trend proxies)
- 0–100 Decision Score with transparent component breakdown
- Richer SELL subtypes: avoid_entry | take_profit | cut_loss | exit_risk
- Tick-rounded concrete action levels (Entry Zone, ATR Stop-Loss, RR Take-Profit)
- 3-layer explanation + "mengapa bukan BUY" + invalidation + valid_until
- Notification eligibility flag (strictly all-gates-clear + fresh data)
"""

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional

from .idx_rules import round_to_tick


RISK_PROFILES: Dict[str, Dict] = {
    "konservatif": {
        "label": "Konservatif",
        "min_return_base_pct": 1.4,
        "atr_return_multiplier": 0.65,
        "max_cp_width_base_pct": 10.5,
        "atr_width_multiplier": 2.0,
        "max_downside_cp_pct": -2.8,
        "min_reward_to_risk": 1.6,
        "min_confidence_floor": 0.50,
        "z_warn_threshold": 1.5,
        "z_block_threshold": 2.0,
        "iforest_warn_threshold": 0.48,
        "iforest_block_threshold": 0.62,
        "max_exposure_pct": 20.0,
        "max_sector_pct": 35.0,
        "max_open_positions": 5,
        "risk_per_trade_pct": 1.0,
        "min_avg_value_idr": 5_000_000_000.0,
    },
    "moderat": {
        "label": "Moderat",
        "min_return_base_pct": 1.0,
        "atr_return_multiplier": 0.50,
        "max_cp_width_base_pct": 13.0,
        "atr_width_multiplier": 2.3,
        "max_downside_cp_pct": -4.0,
        "min_reward_to_risk": 1.4,
        "min_confidence_floor": 0.45,
        "z_warn_threshold": 1.7,
        "z_block_threshold": 2.3,
        "iforest_warn_threshold": 0.52,
        "iforest_block_threshold": 0.68,
        "max_exposure_pct": 28.0,
        "max_sector_pct": 45.0,
        "max_open_positions": 7,
        "risk_per_trade_pct": 1.5,
        "min_avg_value_idr": 2_000_000_000.0,
    },
    "agresif": {
        "label": "Agresif",
        "min_return_base_pct": 0.7,
        "atr_return_multiplier": 0.35,
        "max_cp_width_base_pct": 16.5,
        "atr_width_multiplier": 2.6,
        "max_downside_cp_pct": -5.5,
        "min_reward_to_risk": 1.2,
        "min_confidence_floor": 0.40,
        "z_warn_threshold": 1.9,
        "z_block_threshold": 2.7,
        "iforest_warn_threshold": 0.58,
        "iforest_block_threshold": 0.74,
        "max_exposure_pct": 35.0,
        "max_sector_pct": 55.0,
        "max_open_positions": 10,
        "risk_per_trade_pct": 2.0,
        "min_avg_value_idr": 1_000_000_000.0,
    },
}


@dataclass
class DecisionConfig:
    config_name: str = "default"
    min_return_base_pct: float = 1.0
    atr_return_multiplier: float = 0.55
    max_cp_width_base_pct: float = 12.0
    atr_width_multiplier: float = 2.2
    max_downside_cp_pct: float = -3.5
    min_reward_to_risk: float = 0.8
    min_confidence_floor: float = 0.45
    z_warn_threshold: float = 1.5
    z_block_threshold: float = 2.0
    iforest_warn_threshold: float = 0.50
    iforest_block_threshold: float = 0.65
    max_stale_minutes: int = 2880
    stop_atr_multiplier: float = 1.5
    take_profit_rr_target: float = 2.0


def config_for_risk_mode(risk_mode: str = "konservatif") -> DecisionConfig:
    prof = RISK_PROFILES.get(risk_mode.lower(), RISK_PROFILES["konservatif"])
    return DecisionConfig(
        config_name=risk_mode.lower() if risk_mode.lower() in RISK_PROFILES else "konservatif",
        min_return_base_pct=prof["min_return_base_pct"],
        atr_return_multiplier=prof["atr_return_multiplier"],
        max_cp_width_base_pct=prof["max_cp_width_base_pct"],
        atr_width_multiplier=prof["atr_width_multiplier"],
        max_downside_cp_pct=prof["max_downside_cp_pct"],
        min_reward_to_risk=prof["min_reward_to_risk"],
        min_confidence_floor=prof["min_confidence_floor"],
        z_warn_threshold=prof["z_warn_threshold"],
        z_block_threshold=prof["z_block_threshold"],
        iforest_warn_threshold=prof["iforest_warn_threshold"],
        iforest_block_threshold=prof["iforest_block_threshold"],
        stop_atr_multiplier=1.5 if risk_mode == "konservatif" else 1.75,
        take_profit_rr_target=max(1.5, prof["min_reward_to_risk"]),
    )


def load_active_decision_config() -> DecisionConfig:
    try:
        from ..data.repository import get_conn

        with get_conn() as conn:
            row = conn.execute(
                "SELECT * FROM decision_configs WHERE is_active=1 ORDER BY updated_at DESC LIMIT 1"
            ).fetchone()
            if row:
                d = dict(row)
                return DecisionConfig(
                    config_name=d["config_name"],
                    min_return_base_pct=float(d["min_return_base_pct"]),
                    atr_return_multiplier=float(d["atr_return_multiplier"]),
                    max_cp_width_base_pct=float(d["max_cp_width_base_pct"]),
                    atr_width_multiplier=float(d["atr_width_multiplier"]),
                    max_downside_cp_pct=float(d["max_downside_cp_pct"]),
                    min_reward_to_risk=float(d["min_reward_to_risk"]),
                    min_confidence_floor=float(d["min_confidence_floor"]),
                    z_warn_threshold=float(d["z_warn_threshold"]),
                    z_block_threshold=float(d["z_block_threshold"]),
                    iforest_warn_threshold=float(d["iforest_warn_threshold"]),
                    iforest_block_threshold=float(d["iforest_block_threshold"]),
                    max_stale_minutes=int(d["max_stale_minutes"]),
                    stop_atr_multiplier=float(d["stop_atr_multiplier"]),
                    take_profit_rr_target=float(d["take_profit_rr_target"]),
                )
    except Exception:
        pass
    return DecisionConfig()


def save_decision_config(cfg: DecisionConfig) -> Dict:
    from ..data.repository import get_conn

    now = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        conn.execute("UPDATE decision_configs SET is_active=0")
        conn.execute(
            """
            INSERT INTO decision_configs (
                config_name, is_active, min_return_base_pct, atr_return_multiplier,
                max_cp_width_base_pct, atr_width_multiplier, max_downside_cp_pct,
                min_reward_to_risk, min_confidence_floor, z_warn_threshold,
                z_block_threshold, iforest_warn_threshold, iforest_block_threshold,
                max_stale_minutes, stop_atr_multiplier, take_profit_rr_target, updated_at
            ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(config_name) DO UPDATE SET
                is_active=1,
                min_return_base_pct=excluded.min_return_base_pct,
                atr_return_multiplier=excluded.atr_return_multiplier,
                max_cp_width_base_pct=excluded.max_cp_width_base_pct,
                atr_width_multiplier=excluded.atr_width_multiplier,
                max_downside_cp_pct=excluded.max_downside_cp_pct,
                min_reward_to_risk=excluded.min_reward_to_risk,
                min_confidence_floor=excluded.min_confidence_floor,
                z_warn_threshold=excluded.z_warn_threshold,
                z_block_threshold=excluded.z_block_threshold,
                iforest_warn_threshold=excluded.iforest_warn_threshold,
                iforest_block_threshold=excluded.iforest_block_threshold,
                max_stale_minutes=excluded.max_stale_minutes,
                stop_atr_multiplier=excluded.stop_atr_multiplier,
                take_profit_rr_target=excluded.take_profit_rr_target,
                updated_at=excluded.updated_at
            """,
            (
                cfg.config_name,
                cfg.min_return_base_pct,
                cfg.atr_return_multiplier,
                cfg.max_cp_width_base_pct,
                cfg.atr_width_multiplier,
                cfg.max_downside_cp_pct,
                cfg.min_reward_to_risk,
                cfg.min_confidence_floor,
                cfg.z_warn_threshold,
                cfg.z_block_threshold,
                cfg.iforest_warn_threshold,
                cfg.iforest_block_threshold,
                cfg.max_stale_minutes,
                cfg.stop_atr_multiplier,
                cfg.take_profit_rr_target,
                now,
            ),
        )
    return {**asdict(cfg), "updated_at": now}


@dataclass
class DecisionContext:
    ticker_status: str
    stale_minutes: int
    anomaly_zscore: float
    anomaly_iforest: float
    predicted_returns: List[float]
    cp_lower_pct: float
    cp_upper_pct: float
    cp_width_pct: float
    atr_pct: float
    liquidity_ok: bool
    drift_active: bool
    active_event: bool
    horizon_days: int
    confidence_score: float = 0.70
    regime: str = "normal"  # calm | normal | high_vol
    trend_regime: str = "sideways"  # uptrend | sideways | downtrend
    z_warn_threshold: float = 1.5
    iforest_warn_threshold: float = 0.5
    z_block_threshold: float = 2.0
    iforest_block_threshold: float = 0.65
    config: DecisionConfig | None = None


@dataclass
class DecisionResult:
    decision: str
    gate: str
    score: int
    size_multiplier: float
    entry_zone: tuple[float, float] | None
    stop_loss_pct: float | None
    take_profit_pct: float | None
    invalidation: str
    valid_until: str
    rationale: str
    sell_subtype: Optional[str] = None
    sell_subtype_label: Optional[str] = None
    score_breakdown: Dict[str, int] = field(default_factory=dict)
    layers: Dict[str, str] = field(default_factory=dict)
    why_not_buy: Optional[str] = None
    notification_eligible: bool = False


def decision_context_from_signal(
    signal: Dict,
    *,
    stale_minutes: int = 0,
    liquidity_ok: bool = True,
    drift_active: bool = False,
    active_event: bool = False,
    z_warn_threshold: float | None = None,
    iforest_warn_threshold: float | None = None,
    z_block_threshold: float | None = None,
    iforest_block_threshold: float | None = None,
    config: DecisionConfig | None = None,
    trend_regime: str = "sideways",
    atr_pct_override: float | None = None,
    horizon_returns: Optional[List[float]] = None,
) -> DecisionContext:
    cfg = config or load_active_decision_config()
    atr_est = atr_pct_override if (atr_pct_override and atr_pct_override > 0) else max(0.5, float(signal["cp_width_pct"]) / 4.0)
    regime = "high_vol" if atr_est >= 3.5 else ("calm" if atr_est <= 1.6 else "normal")
    dir_acc = signal.get("oos_dir_acc_pct")
    conf = float(dir_acc) / 100.0 if dir_acc is not None else 0.55

    return DecisionContext(
        ticker_status=signal["trading_status"],
        stale_minutes=stale_minutes,
        anomaly_zscore=float(signal["vol_zscore_20"]),
        anomaly_iforest=float(signal["iforest_score"]),
        predicted_returns=horizon_returns if horizon_returns else [float(signal["pred_return_pct"])],
        cp_lower_pct=float(signal["cp_lower_pct"]),
        cp_upper_pct=float(signal["cp_upper_pct"]),
        cp_width_pct=float(signal["cp_width_pct"]),
        atr_pct=atr_est,
        liquidity_ok=liquidity_ok,
        drift_active=drift_active,
        active_event=active_event,
        horizon_days=int(signal["horizon_days"]),
        confidence_score=conf,
        regime=regime,
        trend_regime=trend_regime,
        z_warn_threshold=cfg.z_warn_threshold if z_warn_threshold is None else z_warn_threshold,
        iforest_warn_threshold=cfg.iforest_warn_threshold if iforest_warn_threshold is None else iforest_warn_threshold,
        z_block_threshold=cfg.z_block_threshold if z_block_threshold is None else z_block_threshold,
        iforest_block_threshold=cfg.iforest_block_threshold if iforest_block_threshold is None else iforest_block_threshold,
        config=cfg,
    )


def _compute_score_breakdown(context: DecisionContext, mean_ret: float, risk_warning: bool, blocked: bool) -> Dict[str, int]:
    s_mag = int(max(0, min(20, (mean_ret + 2.0) * 4.0)))
    s_cp_margin = int(max(0, min(20, (context.cp_lower_pct + 6.0) * 2.5)))
    s_cp_width = int(max(0, min(15, 15.0 - max(0.0, context.cp_width_pct - 5.0) * 0.9)))
    pos_cnt = sum(1 for v in context.predicted_returns if v > 0)
    s_consensus = int(round((pos_cnt / max(1, len(context.predicted_returns))) * 15))
    s_trend = 10 if context.trend_regime == "uptrend" else (5 if context.trend_regime == "sideways" else 1)
    s_anom = 0 if blocked else (5 if risk_warning else 10)
    s_drift = 0 if context.drift_active else 5
    s_liq = 5 if context.liquidity_ok else 0
    return {
        "magnitude": s_mag,
        "cp_margin": s_cp_margin,
        "cp_width": s_cp_width,
        "consensus": s_consensus,
        "trend": s_trend,
        "anomaly_safety": s_anom,
        "drift_stability": s_drift,
        "liquidity": s_liq,
    }


def evaluate_decision(context: DecisionContext) -> DecisionResult:
    cfg = context.config or DecisionConfig()
    risk_warning = (
        abs(context.anomaly_zscore) >= context.z_warn_threshold
        or context.anomaly_iforest >= context.iforest_warn_threshold
    )
    stale_limit = 60 if cfg.max_stale_minutes == 2880 else cfg.max_stale_minutes
    returns = context.predicted_returns
    mean_return = sum(returns) / len(returns) if returns else 0.0

    blocked_reasons = []
    if context.ticker_status != "aktif":
        blocked_reasons.append("status emiten")
    if context.stale_minutes > stale_limit:
        blocked_reasons.append("data stale")
    if abs(context.anomaly_zscore) >= context.z_block_threshold or context.anomaly_iforest >= context.iforest_block_threshold:
        blocked_reasons.append("anomali volume")
    if context.drift_active:
        blocked_reasons.append("drift ADWIN aktif")
    if context.active_event:
        blocked_reasons.append("event material")
    if not context.liquidity_ok:
        blocked_reasons.append("likuiditas rendah")

    is_blocked = len(blocked_reasons) > 0
    breakdown = _compute_score_breakdown(context, mean_return, risk_warning, is_blocked)
    total_score = max(0, min(100, sum(breakdown.values())))

    layer_pred = f"Arah proyeksi {mean_return:+.2f}% pada {len(returns)} horizon (tren mayor: {context.trend_regime})."
    layer_cp = f"Rentang CP [{context.cp_lower_pct:+.2f}%, {context.cp_upper_pct:+.2f}%], lebar {context.cp_width_pct:.2f}%, akurasi arah OOS {context.confidence_score * 100:.1f}%."

    if is_blocked:
        layer_gate = f"Gate risiko DIBLOKIR karena: {', '.join(blocked_reasons)}."
        return DecisionResult(
            decision="no_trade",
            gate="diblokir",
            score=0,
            size_multiplier=0.0,
            entry_zone=None,
            stop_loss_pct=None,
            take_profit_pct=None,
            invalidation="Tunggu hingga seluruh gerbang risiko kembali normal pada penutupan bursa berikutnya.",
            valid_until="close berikutnya",
            rationale="NO-TRADE: " + ", ".join(blocked_reasons),
            sell_subtype="exit_risk",
            sell_subtype_label="Exit / tunda (risiko)",
            score_breakdown=breakdown,
            layers={"prediction": layer_pred, "conformal": layer_cp, "risk_gate": layer_gate},
            why_not_buy=f"Bukan BUY karena gate risiko aktif ({', '.join(blocked_reasons)}).",
            notification_eligible=False,
        )

    if not returns:
        return DecisionResult(
            "hold",
            "waspada" if risk_warning else "lolos",
            20,
            0.0,
            None,
            None,
            None,
            "Sinyal prediksi tidak tersedia.",
            "close berikutnya",
            "HOLD: prediksi kosong.",
            score_breakdown=breakdown,
            layers={"prediction": "Tidak ada prediksi.", "conformal": layer_cp, "risk_gate": "Data tidak lengkap."},
            why_not_buy="Bukan BUY karena output prediksi kosong.",
        )

    horizon_scale = max(0.7, min(1.5, context.horizon_days / 5.0))
    adaptive_min_ret = max(cfg.min_return_base_pct, context.atr_pct * cfg.atr_return_multiplier) * min(1.2, max(0.85, horizon_scale))
    adaptive_max_width = max(14.0, cfg.max_cp_width_base_pct + context.atr_pct * cfg.atr_width_multiplier) if context.regime == "high_vol" else 14.0

    if context.config is None:
        adaptive_min_ret = 1.2
        adaptive_max_width = 14.0
        min_down_bound = -1.5
        max_up_bound_sell = 1.0
    else:
        min_down_bound = cfg.max_downside_cp_pct
        max_up_bound_sell = 1.2

    positive = sum(value >= adaptive_min_ret for value in returns)
    negative = sum(value <= -adaptive_min_ret for value in returns)
    conf_ok = context.confidence_score >= cfg.min_confidence_floor
    trend_blocks_buy = context.config is not None and context.trend_regime == "downtrend" and mean_return < adaptive_min_ret * 1.4

    layer_gate = (
        f"Gate risiko WASPADA (Z {context.anomaly_zscore:+.2f}σ, IF {context.anomaly_iforest:.2f}); porsi dibatasi 50%."
        if risk_warning
        else f"Gate risiko LOLOS (Z {context.anomaly_zscore:+.2f}σ, IF {context.anomaly_iforest:.2f}, likuiditas cukup, tanpa event/drift)."
    )

    if positive == len(returns) and context.cp_lower_pct >= min_down_bound and context.cp_width_pct <= adaptive_max_width and conf_ok and not trend_blocks_buy:
        stop = max(0.5, context.atr_pct * cfg.stop_atr_multiplier)
        take_profit = max(stop * cfg.take_profit_rr_target, mean_return)
        return DecisionResult(
            decision="buy",
            gate="waspada" if risk_warning else "lolos",
            score=max(55, total_score),
            size_multiplier=0.5 if risk_warning else 1.0,
            entry_zone=(context.cp_lower_pct, context.cp_upper_pct),
            stop_loss_pct=-round(stop, 2),
            take_profit_pct=round(take_profit, 2),
            invalidation="Batal jika harga menembus di bawah stop-loss ATR, volume Z-score melonjak di atas batas blokir, atau drift ADWIN aktif.",
            valid_until="close berikutnya",
            rationale=f"BUY ({context.regime}): seluruh horizon >= +{adaptive_min_ret:.2f}% dan pita CP {context.cp_width_pct:.2f}% <= {adaptive_max_width:.1f}%.",
            score_breakdown=breakdown,
            layers={"prediction": layer_pred, "conformal": layer_cp, "risk_gate": layer_gate},
            why_not_buy=None,
            notification_eligible=not risk_warning and context.stale_minutes <= 1440,
        )

    if negative == len(returns) and context.cp_upper_pct <= max_up_bound_sell:
        if context.trend_regime == "downtrend":
            subtype, subtype_lbl = "cut_loss", "Cut loss / hindari"
        elif context.trend_regime == "uptrend":
            subtype, subtype_lbl = "take_profit", "Ambil profit bertahap"
        else:
            subtype, subtype_lbl = "avoid_entry", "Hindari entry"
        return DecisionResult(
            decision="sell",
            gate="waspada" if risk_warning else "lolos",
            score=max(30, total_score),
            size_multiplier=0.0,
            entry_zone=None,
            stop_loss_pct=-round(max(0.5, context.atr_pct * cfg.stop_atr_multiplier), 2),
            take_profit_pct=None,
            invalidation="Batal jika prediksi kembali positif dan harga ditutup di atas MA20.",
            valid_until="close berikutnya",
            rationale=f"SELL ({subtype_lbl}): seluruh horizon negatif ({mean_return:+.2f}%).",
            sell_subtype=subtype,
            sell_subtype_label=subtype_lbl,
            score_breakdown=breakdown,
            layers={"prediction": layer_pred, "conformal": layer_cp, "risk_gate": layer_gate},
            why_not_buy=f"Bukan BUY karena proyeksi arah negatif ({mean_return:+.2f}%) dan batas atas CP ({context.cp_upper_pct:+.2f}%) lemah.",
            notification_eligible=False,
        )

    if context.cp_width_pct > adaptive_max_width:
        hold_reason = f"HOLD: lebar interval CP {context.cp_width_pct:.2f}% terlalu besar untuk entry."
    elif positive and negative:
        hold_reason = "HOLD: horizon prediksi tidak konsisten."
    elif trend_blocks_buy:
        hold_reason = "HOLD: tren mayor sedang turun (downtrend); hindari melawan arus tanpa konfirmasi balik arah."
    elif not conf_ok:
        hold_reason = f"HOLD: keyakinan OOS ({context.confidence_score * 100:.1f}%) di bawah batas minimum ({cfg.min_confidence_floor * 100:.0f}%)."
    elif positive == len(returns) and context.cp_lower_pct < min_down_bound:
        hold_reason = f"HOLD: batas bawah CP ({context.cp_lower_pct:.2f}%) belum lolos batas entry ({min_down_bound:.2f}%)."
    else:
        hold_reason = f"HOLD: return prediksi ({mean_return:+.2f}%) belum memenuhi ambang adaptif ({adaptive_min_ret:.2f}%)."

    return DecisionResult(
        decision="hold",
        gate="waspada" if risk_warning else "lolos",
        score=min(69, total_score),
        size_multiplier=0.5 if risk_warning else 0.0,
        entry_zone=None,
        stop_loss_pct=-round(max(0.5, context.atr_pct * cfg.stop_atr_multiplier), 2),
        take_profit_pct=round(max(1.0, context.atr_pct * cfg.take_profit_rr_target), 2),
        invalidation="Batal jika prediksi melewati ambang adaptif atau kondisi risiko berubah.",
        valid_until="close berikutnya",
        rationale=hold_reason,
        score_breakdown=breakdown,
        layers={"prediction": layer_pred, "conformal": layer_cp, "risk_gate": layer_gate},
        why_not_buy=hold_reason.replace("HOLD: ", "Bukan BUY karena "),
        notification_eligible=False,
    )


def build_action_levels_idr(spot: float, result: DecisionResult) -> Dict:
    stop_price = round_to_tick(spot * (1.0 + (result.stop_loss_pct or -2.5) / 100.0), "floor")
    tp_price = round_to_tick(spot * (1.0 + (result.take_profit_pct or 4.5) / 100.0), "ceil")
    entry_lo = round_to_tick(spot * 0.992, "floor")
    entry_hi = round_to_tick(spot * 1.005, "ceil")
    return {
        "entry_zone_idr": [entry_lo, entry_hi] if result.decision == "buy" else None,
        "stop_loss_idr": stop_price,
        "take_profit_idr": tp_price,
        "rr_ratio": round((tp_price - spot) / max(1.0, spot - stop_price), 2) if tp_price > spot > stop_price else 0.0,
    }


def evaluate_bab3_decision(
    *,
    trading_status: str,
    z_score: float,
    if_score: float,
    pred_return_pct: float,
    cp_lower_pct: float,
    drift_recent: bool = False,
    pred_threshold_pct: float = 1.2,
    cp_lower_threshold_pct: float = -1.5,
    z_warn: float = 1.5,
    z_block: float = 2.0,
    if_warn: float = 0.50,
    if_block: float = 0.65,
    avoid_threshold_pct: float = -3.0,
) -> Dict:
    """Exact rule sequence from Proposal Bab 3 Tabel 3.10 (p. 53).

    1. Status emiten != aktif, Z >= z_block, atau (Z > 0 dan IF >= if_block) -> NO TRADE
    2. Z >= z_warn, atau (Z > 0 dan IF >= if_warn), atau drift_recent (20H) -> Waspada
    3. Prediksi >= pred_threshold dan CP bawah >= cp_lower_threshold -> BUY (50% jika Waspada)
    4. Prediksi <= -3,0% -> HINDARI
    5. Selain itu -> HOLD
    """
    if trading_status != "aktif" or z_score >= z_block or (z_score > 0.0 and if_score >= if_block):
        return {
            "gate": "diblokir",
            "decision": "no_trade",
            "label": "NO TRADE",
            "size_multiplier": 0.0,
        }
    is_waspada = (
        z_score >= z_warn
        or (z_score > 0.0 and if_score >= if_warn)
        or bool(drift_recent)
    )
    gate = "waspada" if is_waspada else "lolos"
    if pred_return_pct >= pred_threshold_pct and cp_lower_pct >= cp_lower_threshold_pct:
        return {
            "gate": gate,
            "decision": "buy",
            "label": "BUY (50%)" if is_waspada else "BUY",
            "size_multiplier": 0.5 if is_waspada else 1.0,
        }
    if pred_return_pct <= avoid_threshold_pct:
        return {
            "gate": gate,
            "decision": "sell",
            "label": "HINDARI",
            "size_multiplier": 0.0,
        }
    return {
        "gate": gate,
        "decision": "hold",
        "label": "HOLD",
        "size_multiplier": 0.0,
    }
