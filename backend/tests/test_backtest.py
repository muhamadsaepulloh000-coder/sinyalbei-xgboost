import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.backtest.engine import BacktestConfig, apply_round_trip_cost, fill_lots
from app.backtest.metrics import max_drawdown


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
