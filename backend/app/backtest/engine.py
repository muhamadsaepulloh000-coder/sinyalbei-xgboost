"""Realistic IDX Backtesting Engine: fees, slippage, spread, liquidity cap, lot rounding, and turnover."""

import math
from dataclasses import dataclass
from typing import Dict, List, Tuple

import numpy as np


@dataclass
class BacktestConfig:
    lot_size: int = 100
    buy_fee: float = 0.0015
    sell_fee: float = 0.0025
    slippage_bps: float = 5.0
    half_spread_bps: float = 5.0
    max_volume_pct: float = 0.05
    min_avg_volume_shares: float = 50_000.0


def fill_lots(
    requested_shares: int,
    avg_volume: float,
    max_volume_pct: float,
    config: BacktestConfig,
) -> int:
    if requested_shares <= 0 or avg_volume <= 0:
        return 0
    liquidity_limit = int(avg_volume * max_volume_pct)
    executable = min(requested_shares, liquidity_limit)
    return int(executable // config.lot_size * config.lot_size)


def apply_round_trip_cost(entry_price: float, exit_price: float, config: BacktestConfig) -> float:
    gross_return = (exit_price - entry_price) / entry_price
    slippage = config.slippage_bps / 10_000.0
    net_return = gross_return - config.buy_fee - config.sell_fee - (2.0 * slippage)
    return net_return


def apply_realistic_cost_pct(gross_ret_pct: float, config: BacktestConfig | None = None) -> float:
    """Applies IDX fees + slippage + spread in percent units for portfolio ablation curves."""
    cfg = config or BacktestConfig()
    cost_pct = (cfg.buy_fee + cfg.sell_fee + 2.0 * (cfg.slippage_bps / 10_000.0) + 2.0 * (cfg.half_spread_bps / 10_000.0)) * 100.0
    return gross_ret_pct - cost_pct


def _compute_portfolio_curve(
    trades_by_date: Dict[str, List[float]], all_dates: List[str], initial: float = 100.0
) -> Tuple[List[float], Dict]:
    equity = initial
    peak = initial
    max_dd = 0.0
    curve: List[float] = []
    period_rets: List[float] = []
    all_trade_rets: List[float] = []
    active_days = 0

    for dt in all_dates:
        rs = trades_by_date.get(dt, [])
        if rs:
            active_days += 1
            avg_r = float(np.mean(rs)) / 100.0
            equity *= 1.0 + avg_r * 0.35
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
    turnover_pct = (active_days * 0.35 / n_years) * 100.0

    return curve, {
        "total_return_pct": round(total_ret, 2),
        "cagr_pct": round(cagr, 2),
        "sharpe_ratio": round(sharpe, 2),
        "max_drawdown_pct": round(max_dd, 2),
        "win_rate_pct": round(win_rate, 1),
        "avg_trade_ret_pct": round(avg_trade, 2),
        "total_trades": len(all_trade_rets),
        "turnover_pct": round(turnover_pct, 1),
    }
