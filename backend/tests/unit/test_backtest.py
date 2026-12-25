import numpy as np

from app.backtest.engine import (
    BacktestConfig,
    _compute_portfolio_curve,
    apply_round_trip_cost,
    fill_lots,
)
from app.backtest.metrics import _classification_metrics, max_drawdown


def test_fill_lots_rounds_down_to_lot_and_rejects_no_liquidity():
    config = BacktestConfig()

    filled = fill_lots(requested_shares=150, avg_volume=1_000, max_volume_pct=0.10, config=config)
    blocked = fill_lots(requested_shares=100, avg_volume=50, max_volume_pct=0.10, config=config)

    assert filled == 100
    assert blocked == 0


def test_round_trip_cost_and_max_drawdown_are_reported():
    config = BacktestConfig()

    net = apply_round_trip_cost(entry_price=1000.0, exit_price=1100.0, config=config)

    assert net < 0.10
    assert max_drawdown([100.0, 90.0, 95.0, 80.0]) == 0.20


def test_portfolio_curve_preserves_equity_rounding_and_trade_statistics():
    curve, stats = _compute_portfolio_curve(
        {"2025-01-02": [5.0, -1.0]},
        ["2025-01-02", "2025-01-03"],
    )

    assert curve == [100.7, 100.7]
    assert stats["total_return_pct"] == 0.7
    assert stats["total_trades"] == 2
    assert stats["win_rate_pct"] == 50.0


def test_classification_metrics_handle_missing_positive_predictions():
    metrics = _classification_metrics(np.array([1.0, -1.0]), np.array([-1.0, -1.0]))

    assert metrics == {"dir_acc": 50.0, "precision": 0.0, "recall": 0.0, "f1": 0.0}
