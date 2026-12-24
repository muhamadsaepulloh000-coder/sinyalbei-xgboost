import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.domain.decision_engine import DecisionContext, evaluate_decision


def test_stale_or_anomalous_data_forces_no_trade():
    context = DecisionContext(
        ticker_status="aktif",
        stale_minutes=180,
        anomaly_zscore=3.0,
        anomaly_iforest=0.8,
        predicted_returns=[2.0],
        cp_lower_pct=-1.0,
        cp_upper_pct=4.0,
        cp_width_pct=5.0,
        atr_pct=1.0,
        liquidity_ok=True,
        drift_active=False,
        active_event=False,
        horizon_days=5,
    )

    result = evaluate_decision(context)

    assert result.decision == "no_trade"
    assert result.gate == "diblokir"


def test_conflicting_horizons_default_to_hold():
    context = DecisionContext(
        ticker_status="aktif",
        stale_minutes=10,
        anomaly_zscore=0.5,
        anomaly_iforest=0.4,
        predicted_returns=[2.0, -1.5, -2.0],
        cp_lower_pct=-1.0,
        cp_upper_pct=2.0,
        cp_width_pct=3.0,
        atr_pct=1.2,
        liquidity_ok=True,
        drift_active=False,
        active_event=False,
        horizon_days=5,
    )

    result = evaluate_decision(context)

    assert result.decision == "hold"
