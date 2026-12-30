"""Anomalies API routes."""

from typing import Optional

from fastapi import APIRouter, Depends, Query, Request

from ...core.security import AuthPrincipal, enforce_rate_limit, require_role
from ...data.repository import get_conn, get_latest_completed_run

router = APIRouter()


@router.get("/api/anomalies")
def get_anomalies(
    request: Request,
    z_block: Optional[float] = Query(default=None, ge=1.0, le=6.0),
    if_block: Optional[float] = Query(default=None, ge=0.2, le=0.99),
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="anomalies")
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "events": [], "thresholds": {}}
    z_thr = z_block if z_block is not None else float(latest["z_threshold"])
    if_thr = if_block if if_block is not None else float(latest["if_threshold"])
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT s.ticker, i.company_name, i.is_bank, i.sector, s.as_of_date, s.vol_ratio_ma20,
                   s.vol_zscore_20, s.iforest_score, s.change_pct, s.anomaly_type, s.rationale, s.pred_return_pct
            FROM signals s
            JOIN issuers i ON s.ticker = i.ticker
            WHERE s.run_id=?
            ORDER BY ABS(s.vol_zscore_20) DESC
            """,
            (latest["run_id"],),
        ).fetchall()
    return {
        "run_id": latest["run_id"],
        "thresholds": {"z_block": z_thr, "if_block": if_thr, "z_warn": max(1.2, round(z_thr - 0.5, 2))},
        "events": [dict(r) for r in rows],
    }
