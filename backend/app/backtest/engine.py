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


def simulate_bab3_portfolio(
    signals_by_date: Dict[str, List[Dict]],
    all_dates: List[str],
    *,
    initial_equity: float = 100.0,
    max_positions: int = 10,
    position_weight: float = 0.10,
    buy_fee: float = 0.0015,
    sell_fee: float = 0.0025,
    slippage: float = 0.0010,
    max_open_jump_ratio: float = 1.20,
) -> Tuple[List[float], Dict]:
    """Long-only portfolio simulator matching Proposal Bab 3.4.1 (Tabel 3.27, pp. 66–67).

    Each candidate dict on date t expects:
      ticker, pred_return_pct, open_next, close_exit, close_signal, vol_next,
      exit_date, size_multiplier (1.0 or 0.5 for Waspada), allowed (bool).
    """
    equity = initial_equity
    peak = initial_equity
    max_dd = 0.0
    curve: List[float] = []
    daily_rets: List[float] = []
    open_positions: List[Dict] = []  # {ticker, exit_date, weight, entry_fill, exit_price}
    trade_returns_pct: List[float] = []
    capacity_rejected = 0
    blocked_count = 0

    for dt in all_dates:
        # 1. Close positions reaching exit_date
        still_open: List[Dict] = []
        day_pnl_frac = 0.0
        for pos in open_positions:
            if pos["exit_date"] <= dt:
                exit_fill = pos["exit_price"] * (1.0 - slippage)
                net_ret = (exit_fill * (1.0 - sell_fee)) / (pos["entry_fill"] * (1.0 + buy_fee)) - 1.0
                day_pnl_frac += pos["weight"] * net_ret
                trade_returns_pct.append(net_ret * 100.0)
            else:
                still_open.append(pos)
        open_positions = still_open

        if day_pnl_frac != 0.0:
            equity *= (1.0 + day_pnl_frac)
        daily_rets.append(day_pnl_frac)

        # 2. Evaluate new candidate entries ordered by highest predicted return
        candidates = sorted(
            signals_by_date.get(dt, []),
            key=lambda c: float(c.get("pred_return_pct", 0.0)),
            reverse=True,
        )
        open_tickers = {p["ticker"] for p in open_positions}
        for c in candidates:
            if not c.get("allowed", False):
                blocked_count += 1
                continue
            if c["ticker"] in open_tickers:
                continue
            # Zero-volume suspension check & 1.2x open-jump cancellation guard
            if float(c.get("vol_next", 1.0)) <= 0.0:
                blocked_count += 1
                continue
            open_next = float(c.get("open_next", 0.0))
            close_sig = float(c.get("close_signal", 0.0))
            if open_next <= 0.0 or (close_sig > 0.0 and open_next >= max_open_jump_ratio * close_sig):
                blocked_count += 1
                continue
            if len(open_positions) >= max_positions:
                capacity_rejected += 1
                continue
            weight = position_weight * float(c.get("size_multiplier", 1.0))
            if weight <= 0.0:
                blocked_count += 1
                continue
            open_positions.append({
                "ticker": c["ticker"],
                "exit_date": c["exit_date"],
                "weight": weight,
                "entry_fill": open_next * (1.0 + slippage),
                "exit_price": float(c.get("close_exit", open_next)),
            })
            open_tickers.add(c["ticker"])

        if equity > peak:
            peak = equity
        dd = ((equity - peak) / peak) * 100.0
        if dd < max_dd:
            max_dd = dd
        curve.append(round(equity, 2))

    # Metrics
    n_years = max(0.25, len(all_dates) / 252.0)
    total_ret = equity - initial_equity
    cagr = ((equity / initial_equity) ** (1.0 / n_years) - 1.0) * 100.0
    arr = np.asarray(daily_rets, dtype=float)
    std = float(np.std(arr))
    sharpe = (float(np.mean(arr)) / std) * math.sqrt(252.0) if std > 1e-8 else None
    gains = sum(r for r in trade_returns_pct if r > 0)
    losses = abs(sum(r for r in trade_returns_pct if r < 0))
    profit_factor = round(gains / losses, 2) if losses > 1e-8 else (None if not trade_returns_pct else 99.99)
    win_rate = (sum(1 for r in trade_returns_pct if r > 0) / len(trade_returns_pct) * 100.0) if trade_returns_pct else None
    avg_trade = float(np.mean(trade_returns_pct)) if trade_returns_pct else None

    return curve, {
        "total_return_pct": round(total_ret, 2),
        "cagr_pct": round(cagr, 2),
        "sharpe_ratio": round(sharpe, 2) if sharpe is not None else None,
        "max_drawdown_pct": round(max_dd, 2),
        "win_rate_pct": round(win_rate, 1) if win_rate is not None else None,
        "avg_trade_ret_pct": round(avg_trade, 2) if avg_trade is not None else None,
        "profit_factor": profit_factor,
        "total_trades": len(trade_returns_pct),
        "blocked_trades": blocked_count,
        "capacity_rejected": capacity_rejected,
    }
