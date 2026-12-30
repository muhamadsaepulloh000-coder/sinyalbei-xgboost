"""Authentication, Role-Based Authorization (RBAC), rate limiting, and persistent audit logging."""

import json
import os
import secrets
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Deque, Dict, Optional

from fastapi import Header, HTTPException, Request

from .logging_config import correlation_id_var, log_event

_rate_lock = threading.Lock()
_rate_windows: Dict[str, Deque[float]] = {}

ROLE_RANK = {"viewer": 1, "researcher": 2, "admin": 3}


@dataclass
class AuthPrincipal:
    actor: str
    role: str
    token_used: bool


def _resolve_principal(request: Request, token: Optional[str]) -> AuthPrincipal:
    env_mode = os.getenv("ENVIRONMENT", "development").strip().lower()
    admin_tok = os.getenv("ADMIN_API_TOKEN", "").strip()
    researcher_tok = os.getenv("RESEARCHER_API_TOKEN", "").strip()
    internal_tok = os.getenv("INTERNAL_API_TOKEN", "").strip()

    any_configured = bool(admin_tok or researcher_tok or internal_tok)
    if not any_configured:
        host = request.client.host if request.client else ""
        if env_mode != "production" and host in ("127.0.0.1", "::1", "localhost", "testclient"):
            return AuthPrincipal(actor=f"loopback:{host}", role="admin", token_used=False)
        audit_action("auth.denied", host or "unknown", "api", "missing_server_token", role="anonymous")
        raise HTTPException(status_code=503, detail="INTERNAL_API_TOKEN belum dikonfigurasi.")

    if not token:
        audit_action("auth.denied", request.client.host if request.client else "unknown", str(request.url.path), "missing_token", role="anonymous")
        raise HTTPException(status_code=401, detail="Token autentikasi diperlukan.")

    if admin_tok and secrets.compare_digest(token, admin_tok):
        return AuthPrincipal(actor="token:admin", role="admin", token_used=True)
    if internal_tok and secrets.compare_digest(token, internal_tok):
        # Backwards compatible internal token grants admin access for existing pipeline scripts/tests
        return AuthPrincipal(actor="token:internal", role="admin", token_used=True)
    if researcher_tok and secrets.compare_digest(token, researcher_tok):
        return AuthPrincipal(actor="token:researcher", role="researcher", token_used=True)

    audit_action("auth.denied", request.client.host if request.client else "unknown", str(request.url.path), "invalid_token", role="anonymous")
    raise HTTPException(status_code=401, detail="Token internal tidak valid.")


def _extract_token(
    x_internal_token: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
) -> Optional[str]:
    if x_internal_token:
        return x_internal_token.strip()
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


def require_internal_token(
    request: Request,
    x_internal_token: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
) -> str:
    token = _extract_token(x_internal_token, authorization)
    _resolve_principal(request, token)
    return token or ""


def require_role(min_role: str):
    def _dep(
        request: Request,
        x_internal_token: str | None = Header(default=None),
        authorization: str | None = Header(default=None),
    ) -> AuthPrincipal:
        token = _extract_token(x_internal_token, authorization)
        principal = _resolve_principal(request, token)
        if ROLE_RANK.get(principal.role, 0) < ROLE_RANK.get(min_role, 99):
            audit_action(
                "auth.forbidden",
                principal.actor,
                str(request.url.path),
                f"requires_{min_role}",
                role=principal.role,
            )
            raise HTTPException(
                status_code=403,
                detail=f"Akses ditolak. Memerlukan peran minimal '{min_role}'.",
            )
        return principal

    return _dep


def enforce_rate_limit(
    request: Request,
    limit_per_minute: int | None = None,
    key_prefix: str = "api",
) -> None:
    """General-purpose sliding-window rate limiter per IP + key prefix."""
    if limit_per_minute is None:
        limit_per_minute = int(os.getenv("API_RATE_LIMIT_PER_MIN", "60"))
    key = f"{key_prefix}:{request.client.host if request.client else 'unknown'}"
    now = time.monotonic()
    with _rate_lock:
        window = _rate_windows.setdefault(key, deque())
        cutoff = now - 60.0
        while window and window[0] < cutoff:
            window.popleft()
        if len(window) >= limit_per_minute:
            raise HTTPException(status_code=429, detail="Terlalu banyak permintaan. Coba lagi dalam beberapa saat.")
        window.append(now)


def enforce_trigger_rate_limit(request: Request, limit_per_minute: int | None = None) -> None:
    """Rate limiter for pipeline-trigger endpoints (stricter default)."""
    enforce_rate_limit(
        request,
        limit_per_minute=limit_per_minute,
        key_prefix="pipeline",
    )


def audit_action(
    action: str,
    actor: str,
    resource: str,
    outcome: str,
    *,
    role: str = "system",
    details: Dict | None = None,
) -> str:
    cid = correlation_id_var.get()
    if cid == "-":
        cid = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    log_event(
        "audit",
        action=action,
        actor=actor,
        role=role,
        resource=resource,
        outcome=outcome,
        correlation_id=cid,
    )
    try:
        from ..data.repository import get_conn

        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO audit_logs (correlation_id, action, actor, role, resource, outcome, details_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (cid, action, actor, role, resource, outcome, json.dumps(details or {}, ensure_ascii=False), now),
            )
    except Exception:
        # Audit persistence should never crash request flow if DB isn't migrated yet during import/unit test
        pass
    return cid
