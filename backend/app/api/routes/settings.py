"""Application settings API routes (decision config, risk profiles, defaults)."""

import os

from fastapi import APIRouter, Depends, Request

from ...core.config import DEFAULT_ALPHA, DEFAULT_HORIZON, DEFAULT_Z_BLOCK
from ...core.security import AuthPrincipal, audit_action, enforce_rate_limit, require_role
from ...data.repository import get_conn, get_latest_completed_run
from ...domain.decision_engine import (
    RISK_PROFILES,
    DecisionConfig,
    load_active_decision_config,
    save_decision_config,
)
from ..schemas.settings import DecisionConfigRequest

router = APIRouter()


@router.get("/api/settings")
def get_settings(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="settings")
    cfg = load_active_decision_config()
    with get_conn() as conn:
        configs = [
            {"config_name": r["config_name"], "is_active": bool(r["is_active"]), "updated_at": r["updated_at"]}
            for r in conn.execute(
                "SELECT config_name, is_active, updated_at FROM decision_configs ORDER BY is_active DESC, config_name"
            ).fetchall()
        ]
        issuers = conn.execute("SELECT COUNT(*) FROM issuers").fetchone()[0]
        synced = conn.execute("SELECT COUNT(*) FROM issuers WHERE row_count > 0").fetchone()[0]
    latest = get_latest_completed_run()
    return {
        "active_decision_config": cfg.__dict__,
        "decision_configs": configs,
        "risk_profiles": RISK_PROFILES,
        "defaults": {
            "alpha": DEFAULT_ALPHA,
            "horizon_days": DEFAULT_HORIZON,
            "z_block": DEFAULT_Z_BLOCK,
        },
        "universe": {"total_issuers": issuers, "synced_issuers": synced},
        "latest_run": {"run_id": latest["run_id"], "horizon_days": latest["horizon_days"], "alpha": latest["alpha"]}
        if latest
        else None,
        "runtime": {
            "environment": os.getenv("ENVIRONMENT", "development"),
            "server_tokens_configured": bool(
                os.getenv("ADMIN_API_TOKEN") or os.getenv("RESEARCHER_API_TOKEN") or os.getenv("INTERNAL_API_TOKEN")
            ),
            "rate_limit_per_min": int(os.getenv("API_RATE_LIMIT_PER_MIN", "60")),
            "pipeline_worker_mode": os.getenv("PIPELINE_WORKER_MODE", "embedded_queue"),
        },
        "notes": {
            "decision_engine": "Perubahan konfigurasi keputusan hanya mengubah mesin keputusan API (v2.2), tidak mengubah metrik training/ablation.",
            "tokens": "Token tidak pernah dikirim balik oleh API. Semua endpoint data butuh token viewer/researcher/admin pada environment production.",
        },
    }


@router.put("/api/settings/decision-config")
def update_decision_config(
    request: Request,
    req: DecisionConfigRequest,
    principal: AuthPrincipal = Depends(require_role("admin")),
):
    enforce_rate_limit(request, limit_per_minute=20, key_prefix="settings_write")
    cfg = DecisionConfig(**req.model_dump())
    saved = save_decision_config(cfg)
    audit_action(
        "settings.decision_config.update",
        principal.actor,
        cfg.config_name,
        "ok",
        role=principal.role,
        details={"z_block_threshold": cfg.z_block_threshold, "iforest_block_threshold": cfg.iforest_block_threshold},
    )
    return {"saved": True, "active_decision_config": saved}
