import json
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.api.routes import meta
from app.data import repository
from app.data.quality import DataQualityReport, record_quality_check
from app.main import app


def test_health_and_meta_reflect_persisted_sync_and_quality_state(monkeypatch, tmp_path):
    monkeypatch.setattr(repository, "DB_PATH", tmp_path / "health.db")
    repository.init_db()
    checked_at = datetime.now(timezone.utc).isoformat()
    today = datetime.now(timezone.utc).date().isoformat()
    with repository.get_conn() as conn:
        conn.execute(
            """
            INSERT INTO daily_ohlcv
                (ticker, trade_date, open_price, high_price, low_price, close_price, volume)
            VALUES ('^JKSE', ?, 7000, 7050, 6980, 7025, 1000000)
            """,
            (today,),
        )
        conn.execute(
            """
            INSERT INTO jobs
                (job_id, kind, status, request_json, idempotency_key, result_json, updated_at)
            VALUES ('sync-health', 'sync', 'completed', '{}', 'sync-health',
                    ?, ?)
            """,
            (
                json.dumps(
                    {
                        "source": "Licensed Test Feed",
                        "status": "partial",
                        "requested_provider": "licensed",
                        "provider_selection": "configured",
                        "provider_fallback": False,
                        "synced_at": checked_at,
                        "ihsg_status": "failed",
                        "failed_count": 2,
                        "rejected_quality": 1,
                    }
                ),
                checked_at,
            ),
        )
    record_quality_check(
        "^JKSE",
        DataQualityReport(
            valid=False,
            reasons=["stale_data"],
            latest_date=today,
            source="Licensed Test Feed",
            fetched_at=checked_at,
        ),
    )

    with TestClient(app) as client:
        health = client.get("/api/health").json()
        meta_response = client.get("/api/meta").json()
        market_response = client.get("/api/market/overview").json()
        data_management = client.get("/api/data-management").json()

    assert health["data"]["source"] == "Licensed Test Feed"
    assert health["data"]["sync_status"] == "partial"
    assert health["data"]["degraded"] is True
    assert health["data"]["latest_trade_date"] == today
    assert health["data"]["sync"]["ihsg_status"] == "failed"
    assert health["data"]["sync"]["provider_selection"] == "configured"
    assert meta_response["data"]["source"] == "Licensed Test Feed"
    assert meta_response["data"]["sync_status"] == "partial"
    assert meta_response["data"]["degraded"] is True
    assert market_response["provenance"]["source"] == "Licensed Test Feed"
    assert market_response["freshness"]["sync_status"] == "partial"
    assert market_response["freshness"]["degraded"] is True
    assert data_management["provenance"]["source"] == "Licensed Test Feed"


def test_health_flags_completed_sync_that_used_provider_fallback(monkeypatch, tmp_path):
    monkeypatch.setattr(repository, "DB_PATH", tmp_path / "fallback.db")
    repository.init_db()
    checked_at = datetime.now(timezone.utc).isoformat()
    today = datetime.now(timezone.utc).date().isoformat()
    with repository.get_conn() as conn:
        conn.execute(
            """
            INSERT INTO daily_ohlcv
                (ticker, trade_date, open_price, high_price, low_price, close_price, volume)
            VALUES ('^JKSE', ?, 7000, 7050, 6980, 7025, 1000000)
            """,
            (today,),
        )
        conn.execute(
            """
            INSERT INTO jobs
                (job_id, kind, status, request_json, idempotency_key, result_json, updated_at)
            VALUES ('sync-fallback', 'sync', 'completed', '{}', 'sync-fallback', ?, ?)
            """,
            (
                json.dumps(
                    {
                        "source": "Yahoo Finance",
                        "status": "completed",
                        "requested_provider": "licensed",
                        "provider_selection": "fallback",
                        "provider_fallback": True,
                        "synced_at": checked_at,
                        "ihsg_status": "synced",
                        "failed_count": 0,
                        "rejected_quality": 0,
                    }
                ),
                checked_at,
            ),
        )
    record_quality_check(
        "^JKSE",
        DataQualityReport(
            valid=True,
            reasons=[],
            latest_date=today,
            source="Yahoo Finance",
            fetched_at=checked_at,
        ),
    )

    with TestClient(app) as client:
        body = client.get("/api/health").json()

    assert body["data"]["sync_status"] == "completed"
    assert body["data"]["sync"]["provider_fallback"] is True
    assert body["status"] == "degraded"
    assert body["data"]["source"] == "Yahoo Finance"


def test_health_reports_database_failure_as_degraded_not_healthy(monkeypatch):
    monkeypatch.setattr(
        meta,
        "get_conn",
        lambda: (_ for _ in ()).throw(OSError("database unavailable")),
    )
    logged = []
    monkeypatch.setattr(meta, "log_event", lambda event, **fields: logged.append((event, fields)))

    with TestClient(app) as client:
        body = client.get("/api/health").json()

    assert body["status"] == "degraded"
    assert body["database"]["status"] == "unavailable"
    assert body["data"]["source"] is None
    assert logged and logged[0][0] == "health_data_unavailable"
