"""Portfolio API routes."""

from typing import Dict

from fastapi import APIRouter, Depends, HTTPException, Request

from ... import portfolio
from ...core.security import AuthPrincipal, audit_action, enforce_rate_limit, require_role
from ...portfolio import UnknownTickerError
from ..schemas.portfolio import PortfolioEntryRequest

router = APIRouter()


def _portfolio_values(req: PortfolioEntryRequest) -> Dict:
    return {
        "ticker": req.ticker,
        "shares": req.normalized_shares(),
        "entry_price": req.entry_price,
        "transaction_date": req.transaction_date.isoformat(),
    }


@router.get("/api/portfolio")
def get_portfolio(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="portfolio")
    entries = portfolio.list_entries()
    grouped: Dict[str, Dict] = {}
    for entry in entries:
        position = grouped.setdefault(
            entry["ticker"],
            {"ticker": entry["ticker"], "shares": 0, "cost_basis": 0.0, "entries_count": 0},
        )
        position["shares"] += entry["shares"]
        position["cost_basis"] += entry["shares"] * entry["entry_price"]
        position["entries_count"] += 1

    positions = []
    for position in grouped.values():
        position["average_entry_price"] = position["cost_basis"] / position["shares"]
        positions.append(position)
    positions.sort(key=lambda position: position["ticker"])
    return {"entries": entries, "positions": positions}


@router.post("/api/portfolio/entries", status_code=201)
def create_portfolio_entry(
    request: Request,
    req: PortfolioEntryRequest,
    principal: AuthPrincipal = Depends(require_role("researcher")),
):
    enforce_rate_limit(request, limit_per_minute=30, key_prefix="portfolio_write")
    try:
        entry = portfolio.create_entry(**_portfolio_values(req))
    except UnknownTickerError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    audit_action(
        "portfolio.create",
        principal.actor,
        f"entry:{entry['id']}",
        "ok",
        role=principal.role,
        details={"ticker": entry["ticker"], "shares": entry["shares"]},
    )
    return entry


@router.put("/api/portfolio/entries/{entry_id}")
def update_portfolio_entry(
    request: Request,
    entry_id: int,
    req: PortfolioEntryRequest,
    principal: AuthPrincipal = Depends(require_role("researcher")),
):
    enforce_rate_limit(request, limit_per_minute=30, key_prefix="portfolio_write")
    try:
        entry = portfolio.update_entry(entry_id, **_portfolio_values(req))
    except UnknownTickerError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if entry is None:
        raise HTTPException(status_code=404, detail="Portfolio entry not found.")
    audit_action(
        "portfolio.update",
        principal.actor,
        f"entry:{entry_id}",
        "ok",
        role=principal.role,
        details={"ticker": entry["ticker"], "shares": entry["shares"]},
    )
    return entry


@router.delete("/api/portfolio/entries/{entry_id}")
def delete_portfolio_entry(
    request: Request,
    entry_id: int,
    principal: AuthPrincipal = Depends(require_role("researcher")),
):
    enforce_rate_limit(request, limit_per_minute=30, key_prefix="portfolio_write")
    if not portfolio.delete_entry(entry_id):
        raise HTTPException(status_code=404, detail="Portfolio entry not found.")
    audit_action("portfolio.delete", principal.actor, f"entry:{entry_id}", "ok", role=principal.role)
    return {"deleted": True}
