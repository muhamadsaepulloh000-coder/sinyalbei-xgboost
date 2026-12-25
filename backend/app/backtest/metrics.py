from typing import Iterable, List


def max_drawdown(equity_curve: Iterable[float]) -> float:
    peak = None
    maximum = 0.0
    for value in equity_curve:
        if peak is None or value > peak:
            peak = value
        if peak:
            maximum = max(maximum, (peak - value) / peak)
    return maximum


def turnover_pct(trade_notional: float, portfolio_notional: float) -> float:
    if portfolio_notional <= 0:
        return 0.0
    return trade_notional / portfolio_notional * 100.0
