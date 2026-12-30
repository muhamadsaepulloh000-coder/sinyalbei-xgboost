"""System monitoring and data management API routes."""

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request

from ...core.metrics import metrics
from ...core.security import AuthPrincipal, audit_action, enforce_rate_limit, enforce_trigger_rate_limit, require_role
from ...data import repository
from ...data.quality import (
    audit_all_ohlcv_quality,
    compute_stale_minutes,
    get_idx_market_status,
    get_persisted_data_state,
    get_quality_summary,
)
from ...data.repository import get_conn, get_latest_completed_run
from ...jobs.worker import get_task_state

router = APIRouter()

COUNTED_TABLES = (
    "issuers",
    "daily_ohlcv",
    "model_runs",
    "model_artifacts",
    "signals",
    "signal_history",
    "ablation_metrics",
    "backtest_series",
    "backtest_trades",
    "calibration_points",
    "nonconformity_residuals",
    "adwin_events",
    "bootstrap_comparisons",
    "market_events",
    "news_items",
    "fundamental_snapshots",
    "news_sentiment_scores",
    "data_quality_checks",
    "audit_logs",
    "jobs",
    "job_events",
    "decision_configs",
    "portfolio_entries",
)


def _safe_json(raw):
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return raw


@router.get("/api/monitoring")
def get_monitoring(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="monitoring")
    db_path = repository.DB_PATH
    db_size = db_path.stat().st_size if db_path.exists() else 0
    with get_conn() as conn:
        integrity_row = conn.execute("PRAGMA integrity_check").fetchone()
        integrity = str(integrity_row[0]) if integrity_row else "unknown"
        fk_violations = len(conn.execute("PRAGMA foreign_key_check").fetchall())
        migration_version = int(
            (conn.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0] or 0)
        )
        table_counts = {}
        for table in COUNTED_TABLES:
            try:
                table_counts[table] = int(conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
            except Exception:
                table_counts[table] = None
        latest_dt_row = conn.execute("SELECT MAX(trade_date) AS dt FROM daily_ohlcv").fetchone()
        latest_trade_date = latest_dt_row["dt"] if latest_dt_row else None
        audit_rows = conn.execute(
            "SELECT correlation_id, action, actor, role, resource, outcome, details_json, created_at "
            "FROM audit_logs ORDER BY id DESC LIMIT 25"
        ).fetchall()
        job_rows = conn.execute("SELECT * FROM jobs ORDER BY updated_at DESC LIMIT 10").fetchall()
        job_status_rows = conn.execute("SELECT status, COUNT(*) AS n FROM jobs GROUP BY status").fetchall()
        active_jobs = conn.execute(
            "SELECT job_id, kind, status, progress, total, updated_at FROM jobs WHERE status IN ('queued','running') ORDER BY updated_at DESC"
        ).fetchall()
        latest_run = get_latest_completed_run()
        drift_summary = {}
        recent_drifts = []
        coverage = {}
        if latest_run:
            rid = latest_run["run_id"]
            d = conn.execute(
                "SELECT COUNT(*) AS n, COUNT(DISTINCT ticker) AS tickers, MIN(event_date) AS first_date, MAX(event_date) AS last_date "
                "FROM adwin_events WHERE run_id=?",
                (rid,),
            ).fetchone()
            drift_summary = {
                "run_id": rid,
                "events": int(d["n"] or 0),
                "tickers": int(d["tickers"] or 0),
                "first_date": d["first_date"],
                "last_date": d["last_date"],
            }
            recent_drifts = [
                dict(r)
                for r in conn.execute(
                    "SELECT ticker, event_date, old_mean, new_mean, window_len FROM adwin_events WHERE run_id=? ORDER BY event_date DESC LIMIT 10",
                    (rid,),
                ).fetchall()
            ]
            cov_row = conn.execute(
                "SELECT COUNT(*) AS n, SUM(CASE WHEN is_covered=1 THEN 1 ELSE 0 END) AS hits "
                "FROM signal_history WHERE run_id=? AND is_covered IS NOT NULL",
                (rid,),
            ).fetchone()
            target_pct = (1.0 - float(latest_run["alpha"])) * 100.0
            rolling_cov = (
                float(cov_row["hits"] or 0) / float(cov_row["n"]) * 100.0
                if (cov_row and cov_row["n"])
                else None
            )
            cov_gap = round(rolling_cov - target_pct, 2) if rolling_cov is not None else None
            alarm = "stabil"
            if cov_gap is not None and cov_gap < -5.0:
                alarm = "degradasi"
            elif cov_gap is not None and cov_gap < -2.5:
                alarm = "waspada"
            coverage = {
                "target_pct": round(target_pct, 1),
                "rolling_coverage_pct": round(rolling_cov, 2) if rolling_cov is not None else None,
                "calibration_gap_pp": cov_gap,
                "sample_count": int(cov_row["n"] or 0) if cov_row else 0,
                "alarm_status": alarm,
            }

    stale_minutes, freshness_status = compute_stale_minutes(latest_trade_date)
    audit_logs = []
    for r in audit_rows:
        item = dict(r)
        item["details"] = _safe_json(item.pop("details_json", None))
        audit_logs.append(item)

    jobs = []
    for r in job_rows:
        item = dict(r)
        item["request"] = _safe_json(item.pop("request_json", None))
        item["result"] = _safe_json(item.pop("result_json", None))
        jobs.append(item)

    return {
        "time": datetime.now(timezone.utc).isoformat(),
        "database": {
            "path_name": db_path.name,
            "size_bytes": db_size,
            "integrity": integrity,
            "foreign_key_violations": fk_violations,
            "migration_version": migration_version,
            "table_counts": table_counts,
        },
        "freshness": {
            "latest_trade_date": latest_trade_date,
            "stale_minutes": stale_minutes,
            "freshness_status": freshness_status,
            "market_status": get_idx_market_status(),
            "quality": get_quality_summary(),
        },
        "pipeline": {
            "task_state": get_task_state(),
            "active_jobs": [dict(r) for r in active_jobs],
            "job_counts": {r["status"]: int(r["n"]) for r in job_status_rows},
            "recent_jobs": jobs,
        },
        "observability": {
            "metrics": metrics.snapshot(),
            "audit_logs": audit_logs,
        },
        "latest_run": latest_run,
        "drift": {"summary": drift_summary, "recent_events": recent_drifts},
        "coverage": coverage,
    }


@router.get("/api/data-management")
def get_data_management(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="data_management")
    with get_conn() as conn:
        issuer_rows = conn.execute(
            """
            SELECT i.ticker, i.company_name, i.sector, i.trading_status, i.is_bank, i.is_lq45,
                   i.board, i.note,
                   i.row_count, i.last_date, i.last_synced_at, i.last_close,
                   q.valid, q.reasons_json, q.missing_bars, q.outliers, q.duplicate_dates,
                   q.latest_date AS quality_latest_date, q.stale_minutes, q.checked_at, q.source
            FROM issuers i
            LEFT JOIN data_quality_checks q ON q.id = (
                SELECT id FROM data_quality_checks WHERE ticker = i.ticker ORDER BY id DESC LIMIT 1
            )
            ORDER BY i.ticker
            """
        ).fetchall()
        counts = {}
        for table in (
            "issuers",
            "daily_ohlcv",
            "market_events",
            "news_items",
            "fundamental_snapshots",
            "news_sentiment_scores",
            "data_quality_checks",
        ):
            counts[table] = int(conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
        range_row = conn.execute(
            "SELECT MIN(trade_date) AS min_dt, MAX(trade_date) AS max_dt, COUNT(DISTINCT ticker) AS tickers FROM daily_ohlcv"
        ).fetchone()
        global_latest = range_row["max_dt"]
        stale_rows = conn.execute(
            "SELECT ticker, trading_status, last_date, row_count FROM issuers WHERE row_count > 0 AND last_date < ? ORDER BY last_date ASC",
            (global_latest,),
        ).fetchall() if global_latest else []
        survivorship_rows = conn.execute(
            "SELECT ticker, company_name, trading_status, note FROM issuers WHERE trading_status != 'aktif' ORDER BY ticker"
        ).fetchall()
        recent_job_rows = conn.execute(
            "SELECT * FROM jobs ORDER BY updated_at DESC LIMIT 10"
        ).fetchall()

    tickers = []
    invalid_quality = []
    for r in issuer_rows:
        item = dict(r)
        reasons = _safe_json(item.pop("reasons_json", None)) or []
        item["quality_reasons"] = reasons
        item["quality_valid"] = bool(item["valid"]) if item["valid"] is not None else None
        item["quality_checked_at"] = item.pop("checked_at", None)
        item["source"] = item.pop("source", None)
        tickers.append(item)
        if item["quality_valid"] is False:
            invalid_quality.append(
                {"ticker": item["ticker"], "reasons": reasons, "missing_bars": item["missing_bars"]}
            )

    jobs = []
    for r in recent_job_rows:
        item = dict(r)
        item["request"] = _safe_json(item.pop("request_json", None))
        item["result"] = _safe_json(item.pop("result_json", None))
        jobs.append(item)

    data_state = get_persisted_data_state(global_latest)
    return {
        "overview": {
            "total_issuers": counts["issuers"],
            "synced_issuers": sum(1 for t in tickers if (t["row_count"] or 0) > 0),
            "unsynced_issuers": [t["ticker"] for t in tickers if (t["row_count"] or 0) == 0],
            "total_ohlcv_bars": counts["daily_ohlcv"],
            "tickers_with_ohlcv": int(range_row["tickers"] or 0),
            "date_range": [range_row["min_dt"], range_row["max_dt"]],
            "freshness_status": data_state["freshness_status"],
            "stale_minutes": data_state["stale_minutes"],
            "degraded": data_state["degraded"],
            "sync_status": data_state["sync_status"],
        },
        "table_counts": counts,
        "quality": get_quality_summary(),
        "invalid_quality": invalid_quality,
        "tickers": tickers,
        "stale_tickers": [dict(r) for r in stale_rows],
        "survivorship_audit": [dict(r) for r in survivorship_rows],
        "jobs": jobs,
        "enrichment": {
            "market_events": counts["market_events"],
            "news_items": counts["news_items"],
            "fundamental_snapshots": counts["fundamental_snapshots"],
            "news_sentiment_scores": counts["news_sentiment_scores"],
            "live_feed_configured": False,
            "note": (
                "Feed berita/fundamental/aksi korporasi live belum dikonfigurasi karena tidak ada kredensial sumber berlisensi. "
                "Tabel dibiarkan kosong secara jujur; tidak ada data atau sentimen yang difabrikasi."
            ),
        },
        "provenance": {
            "source": data_state["source"],
            "license_note": "Delayed/free data; no paid Level-2 or licensed order-flow data. Public display/redistribution rights not verified.",
            "quality_method": "Validasi deterministik OHLCV tersimpan: harga positif, konsistensi OHLC, lilin duplikat, lonjakan >35.5%, kesegaran data.",
        },
    }


@router.post("/api/data-management/quality-audit")
def run_quality_audit(
    request: Request,
    principal: AuthPrincipal = Depends(require_role("admin")),
):
    enforce_trigger_rate_limit(request)
    result = audit_all_ohlcv_quality()
    audit_action(
        "data.quality.audit",
        principal.actor,
        "data_quality_checks",
        "completed",
        role=principal.role,
        details={"checked": result["checked"], "valid": result["valid"], "invalid": result["invalid"]},
    )
    return {"started": True, "kind": "quality_audit", "result": result}
