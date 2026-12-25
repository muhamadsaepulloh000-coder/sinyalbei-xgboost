import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db import init_db
from app.jobs.status_store import create_job, get_job


def test_duplicate_job_idempotency_key_returns_existing_job():
    init_db()

    first = create_job("sync", {"scope": "all"}, "sync-all")
    second = create_job("sync", {"scope": "all"}, "sync-all")

    assert second["job_id"] == first["job_id"]
    assert get_job(first["job_id"])["status"] == "queued"
