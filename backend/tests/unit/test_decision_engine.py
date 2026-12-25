from app.domain.decision_engine import (
    DecisionContext,
    decision_context_from_signal,
    evaluate_decision,
)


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
    assert result.gate == "lolos"


def test_wide_conformal_interval_holds_without_marking_risk_gate_warning():
    context = DecisionContext(
        ticker_status="aktif",
        stale_minutes=10,
        anomaly_zscore=0.5,
        anomaly_iforest=0.4,
        predicted_returns=[0.2],
        cp_lower_pct=-8.0,
        cp_upper_pct=8.0,
        cp_width_pct=16.0,
        atr_pct=1.2,
        liquidity_ok=True,
        drift_active=False,
        active_event=False,
        horizon_days=5,
    )

    result = evaluate_decision(context)

    assert result.decision == "hold"
    assert result.gate == "lolos"
    assert "lebar interval CP" in result.rationale


def test_single_neutral_prediction_is_not_reported_as_inconsistent_horizons():
    context = DecisionContext(
        ticker_status="aktif",
        stale_minutes=0,
        anomaly_zscore=0.5,
        anomaly_iforest=0.4,
        predicted_returns=[0.2],
        cp_lower_pct=-2.0,
        cp_upper_pct=2.0,
        cp_width_pct=4.0,
        atr_pct=1.0,
        liquidity_ok=True,
        drift_active=False,
        active_event=False,
        horizon_days=3,
    )

    result = evaluate_decision(context)

    assert result.decision == "hold"
    assert result.gate == "lolos"
    assert "horizon prediksi tidak konsisten" not in result.rationale
    assert "horizon" not in result.invalidation.lower()


def test_historical_adwin_count_does_not_activate_drift_gate():
    signal = {
        "trading_status": "aktif",
        "vol_zscore_20": -0.57,
        "iforest_score": 0.34,
        "pred_return_pct": 1.0,
        "cp_lower_pct": -3.0,
        "cp_upper_pct": 3.0,
        "cp_width_pct": 6.0,
        "horizon_days": 5,
        "adwin_drifts": 38,
    }

    context = decision_context_from_signal(signal)
    result = evaluate_decision(context)

    assert context.drift_active is False
    assert result.gate != "diblokir"
    assert "drift" not in result.rationale.lower()
