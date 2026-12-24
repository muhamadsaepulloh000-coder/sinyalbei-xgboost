from dataclasses import dataclass


@dataclass
class BacktestConfig:
    lot_size: int = 100
    buy_fee: float = 0.0015
    sell_fee: float = 0.0025
    slippage_bps: float = 5.0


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
