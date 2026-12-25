import sys
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db import init_db
from app.ml.registry import ModelRegistry
from app.main import app


def test_model_registry_rejects_mismatched_ticker(tmp_path):
    init_db()
    artifact = tmp_path / "bbca.joblib"
    artifact.write_bytes(b"model")
    registry = ModelRegistry(tmp_path)

    registry.save("BBCA", "run-1", artifact, {"horizon": 5, "features": ["return_1"]})

    assert registry.load("BBCA", "run-1", 5)["ticker"] == "BBCA"
    try:
        registry.load("BBRI", "run-1", 5)
    except ValueError as exc:
        assert "tidak cocok" in str(exc)
    else:
        raise AssertionError("Mismatched ticker should be rejected")


def test_infer_endpoint_rejects_missing_artifact():
    client = TestClient(app)

    response = client.get("/api/models/BBCA/infer", params={"run_id": "missing", "horizon": 5})

    assert response.status_code == 404
    assert "Artefak model" in response.json()["detail"]
