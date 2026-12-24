import sys
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.main import app


def test_pipeline_sync_requires_internal_token(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "test-token")
    client = TestClient(app)

    response = client.post("/api/pipeline/sync", json={"scope": "all", "years": 5, "try_public_idx": False})

    assert response.status_code == 401


def test_pipeline_sync_rejects_invalid_internal_token(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "test-token")
    client = TestClient(app)

    response = client.post(
        "/api/pipeline/sync",
        json={"scope": "all", "years": 5, "try_public_idx": False},
        headers={"X-Internal-Token": "wrong"},
    )

    assert response.status_code == 401


def test_pipeline_sync_allows_loopback_when_token_is_unconfigured(monkeypatch):
    monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
    client = TestClient(app)

    response = client.post(
        "/api/pipeline/sync",
        json={"scope": "all", "years": 5, "try_public_idx": False},
    )

    assert response.status_code in (200, 409)
