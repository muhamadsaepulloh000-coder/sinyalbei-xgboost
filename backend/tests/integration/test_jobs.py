from app.data.repository import init_db
from app.jobs.status_store import create_job, get_job


def test_duplicate_job_idempotency_key_returns_existing_job():
    init_db()

    first = create_job("sync", {"scope": "all"}, "sync-all")
    second = create_job("sync", {"scope": "all"}, "sync-all")

    assert second["job_id"] == first["job_id"]
    assert get_job(first["job_id"])["status"] == "queued"
