"""DB-backed queue worker for SinyalBEI market-data sync and model training.

Can run in two modes:
1. Standalone worker process: `backend/.venv/Scripts/python.exe -m app.jobs.worker`
   (set PIPELINE_WORKER_MODE=external on the API process).
2. Embedded single-consumer queue dispatcher (default for local single-command dev).
   All job states, locks, and events live in SQLite — surviving API restarts.
"""

import json
import os
import threading
import time
from typing import Dict

from ..api.schemas.pipeline import SyncRequest, TrainRequest
from ..core.logging_config import log_event
from ..core.metrics import metrics
from ..data.repository import get_conn, init_db
from ..data_fetcher import ensure_universe_seeded, sync_ohlcv_universe
from ..ml.trainer import run_walk_forward_pipeline
from .status_store import (
    acquire_active_lock,
    claim_job,
    claim_next_queued_job,
    get_active_job,
    list_jobs,
    record_job_event,
    release_active_lock,
    update_job,
)

_embedded_lock = threading.Lock()
_embedded_running = False


def get_task_state() -> Dict:
    """Returns authoritative pipeline state derived from SQLite `jobs` (survives restarts)."""
    active = get_active_job()
    if active:
        req_msg = "Memproses pekerjaan..."
        events = []
        with get_conn() as conn:
            ev = conn.execute(
                "SELECT message FROM job_events WHERE job_id=? ORDER BY id DESC LIMIT 1",
                (active["job_id"],),
            ).fetchone()
            if ev:
                req_msg = ev["message"]
        return {
            "running": True,
            "job_id": active["job_id"],
            "kind": active["kind"],
            "status": active["status"],
            "message": req_msg,
            "progress": active["progress"],
            "total": active["total"],
            "last_result": None,
            "last_error": None,
            "updated_at": active["updated_at"],
            "events": events,
        }

    recent = list_jobs(limit=1)
    if recent:
        last = recent[0]
        return {
            "running": False,
            "job_id": last["job_id"],
            "kind": last["kind"],
            "status": last["status"],
            "message": last["error"] if last["status"] == "failed" else f"Job terakhir {last['kind']} berstatus {last['status']}.",
            "progress": last["progress"],
            "total": last["total"],
            "last_result": json.loads(last["result_json"]) if last.get("result_json") else None,
            "last_error": last["error"],
            "updated_at": last["updated_at"],
        }

    return {
        "running": False,
        "job_id": None,
        "kind": None,
        "status": "idle",
        "message": "Siap.",
        "progress": 0,
        "total": 0,
        "last_result": None,
        "last_error": None,
        "updated_at": None,
    }


def run_sync_job(job_id: str, req: SyncRequest) -> None:
    t0 = time.monotonic()
    if not acquire_active_lock("sync", job_id):
        update_job(job_id, status="failed", error="Lock job sync sedang aktif.")
        return
    try:
        claim_job(job_id)
        record_job_event(job_id, "Menyiapkan katalog emiten BEI...", status="running")
        update_job(job_id, status="running", progress=0, total=1)
        ensure_universe_seeded(try_public_idx=req.try_public_idx)
        with get_conn() as conn:
            if req.scope == "banks":
                tickers = [r["ticker"] for r in conn.execute("SELECT ticker FROM issuers WHERE is_bank=1").fetchall()]
            elif req.scope == "lq45":
                tickers = [r["ticker"] for r in conn.execute("SELECT ticker FROM issuers WHERE is_lq45=1").fetchall()]
            else:
                tickers = None
        result = sync_ohlcv_universe(
            tickers=tickers,
            years=req.years,
            progress_cb=lambda msg, p, tot: (
                update_job(job_id, status="running", progress=p, total=tot),
                record_job_event(job_id, msg, status="running"),
            ),
        )
        metrics.record_job_duration("sync", time.monotonic() - t0)
        outcome_status = result.get("status", "completed")
        if outcome_status not in ("completed", "partial", "failed"):
            raise ValueError(f"Status hasil sinkronisasi tidak dikenal: {outcome_status!r}")
        message = (
            f"Sinkronisasi {outcome_status}: {result['ok_count']}/{result['total_requested']} emiten."
        )
        record_job_event(job_id, message, status=outcome_status)
        update_job(
            job_id,
            status=outcome_status,
            progress=result["total_requested"],
            total=result["total_requested"],
            result=result,
            error=(
                result.get("ihsg_error") or "Tidak ada emiten atau indeks yang berhasil disinkronkan."
                if outcome_status == "failed"
                else None
            ),
        )
    except Exception as exc:
        log_event("sync_job_failed", job_id=job_id, error=str(exc), level="ERROR")
        record_job_event(job_id, f"Gagal: {exc}", status="failed")
        update_job(job_id, status="failed", error=str(exc))
    finally:
        release_active_lock("sync", job_id)


def run_train_job(job_id: str, req: TrainRequest) -> None:
    t0 = time.monotonic()
    if not acquire_active_lock("train", job_id):
        update_job(job_id, status="failed", error="Lock job train sedang aktif.")
        return
    try:
        claim_job(job_id)
        record_job_event(job_id, "Memulai pelatihan walk-forward XGBoost...", status="running")
        update_job(job_id, status="running", progress=0, total=1)
        result = run_walk_forward_pipeline(
            horizon=req.horizon,
            alpha=req.alpha,
            cp_method=req.cp_method,
            z_block=req.z_block,
            if_block=req.if_block,
            train_window=req.train_window,
            cp_window=req.cp_window,
            max_tickers=req.max_tickers,
            progress_cb=lambda msg, p, tot: (
                update_job(job_id, status="running", progress=p, total=tot),
                record_job_event(job_id, msg, status="running"),
            ),
        )
        metrics.record_job_duration("train", time.monotonic() - t0)
        promotion = result.get("promotion", {})
        promotion_note = (
            "model dipromosikan"
            if promotion.get("promote")
            else f"model tetap kandidat ({promotion.get('reason', 'bukti belum cukup')})"
        )
        record_job_event(
            job_id,
            f"Training selesai: {result['tickers_trained']} emiten; {promotion_note}.",
            status="completed",
        )
        update_job(job_id, status="completed", progress=result["tickers_trained"], total=result["tickers_trained"], result=result)
    except Exception as exc:
        log_event("train_job_failed", job_id=job_id, error=str(exc), level="ERROR")
        record_job_event(job_id, f"Gagal: {exc}", status="failed")
        update_job(job_id, status="failed", error=str(exc))
    finally:
        release_active_lock("train", job_id)


def execute_job_record(job: Dict) -> None:
    payload = json.loads(job["request_json"])
    if job["kind"] == "sync":
        run_sync_job(job["job_id"], SyncRequest(**payload))
    elif job["kind"] == "train":
        run_train_job(job["job_id"], TrainRequest(**payload))


def kick_embedded_worker() -> None:
    """Starts a single background queue-consumer thread if running in embedded mode."""
    if os.getenv("PIPELINE_WORKER_MODE", "embedded_queue").strip().lower() == "external":
        return

    global _embedded_running
    with _embedded_lock:
        if _embedded_running:
            return
        _embedded_running = True

    def _drain():
        global _embedded_running
        try:
            while True:
                job = claim_next_queued_job()
                if not job:
                    break
                execute_job_record(job)
        finally:
            with _embedded_lock:
                _embedded_running = False

    threading.Thread(target=_drain, daemon=True).start()


def run_worker_forever(poll_seconds: float = 2.0) -> None:
    """Standalone CLI queue worker loop."""
    init_db()
    log_event("worker_started", mode="standalone", poll_seconds=poll_seconds)
    while True:
        job = claim_next_queued_job()
        if job:
            log_event("worker_claimed_job", job_id=job["job_id"], kind=job["kind"])
            execute_job_record(job)
        else:
            time.sleep(poll_seconds)


if __name__ == "__main__":
    run_worker_forever()
