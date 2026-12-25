import json
import os
import secrets
import threading
import time
import uuid
from collections import deque
from typing import Deque, Dict

from fastapi import Header, HTTPException, Request


_rate_lock = threading.Lock()
_rate_windows: Dict[str, Deque[float]] = {}


def require_internal_token(
    request: Request,
    x_internal_token: str | None = Header(default=None),
) -> str:
    configured = os.getenv("INTERNAL_API_TOKEN", "").strip()
    if not configured:
        host = request.client.host if request.client else ""
        if host in ("127.0.0.1", "::1", "localhost", "testclient"):
            return ""
        raise HTTPException(status_code=503, detail="INTERNAL_API_TOKEN belum dikonfigurasi.")
    if not x_internal_token or not secrets.compare_digest(x_internal_token, configured):
        raise HTTPException(status_code=401, detail="Token internal tidak valid.")
    return x_internal_token


def enforce_trigger_rate_limit(request: Request, limit_per_minute: int = 10) -> None:
    key = request.client.host if request.client else "unknown"
    now = time.monotonic()
    with _rate_lock:
        window = _rate_windows.setdefault(key, deque())
        cutoff = now - 60.0
        while window and window[0] < cutoff:
            window.popleft()
        if len(window) >= limit_per_minute:
            raise HTTPException(status_code=429, detail="Terlalu banyak permintaan pipeline.")
        window.append(now)


def audit_action(action: str, actor: str, resource: str, outcome: str) -> str:
    correlation_id = str(uuid.uuid4())
    event = {
        "correlation_id": correlation_id,
        "action": action,
        "actor": actor,
        "resource": resource,
        "outcome": outcome,
    }
    print(json.dumps(event, ensure_ascii=False))
    return correlation_id
