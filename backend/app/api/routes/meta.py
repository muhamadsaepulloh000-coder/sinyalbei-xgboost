"""Meta, health, freshness, and observability API routes."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request

from ...core.logging_config import log_event
from ...core.metrics import metrics
from ...core.security import AuthPrincipal, enforce_rate_limit, require_role
from ...data.quality import get_idx_market_status, get_persisted_data_state
from ...data.repository import get_conn, get_latest_completed_run
from ...domain.universe import IHSG_SYMBOL
from ...jobs.worker import get_task_state

router = APIRouter()


@router.get("/api/health")
def health(request: Request):
    enforce_rate_limit(request, key_prefix="health")
    migration_version = 0
    latest_trade_date = None
    database_available = True
    try:
        with get_conn() as conn:
            row = conn.execute("SELECT MAX(version) AS version FROM schema_migrations").fetchone()
            migration_version = int(row["version"] or 0)
            dt_row = conn.execute("SELECT MAX(trade_date) AS dt FROM daily_ohlcv").fetchone()
            latest_trade_date = dt_row["dt"] if dt_row else None
        data_state = get_persisted_data_state(latest_trade_date)
    except Exception as exc:
        database_available = False
        data_state = {
            "source": None,
            "latest_trade_date": None,
            "stale_minutes": None,
            "freshness_status": "unknown",
            "degraded": True,
            "sync_status": "unknown",
            "last_sync_at": None,
            "sync": {"job_status": "unknown", "status": "unknown"},
            "quality": {},
        }
        log_event("health_data_unavailable", error=str(exc), level="ERROR")

    if data_state["stale_minutes"] is not None:
        metrics.set_gauge("data_stale_minutes", float(data_state["stale_minutes"]))

    return {
        "status": "ok" if database_available and not data_state["degraded"] else "degraded",
        "time": datetime.now(timezone.utc).isoformat(),
        "database": {
            "status": "available" if database_available else "unavailable",
            "migration_version": migration_version,
        },
        "market_status": get_idx_market_status(),
        "data": {
            **data_state,
            "license": "Delayed/free data; no paid Level-2 or licensed order-flow data.",
            "disclosure": "Data freshness and source limits must be shown with each decision.",
        },
        "metrics_summary": {
            "requests_total": metrics.snapshot()["requests_total"],
            "errors_total": metrics.snapshot()["errors_total"],
        },
    }


@router.get("/api/meta")
def get_meta(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="meta")
    with get_conn() as conn:
        total_issuers = conn.execute("SELECT COUNT(*) FROM issuers").fetchone()[0]
        synced_issuers = conn.execute("SELECT COUNT(*) FROM issuers WHERE row_count > 0").fetchone()[0]
        total_banks = conn.execute("SELECT COUNT(*) FROM issuers WHERE is_bank=1").fetchone()[0]
        synced_banks = conn.execute("SELECT COUNT(*) FROM issuers WHERE is_bank=1 AND row_count > 0").fetchone()[0]
        total_lq45 = conn.execute("SELECT COUNT(*) FROM issuers WHERE is_lq45=1").fetchone()[0]
        survivorship_rows = conn.execute(
            "SELECT ticker, company_name, trading_status, note FROM issuers WHERE trading_status != 'aktif'"
        ).fetchall()
        ihsg_last = conn.execute(
            "SELECT trade_date, close_price FROM daily_ohlcv WHERE ticker=? ORDER BY trade_date DESC LIMIT 2",
            (IHSG_SYMBOL,),
        ).fetchall()
        total_bars = conn.execute("SELECT COUNT(*) FROM daily_ohlcv").fetchone()[0]
        artifact_count = conn.execute("SELECT COUNT(*) FROM model_artifacts").fetchone()[0]

    ihsg_info = None
    latest_date = None
    if ihsg_last:
        cur = ihsg_last[0]
        prev = ihsg_last[1] if len(ihsg_last) > 1 else cur
        chg = ((cur["close_price"] - prev["close_price"]) / prev["close_price"] * 100.0) if prev["close_price"] else 0.0
        ihsg_info = {"date": cur["trade_date"], "close": round(cur["close_price"], 2), "change_pct": round(chg, 2)}
        latest_date = cur["trade_date"]

    data_state = get_persisted_data_state(latest_date)
    latest_run = get_latest_completed_run()
    task = get_task_state()

    return {
        "universe": {
            "total_issuers": total_issuers,
            "synced_issuers": synced_issuers,
            "total_banks": total_banks,
            "synced_banks": synced_banks,
            "total_lq45": total_lq45,
            "total_ohlcv_rows": total_bars,
            "model_artifacts": artifact_count,
            "survivorship_audit": [dict(r) for r in survivorship_rows],
        },
        "ihsg": ihsg_info,
        "market_status": get_idx_market_status(),
        "latest_run": latest_run,
        "task": task,
        "data": {
            **data_state,
            "license": "Delayed/free data; no paid Level-2 or licensed order-flow data.",
            "freshness": "Validate latest trade_date before using a signal.",
        },
        "disclaimer": (
            "Sistem bersifat riset akademis dan pendukung keputusan (decision-support), bukan penasihat investasi "
            "dan tidak mengeksekusi order otomatis. Data bersumber dari Yahoo Finance (.JK, delay ~15 menit / EOD harian)."
        ),
    }
