"""Pure Bursa Efek Indonesia (IDX / BEI) market rules & tick rounding."""

from ..core.config import IDX_FEE_BUY, IDX_FEE_SELL, IDX_LOT_SIZE


def get_tick_size(price: float) -> int:
    if price < 200:
        return 1
    if price < 500:
        return 2
    if price < 2000:
        return 5
    if price < 5000:
        return 10
    return 25


def round_to_tick(price: float, mode: str = "nearest") -> float:
    import math
    safe = max(50.0, float(price))
    tick = get_tick_size(safe)
    if mode == "floor":
        return float(max(50, math.floor(safe / tick) * tick))
    if mode == "ceil":
        return float(max(50, math.ceil(safe / tick) * tick))
    return float(max(50, round(safe / tick) * tick))


def compute_position_size(
    capital_idr: float,
    max_risk_pct: float,
    entry_price: float,
    stop_loss_price: float,
    size_multiplier: float,
) -> dict:
    entry = round_to_tick(entry_price)
    stop = round_to_tick(stop_loss_price, "floor")
    if entry <= 0 or stop <= 0:
        return {"valid": False, "error": "Harga masuk dan stop loss harus positif."}
    if stop >= entry:
        return {"valid": False, "error": "Stop loss harus di bawah harga masuk untuk posisi beli."}
    if size_multiplier <= 0:
        return {
            "valid": True,
            "blocked": True,
            "lots": 0,
            "shares": 0,
            "gross_order": 0,
            "buy_fee": 0,
            "sell_fee_est": 0,
            "max_loss_net": 0,
            "capital_used_pct": 0.0,
            "entry_price": entry,
            "stop_loss_price": stop,
            "tick_size": get_tick_size(entry),
            "note": "Filter risiko berstatus NO TRADE / Diblokir sehingga lot dikunci ke 0.",
        }

    eff_risk_pct = max_risk_pct * size_multiplier
    risk_budget = capital_idr * (eff_risk_pct / 100.0)
    risk_per_share = (entry - stop) + (entry * IDX_FEE_BUY) + (stop * IDX_FEE_SELL)
    cost_per_lot = entry * IDX_LOT_SIZE * (1.0 + IDX_FEE_BUY)

    lots_risk = int(risk_budget // (risk_per_share * IDX_LOT_SIZE))
    lots_cap = int(capital_idr // cost_per_lot)
    lots = max(0, min(lots_risk, lots_cap))
    shares = lots * IDX_LOT_SIZE
    gross = shares * entry
    buy_fee = round(gross * IDX_FEE_BUY)
    total_out = gross + buy_fee
    stop_proceeds = shares * stop
    sell_fee = round(stop_proceeds * IDX_FEE_SELL)
    max_loss = max(0, round(total_out - (stop_proceeds - sell_fee)))

    return {
        "valid": True,
        "blocked": False,
        "lots": lots,
        "shares": shares,
        "gross_order": round(gross),
        "buy_fee": buy_fee,
        "sell_fee_est": sell_fee,
        "max_loss_net": max_loss,
        "capital_used_pct": round((total_out / capital_idr) * 100.0, 2) if capital_idr > 0 else 0.0,
        "effective_risk_pct": round(eff_risk_pct, 2),
        "entry_price": entry,
        "stop_loss_price": stop,
        "tick_size": get_tick_size(entry),
    }
