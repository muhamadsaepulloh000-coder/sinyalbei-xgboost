"""Pipeline API routes using SQLite-backed job queue, single-active locks, and RBAC."""

from fastapi import APIRouter, Depends, HTTPException, Request

from ...core.security import AuthPrincipal, require_role
from ...data.market_enrichment import populate_survivorship_events
from ...jobs.status_store import create_job, get_active_job, get_job
from ...jobs.worker import get_task_state, kick_embedded_worker
from ..deps import audit_action, enforce_trigger_rate_limit
from ..schemas.pipeline import SyncRequest, TrainRequest

router = APIRouter()


@router.get("/api/pipeline/status")
def pipeline_status(_principal: AuthPrincipal = Depends(require_role("viewer"))):
    return get_task_state()


@router.get("/api/jobs/{job_id}")
def pipeline_job(job_id: str, _principal: AuthPrincipal = Depends(require_role("viewer"))):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    return job


@router.post("/api/pipeline/sync")
def trigger_sync(
    req: SyncRequest,
    request: Request,
    principal: AuthPrincipal = Depends(require_role("admin")),
):
    enforce_trigger_rate_limit(request)
    idempotency_key = f"sync:{req.scope}:{req.years}:{req.try_public_idx}"
    job = create_job("sync", req.model_dump(), idempotency_key)
    if job["status"] not in ("queued",):
        audit_action(
            "pipeline.sync", principal.actor, req.scope, f"idempotent:{job['status']}", role=principal.role
        )
        return {"started": False, "job_id": job["job_id"], "status": job["status"]}

    active = get_active_job("sync")
    if active and active["job_id"] != job["job_id"]:
        audit_action(
            "pipeline.sync", principal.actor, req.scope, "conflict_active_job", role=principal.role
        )
        raise HTTPException(status_code=409, detail="Job sync lain sedang aktif dalam antrean.")

    audit_action(
        "pipeline.sync",
        principal.actor,
        req.scope,
        "queued",
        role=principal.role,
        details={"job_id": job["job_id"]},
    )
    kick_embedded_worker()
    return {"started": True, "kind": "sync", "job_id": job["job_id"]}


@router.post("/api/pipeline/train")
def trigger_train(
    req: TrainRequest,
    request: Request,
    principal: AuthPrincipal = Depends(require_role("admin")),
):
    enforce_trigger_rate_limit(request)
    idempotency_key = (
        f"train:{req.horizon}:{req.alpha}:{req.cp_method}:{req.z_block}:"
        f"{req.if_block}:{req.train_window}:{req.cp_window}:{req.max_tickers}"
    )
    job = create_job("train", req.model_dump(), idempotency_key)
    if job["status"] not in ("queued",):
        audit_action(
            "pipeline.train", principal.actor, str(req.horizon), f"idempotent:{job['status']}", role=principal.role
        )
        return {"started": False, "job_id": job["job_id"], "status": job["status"]}

    active = get_active_job("train")
    if active and active["job_id"] != job["job_id"]:
        audit_action(
            "pipeline.train", principal.actor, str(req.horizon), "conflict_active_job", role=principal.role
        )
        raise HTTPException(status_code=409, detail="Job train lain sedang aktif dalam antrean.")

    audit_action(
        "pipeline.train",
        principal.actor,
        str(req.horizon),
        "queued",
        role=principal.role,
        details={"job_id": job["job_id"]},
    )
    kick_embedded_worker()
    return {"started": True, "kind": "train", "job_id": job["job_id"]}


@router.post("/api/pipeline/enrich")
def trigger_enrich(
    request: Request,
    principal: AuthPrincipal = Depends(require_role("admin")),
):
    """Populate market events from curated universe (survivorship bias disclosure)."""
    enforce_trigger_rate_limit(request)
    result = populate_survivorship_events()
    audit_action(
        "pipeline.enrich",
        principal.actor,
        "survivorship_events",
        "completed",
        role=principal.role,
        details={
            "inserted": result["inserted"],
            "skipped": result["skipped"],
            "skipped_no_date": result.get("skipped_no_date", 0),
        },
    )
    return {"started": True, "kind": "enrich", "result": result}
