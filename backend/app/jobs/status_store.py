"""SQLite-backed persistent job store, job events, and single-active-job locks."""

import json
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Optional

from ..data.repository import get_conn


def _utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


def create_job(kind: str, request: Dict, idempotency_key: str) -> Dict:
    job_id = str(uuid.uuid4())
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT * FROM jobs WHERE idempotency_key = ?",
            (idempotency_key,),
        ).fetchone()
        if existing:
            return dict(existing)

        now = _utcnow()
        conn.execute(
            """
            INSERT INTO jobs
            (job_id, kind, status, progress, total, request_json, idempotency_key, result_json, error, started_at, finished_at, updated_at)
            VALUES (?, ?, 'queued', 0, 0, ?, ?, NULL, NULL, NULL, NULL, ?)
            """,
            (job_id, kind, json.dumps(request), idempotency_key, now),
        )
        conn.execute(
            "INSERT INTO job_events (job_id, status, message, created_at) VALUES (?, 'queued', 'Job masuk antrean.', ?)",
            (job_id, now),
        )
        row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
        return dict(row)


def acquire_active_lock(kind: str, job_id: str) -> bool:
    """Atomically acquires a single-active-job lock per job kind."""
    with get_conn() as conn:
        existing = conn.execute("SELECT job_id FROM job_locks WHERE kind = ?", (kind,)).fetchone()
        if existing:
            if existing["job_id"] == job_id:
                return True
            return False
        conn.execute(
            "INSERT INTO job_locks (kind, job_id, locked_at) VALUES (?, ?, ?)",
            (kind, job_id, _utcnow()),
        )
        return True


def release_active_lock(kind: str, job_id: str) -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM job_locks WHERE kind = ? AND job_id = ?", (kind, job_id))


def get_job(job_id: str) -> Optional[Dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
        if not row:
            return None
        d = dict(row)
        d["events"] = [
            dict(ev)
            for ev in conn.execute(
                "SELECT status, message, created_at FROM job_events WHERE job_id = ? ORDER BY id DESC LIMIT 30",
                (job_id,),
            ).fetchall()
        ]
        return d


def list_jobs(limit: int = 20) -> List[Dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM jobs ORDER BY updated_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [dict(r) for r in rows]


def get_active_job(kind: Optional[str] = None) -> Optional[Dict]:
    with get_conn() as conn:
        if kind:
            row = conn.execute(
                "SELECT * FROM jobs WHERE kind = ? AND status IN ('queued', 'running') ORDER BY updated_at DESC LIMIT 1",
                (kind,),
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT * FROM jobs WHERE status IN ('queued', 'running') ORDER BY updated_at DESC LIMIT 1"
            ).fetchone()
        return dict(row) if row else None


def claim_next_queued_job() -> Optional[Dict]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM jobs WHERE status = 'queued' ORDER BY updated_at ASC LIMIT 1"
        ).fetchone()
        if not row:
            return None
        job_id = row["job_id"]
        now = _utcnow()
        conn.execute(
            "UPDATE jobs SET status='running', started_at=?, updated_at=? WHERE job_id=? AND status='queued'",
            (now, now, job_id),
        )
        updated = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
        return dict(updated)


def claim_job(job_id: str) -> bool:
    with get_conn() as conn:
        row = conn.execute("SELECT status FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
        if not row or row["status"] not in ("queued",):
            return False
        now = _utcnow()
        conn.execute(
            "UPDATE jobs SET status='running', started_at=?, updated_at=? WHERE job_id=?",
            (now, now, job_id),
        )
        return True


def record_job_event(job_id: str, message: str, *, status: str = "running") -> None:
    try:
        with get_conn() as conn:
            conn.execute(
                "INSERT INTO job_events (job_id, status, message, created_at) VALUES (?, ?, ?, ?)",
                (job_id, status, message, _utcnow()),
            )
    except Exception:
        pass


def update_job(
    job_id: str,
    *,
    status: Optional[str] = None,
    progress: Optional[int] = None,
    total: Optional[int] = None,
    result: Optional[Dict] = None,
    error: Optional[str] = None,
) -> Optional[Dict]:
    fields = []
    values = []
    if status is not None:
        fields.append("status=?")
        values.append(status)
        if status in ("completed", "partial", "failed"):
            fields.append("finished_at=?")
            values.append(_utcnow())
    if progress is not None:
        fields.append("progress=?")
        values.append(progress)
    if total is not None:
        fields.append("total=?")
        values.append(total)
    if result is not None:
        fields.append("result_json=?")
        values.append(json.dumps(result))
    if error is not None:
        fields.append("error=?")
        values.append(error)
    fields.append("updated_at=?")
    values.append(_utcnow())
    values.append(job_id)
    with get_conn() as conn:
        conn.execute(f"UPDATE jobs SET {', '.join(fields)} WHERE job_id=?", values)
    return get_job(job_id)


def recover_stale_running_jobs() -> int:
    """Marks orphaned running jobs after process restart as failed and clears stale locks."""
    with get_conn() as conn:
        cur = conn.execute(
            "UPDATE jobs SET status='failed', error='Process restarted while job was running.', finished_at=?, updated_at=? WHERE status='running'",
            (_utcnow(), _utcnow()),
        )
        conn.execute("DELETE FROM job_locks")
        return int(cur.rowcount or 0)
