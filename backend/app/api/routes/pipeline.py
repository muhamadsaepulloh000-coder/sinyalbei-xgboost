"""Pipeline API routes using SQLite-backed job queue, single-active locks, and RBAC."""

from fastapi import APIRouter, Depends, HTTPException, Request

from ...jobs.status_store import create_job, get_active_job, get_job
from ...jobs.worker import get_task_state, kick_embedded_worker
from ..deps import audit_action, enforce_trigger_rate_limit, require_internal_token
from ..schemas.pipeline import SyncRequest, TrainRequest

router = APIRouter()


@router.get("/api/pipeline/status")
def pipeline_status():
    return get_task_state()


@router.get("/api/jobs/{job_id}")
def pipeline_job(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    return job


@router.post("/api/pipeline/sync")
def trigger_sync(
    req: SyncRequest,
    request: Request,
    _token: str = Depends(require_internal_token),
):
    enforce_trigger_rate_limit(request)
    idempotency_key = f"sync:{req.scope}:{req.years}:{req.try_public_idx}"
    job = create_job("sync", req.model_dump(), idempotency_key)
    if job["status"] not in ("queued",):
        audit_action("pipeline.sync", "internal-api", req.scope, f"idempotent:{job['status']}", role="admin")
        return {"started": False, "job_id": job["job_id"], "status": job["status"]}

    active = get_active_job("sync")
    if active and active["job_id"] != job["job_id"]:
        audit_action("pipeline.sync", "internal-api", req.scope, "conflict_active_job", role="admin")
        raise HTTPException(status_code=409, detail="Job sync lain sedang aktif dalam antrean.")

    audit_action("pipeline.sync", "internal-api", req.scope, "queued", role="admin", details={"job_id": job["job_id"]})
    kick_embedded_worker()
    return {"started": True, "kind": "sync", "job_id": job["job_id"]}


@router.post("/api/pipeline/train")
def trigger_train(
    req: TrainRequest,
    request: Request,
    _token: str = Depends(require_internal_token),
):
    enforce_trigger_rate_limit(request)
    idempotency_key = (
        f"train:{req.horizon}:{req.alpha}:{req.cp_method}:{req.z_block}:"
        f"{req.if_block}:{req.train_window}:{req.cp_window}:{req.max_tickers}"
    )
    job = create_job("train", req.model_dump(), idempotency_key)
    if job["status"] not in ("queued",):
        audit_action("pipeline.train", "internal-api", str(req.horizon), f"idempotent:{job['status']}", role="admin")
        return {"started": False, "job_id": job["job_id"], "status": job["status"]}

    active = get_active_job("train")
    if active and active["job_id"] != job["job_id"]:
        audit_action("pipeline.train", "internal-api", str(req.horizon), "conflict_active_job", role="admin")
        raise HTTPException(status_code=409, detail="Job train lain sedang aktif dalam antrean.")

    audit_action("pipeline.train", "internal-api", str(req.horizon), "queued", role="admin", details={"job_id": job["job_id"]})
    kick_embedded_worker()
    return {"started": True, "kind": "train", "job_id": job["job_id"]}
