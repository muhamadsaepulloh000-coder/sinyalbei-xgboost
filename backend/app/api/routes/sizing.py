"""Sizing API routes."""

from fastapi import APIRouter, Depends, Request

from ...core.security import AuthPrincipal, audit_action, enforce_rate_limit, require_role
from ...domain.idx_rules import compute_position_size
from ..schemas.sizing import SizingRequest

router = APIRouter()


@router.post("/api/position-size")
def position_size(
    request: Request,
    req: SizingRequest,
    principal: AuthPrincipal = Depends(require_role("researcher")),
):
    enforce_rate_limit(request, limit_per_minute=60, key_prefix="sizing")
    result = compute_position_size(
        capital_idr=req.capital_idr,
        max_risk_pct=req.max_risk_pct,
        entry_price=req.entry_price,
        stop_loss_price=req.stop_loss_price,
        size_multiplier=req.size_multiplier,
    )
    audit_action(
        "sizing.calculate",
        principal.actor,
        str(req.entry_price),
        "ok",
        role=principal.role,
        details={"lots": result.get("lots"), "size_multiplier": req.size_multiplier},
    )
    return result
