import numpy as np
import pandas as pd

from app.ml.features import build_causal_features
from app.ml.baseline import (
    MeanReturnBaseline,
    evaluate_baseline,
    evaluate_promotion_gate,
)
from app.ml.trainer import (
    _is_label_mature,
    _past_training_slice,
    _promotion_run_status,
)


def _ohlcv_frame() -> pd.DataFrame:
    dates = pd.bdate_range("2025-01-02", periods=12).strftime("%Y-%m-%d")
    close = np.arange(100.0, 112.0)
    return pd.DataFrame(
        {
            "trade_date": dates,
            "open_price": close + 1.0,
            "high_price": close + 2.0,
            "low_price": close - 2.0,
            "close_price": close,
            "volume": np.full(len(close), 100_000.0),
        }
    )


def test_executable_target_uses_next_open_and_close_at_exact_horizon():
    frame = _ohlcv_frame()
    horizon = 3

    result = build_causal_features(frame, ihsg_df=None, horizon=horizon)

    expected = ((frame.loc[horizon, "close_price"] / frame.loc[1, "open_price"]) - 1) * 100
    assert result.loc[0, "target_date"] == frame.loc[horizon, "trade_date"]
    assert result.loc[0, "target_ret_o2c"] == expected
    assert result.loc[len(frame) - horizon :, "target_ret_o2c"].isna().all()


def test_labeled_rows_exclude_target_dates_on_or_after_boundary():
    frame = _ohlcv_frame()
    features = build_causal_features(frame, ihsg_df=None, horizon=3)
    boundary = frame.loc[8, "trade_date"]

    train = features.loc[features["target_date"] < boundary]
    calibration = features.loc[
        (features["trade_date"] >= frame.loc[4, "trade_date"])
        & (features["target_date"] < boundary)
    ]
    oos = features.loc[features["trade_date"] >= boundary]

    assert train["target_date"].max() < boundary
    assert calibration["target_date"].max() < boundary
    assert set(train["trade_date"]).isdisjoint(set(oos["trade_date"]))


def test_corporate_action_jump_marker_aligns_to_the_target_close():
    frame = _ohlcv_frame()
    frame.loc[5, "close_price"] = 200.0
    result = build_causal_features(frame, ihsg_df=None, horizon=3)

    assert result.loc[2, "target_date"] == frame.loc[5, "trade_date"]
    assert result.loc[2, "is_corp_action_jump"] == 1


def test_training_slice_uses_target_dates_after_corporate_action_rows_are_removed():
    frame = _ohlcv_frame()
    labeled = build_causal_features(frame, ihsg_df=None, horizon=3)
    labeled = labeled.loc[labeled.index != 3].reset_index(drop=True)
    boundary = frame.loc[8, "trade_date"]

    train = _past_training_slice(labeled, boundary, train_window=100)

    assert not train.empty
    assert (train["target_date"] < boundary).all()


def test_training_and_calibration_labels_mature_before_the_next_split():
    frame = _ohlcv_frame()
    labeled = build_causal_features(frame, ihsg_df=None, horizon=3)
    cal_start = frame.loc[5, "trade_date"]
    oos_start = frame.loc[9, "trade_date"]
    train = _past_training_slice(labeled, cal_start, train_window=100)
    calibration = labeled.loc[
        (labeled["trade_date"] >= cal_start)
        & (labeled["trade_date"] < oos_start)
        & (labeled["target_date"] < oos_start)
    ]

    assert (train["target_date"] < cal_start).all()
    assert (calibration["target_date"] < oos_start).all()


def test_baseline_is_fit_only_on_training_labels_and_reports_oos_sample_count():
    baseline = MeanReturnBaseline().fit(np.zeros((3, 1)), np.array([1.0, 2.0, 3.0]))
    predictions = baseline.predict(np.zeros((2, 1)))
    metrics = evaluate_baseline(np.array([4.0, 5.0]), predictions, prefix="mean")

    np.testing.assert_array_equal(predictions, np.array([2.0, 2.0]))
    assert metrics["mean_mae"] == 2.5
    assert metrics["mean_n"] == 2
    assert len(predictions) == 2


def test_baseline_metrics_mark_empty_oos_as_zero_samples():
    metrics = evaluate_baseline(np.array([]), np.array([]), prefix="empty")

    assert metrics["empty_n"] == 0
    assert metrics["empty_mae"] == 0.0


def test_promotion_gate_rejects_missing_comparable_incumbent_evidence():
    candidate = {
        "sample_count": 100,
        "oos_mae_pct": 3.0,
        "coverage_pct": 90.0,
        "fee_aware_return_pct": 8.0,
        "fee_aware_max_drawdown_pct": 4.0,
    }

    result = evaluate_promotion_gate(candidate, None, same_oos_dates=False)

    assert result["promote"] is False
    assert result["reason"] == "missing_comparable_incumbent"


def test_promotion_gate_requires_sample_and_no_calibration_or_risk_regression():
    incumbent = {
        "sample_count": 100,
        "oos_mae_pct": 3.5,
        "coverage_pct": 90.0,
        "fee_aware_return_pct": 6.0,
        "fee_aware_max_drawdown_pct": 5.0,
    }
    candidate = {
        **incumbent,
        "oos_mae_pct": 3.0,
        "fee_aware_return_pct": 7.0,
    }

    accepted = evaluate_promotion_gate(candidate, incumbent, same_oos_dates=True)
    too_small = evaluate_promotion_gate(
        {**candidate, "sample_count": 29}, incumbent, same_oos_dates=True
    )
    worse_calibration = evaluate_promotion_gate(
        {**candidate, "coverage_pct": 85.0}, incumbent, same_oos_dates=True
    )
    worse_risk = evaluate_promotion_gate(
        {**candidate, "fee_aware_max_drawdown_pct": 5.1},
        incumbent,
        same_oos_dates=True,
    )

    assert accepted["promote"] is True
    assert too_small["promote"] is False
    assert worse_calibration["promote"] is False
    assert worse_risk["promote"] is False


def test_unproven_training_run_remains_a_candidate_not_the_latest_incumbent():
    assert _promotion_run_status({"promote": False}) == "candidate"
    assert _promotion_run_status({"promote": True}) == "completed"


def test_residual_matures_by_target_date_not_filtered_row_count():
    assert _is_label_mature("2025-01-10", "2025-01-10") is True
    assert _is_label_mature("2025-01-13", "2025-01-10") is False
