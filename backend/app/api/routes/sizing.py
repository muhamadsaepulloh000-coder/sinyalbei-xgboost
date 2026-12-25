"""Sizing API routes."""

from fastapi import APIRouter

from ...domain.idx_rules import compute_position_size
from ..schemas.sizing import SizingRequest

router = APIRouter()


@router.post("/api/position-size")
def position_size(req: SizingRequest):
    return compute_position_size(
        capital_idr=req.capital_idr,
        max_risk_pct=req.max_risk_pct,
        entry_price=req.entry_price,
        stop_loss_price=req.stop_loss_price,
        size_multiplier=req.size_multiplier,
    )
