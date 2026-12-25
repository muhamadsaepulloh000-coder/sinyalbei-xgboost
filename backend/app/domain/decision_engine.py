from dataclasses import dataclass
from typing import Dict, List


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
    z_warn_threshold: float = 1.5
    iforest_warn_threshold: float = 0.5
    z_block_threshold: float = 2.0
    iforest_block_threshold: float = 0.65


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


def decision_context_from_signal(
    signal: Dict,
    *,
    stale_minutes: int = 0,
    liquidity_ok: bool = True,
    drift_active: bool = False,
    active_event: bool = False,
    z_warn_threshold: float = 1.5,
    iforest_warn_threshold: float = 0.5,
    z_block_threshold: float = 2.0,
    iforest_block_threshold: float = 0.65,
) -> DecisionContext:
    return DecisionContext(
        ticker_status=signal["trading_status"],
        stale_minutes=stale_minutes,
        anomaly_zscore=float(signal["vol_zscore_20"]),
        anomaly_iforest=float(signal["iforest_score"]),
        predicted_returns=[float(signal["pred_return_pct"])],
        cp_lower_pct=float(signal["cp_lower_pct"]),
        cp_upper_pct=float(signal["cp_upper_pct"]),
        cp_width_pct=float(signal["cp_width_pct"]),
        atr_pct=max(0.5, float(signal["cp_width_pct"]) / 4.0),
        liquidity_ok=liquidity_ok,
        drift_active=drift_active,
        active_event=active_event,
        horizon_days=int(signal["horizon_days"]),
        z_warn_threshold=z_warn_threshold,
        iforest_warn_threshold=iforest_warn_threshold,
        z_block_threshold=z_block_threshold,
        iforest_block_threshold=iforest_block_threshold,
    )


def evaluate_decision(context: DecisionContext) -> DecisionResult:
    risk_warning = (
        abs(context.anomaly_zscore) >= context.z_warn_threshold
        or context.anomaly_iforest >= context.iforest_warn_threshold
        or context.cp_width_pct > 14.0
    )
    if (
        context.ticker_status != "aktif"
        or context.stale_minutes > 60
        or abs(context.anomaly_zscore) >= context.z_block_threshold
        or context.anomaly_iforest >= context.iforest_block_threshold
        or context.drift_active
        or context.active_event
        or not context.liquidity_ok
    ):
        reasons = []
        if context.ticker_status != "aktif":
            reasons.append("status emiten")
        if context.stale_minutes > 60:
            reasons.append("data stale")
        if (
            abs(context.anomaly_zscore) >= context.z_block_threshold
            or context.anomaly_iforest >= context.iforest_block_threshold
        ):
            reasons.append("anomali")
        if context.drift_active:
            reasons.append("drift")
        if context.active_event:
            reasons.append("event berisiko")
        if not context.liquidity_ok:
            reasons.append("likuiditas")
        return DecisionResult(
            decision="no_trade",
            gate="diblokir",
            score=0,
            size_multiplier=0.0,
            entry_zone=None,
            stop_loss_pct=None,
            take_profit_pct=None,
            invalidation="Gerbang risiko aktif.",
            valid_until="close berikutnya",
            rationale="NO-TRADE: " + ", ".join(reasons),
        )

    returns = context.predicted_returns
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
        )

    mean_return = sum(returns) / len(returns)
    positive = sum(value >= 1.2 for value in returns)
    negative = sum(value <= -1.2 for value in returns)
    if positive == len(returns) and context.cp_lower_pct >= -1.5 and context.cp_width_pct <= 14.0:
        stop = max(0.5, context.atr_pct * 1.5)
        take_profit = max(stop * 1.5, mean_return)
        return DecisionResult(
            decision="buy",
            gate="waspada" if risk_warning else "lolos",
            score=min(100, max(50, int(50 + mean_return * 8))),
            size_multiplier=0.5 if risk_warning else 1.0,
            entry_zone=(context.cp_lower_pct, context.cp_upper_pct),
            stop_loss_pct=-stop,
            take_profit_pct=take_profit,
            invalidation="Batal jika harga keluar dari entry zone atau drift/anomali aktif.",
            valid_until="close berikutnya",
            rationale="BUY: semua horizon positif dan inter-val CP lolos risiko.",
        )
    if negative == len(returns) and context.cp_upper_pct <= 1.0:
        return DecisionResult(
            decision="sell",
            gate="waspada" if risk_warning else "lolos",
            score=min(100, max(50, int(50 + abs(mean_return) * 8))),
            size_multiplier=0.5,
            entry_zone=None,
            stop_loss_pct=None,
            take_profit_pct=None,
            invalidation="Batal jika prediksi berubah atau data menjadi stale.",
            valid_until="close berikutnya",
            rationale="SELL/Hindari: semua horizon negatif.",
        )
    return DecisionResult(
        decision="hold",
        gate="waspada" if risk_warning else "lolos",
        score=max(20, int(40 - context.cp_width_pct)),
        size_multiplier=0.5,
        entry_zone=None,
        stop_loss_pct=-max(0.5, context.atr_pct * 1.5),
        take_profit_pct=max(1.0, context.atr_pct * 2.0),
        invalidation="Batal jika horizon kembali konsisten.",
        valid_until="close berikutnya",
        rationale="HOLD: horizon prediksi tidak konsisten.",
    )
