import json
import uuid
from datetime import datetime, timezone
from typing import Dict, Optional

from ..db import get_conn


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

        conn.execute(
            """
            INSERT INTO jobs
            (job_id, kind, status, progress, total, request_json, idempotency_key, result_json, error, started_at, finished_at, updated_at)
            VALUES (?, ?, 'queued', 0, 0, ?, ?, NULL, NULL, NULL, NULL, ?)
            """,
            (job_id, kind, json.dumps(request), idempotency_key, _utcnow()),
        )
        row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
        return dict(row)


def get_job(job_id: str) -> Optional[Dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
        return dict(row) if row else None


def claim_job(job_id: str) -> bool:
    with get_conn() as conn:
        row = conn.execute("SELECT status FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
        if not row or row["status"] not in ("queued",):
            return False
        conn.execute(
            "UPDATE jobs SET status='running', started_at=?, updated_at=? WHERE job_id=?",
            (_utcnow(), _utcnow(), job_id),
        )
        return True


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
        if status in ("completed", "failed"):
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
    if not fields:
        return get_job(job_id)
    with get_conn() as conn:
        conn.execute(f"UPDATE jobs SET {', '.join(fields)} WHERE job_id=?", values)
    return get_job(job_id)
