from app.data.repository import init_db
from app.jobs.status_store import create_job, get_job, update_job
from app.jobs import worker
from app.api.schemas.pipeline import SyncRequest, TrainRequest


def test_duplicate_job_idempotency_key_returns_existing_job():
    init_db()

    first = create_job("sync", {"scope": "all"}, "sync-all")
    second = create_job("sync", {"scope": "all"}, "sync-all")

    assert second["job_id"] == first["job_id"]
    assert get_job(first["job_id"])["status"] == "queued"


def test_partial_sync_is_not_recorded_as_completed(monkeypatch):
    events = []
    updates = []
    monkeypatch.setattr(worker, "acquire_active_lock", lambda *args: True)
    monkeypatch.setattr(worker, "claim_job", lambda *args: True)
    monkeypatch.setattr(worker, "ensure_universe_seeded", lambda **kwargs: None)
    monkeypatch.setattr(worker, "get_conn", lambda: _EmptyConnection())
    monkeypatch.setattr(
        worker,
        "sync_ohlcv_universe",
        lambda **kwargs: {
            "source": "Yahoo Finance",
            "status": "partial",
            "total_requested": 2,
            "ok_count": 1,
            "failed_count": 1,
            "rejected_quality": 0,
        },
    )
    monkeypatch.setattr(worker.metrics, "record_job_duration", lambda *args: None)
    monkeypatch.setattr(worker, "record_job_event", lambda *args, **kwargs: events.append((args, kwargs)))
    monkeypatch.setattr(worker, "update_job", lambda *args, **kwargs: updates.append(kwargs))
    monkeypatch.setattr(worker, "release_active_lock", lambda *args: None)

    worker.run_sync_job("partial-job", SyncRequest(scope="all", years=1))

    assert updates[-1]["status"] == "partial"
    assert events[-1][1]["status"] == "partial"


def test_partial_job_is_terminal_and_records_finished_at():
    init_db()
    job = create_job("sync", {"scope": "all"}, "sync-partial-terminal")

    completed = update_job(job["job_id"], status="partial", result={"status": "partial"})

    assert completed["status"] == "partial"
    assert completed["finished_at"] is not None


def test_completed_training_job_reports_candidate_not_promoted(monkeypatch):
    events = []
    monkeypatch.setattr(worker, "acquire_active_lock", lambda *args: True)
    monkeypatch.setattr(worker, "claim_job", lambda *args: True)
    monkeypatch.setattr(
        worker,
        "run_walk_forward_pipeline",
        lambda **kwargs: {
            "tickers_trained": 95,
            "promotion": {
                "promote": False,
                "reason": "primary_oos_metric_not_better_than_naive_zero",
            },
        },
    )
    monkeypatch.setattr(worker.metrics, "record_job_duration", lambda *args: None)
    monkeypatch.setattr(
        worker,
        "record_job_event",
        lambda *args, **kwargs: events.append((args, kwargs)),
    )
    monkeypatch.setattr(worker, "update_job", lambda *args, **kwargs: None)
    monkeypatch.setattr(worker, "release_active_lock", lambda *args: None)

    worker.run_train_job("candidate-job", TrainRequest())

    assert "model tetap kandidat" in events[-1][0][1]


class _EmptyConnection:
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        return False
