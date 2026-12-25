"""Sizing API schemas."""

from pydantic import BaseModel


class SizingRequest(BaseModel):
    capital_idr: float = 100_000_000
    max_risk_pct: float = 1.5
    entry_price: float
    stop_loss_price: float
    size_multiplier: float = 1.0
