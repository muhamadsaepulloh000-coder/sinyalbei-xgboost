"""Integration tests for v3 hardening: RBAC, infer SHAP+CP, enrichment, new endpoints."""

import pandas as pd
import pytest
import xgboost as xgb
from fastapi.testclient import TestClient

from app.data import repository as repository_module
from app.data.events import MarketEvent, add_market_event
from app.data.market_enrichment import CorporateAction, add_corporate_action, populate_survivorship_events
from app.data.quality import audit_all_ohlcv_quality, get_quality_summary
from app.main import app
from app.ml.registry import ModelRegistry


@pytest.fixture
def client():
    return TestClient(app)


def _seed_market_rows():
    with repository_module.get_conn() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO issuers (ticker, yahoo_symbol, company_name, sector, is_bank, is_lq45) "
            "VALUES ('MKT1', 'MKT1.JK', 'Market One', 'Energi', 0, 1)"
        )
        conn.execute(
            "INSERT OR IGNORE INTO issuers (ticker, yahoo_symbol, company_name, sector, is_bank, is_lq45) "
            "VALUES ('MKT2', 'MKT2.JK', 'Market Two', 'Energi', 0, 0)"
        )
        rows = [
            ("MKT1", "2026-01-02", 100.0, 105.0, 98.0, 100.0, 1000.0),
            ("MKT1", "2026-01-05", 100.0, 112.0, 99.0, 110.0, 2000.0),
            ("MKT2", "2026-01-02", 500.0, 505.0, 490.0, 500.0, 500.0),
            ("MKT2", "2026-01-05", 500.0, 500.0, 480.0, 490.0, 400.0),
            ("^JKSE", "2026-01-02", 7000.0, 7050.0, 6950.0, 7000.0, 0.0),
            ("^JKSE", "2026-01-05", 7000.0, 7100.0, 7000.0, 7050.0, 0.0),
        ]
        conn.executemany(
            "INSERT OR REPLACE INTO daily_ohlcv (ticker, trade_date, open_price, high_price, low_price, close_price, volume) "
            "VALUES (?,?,?,?,?,?,?)",
            rows,
        )


def test_rbac_requires_token_and_role_when_configured(monkeypatch, client):
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("ADMIN_API_TOKEN", "adm-secret")
    monkeypatch.setenv("RESEARCHER_API_TOKEN", "res-secret")
    monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)

    assert client.get("/api/settings").status_code == 401
    assert client.get("/api/settings", headers={"Authorization": "Bearer res-secret"}).status_code == 200

    payload = {"min_return_base_pct": 1.1}
    denied = client.put(
        "/api/settings/decision-config",
        json=payload,
        headers={"Authorization": "Bearer res-secret"},
    )
    assert denied.status_code == 403
    allowed = client.put(
        "/api/settings/decision-config",
        json={"min_return_base_pct": 1.1},
        headers={"Authorization": "Bearer adm-secret"},
    )
    assert allowed.status_code == 200
    # Restore defaults in isolated test DB
    restore = client.put(
        "/api/settings/decision-config",
        json={"config_name": "default"},
        headers={"Authorization": "Bearer adm-secret"},
    )
    assert restore.status_code == 200


def test_infer_returns_shap_and_cp_interval_from_stored_residuals(client):
    reg = ModelRegistry(repository_module.DB_PATH.parent / "test_models")
    X = pd.DataFrame([[1.0, 2.0], [2.0, 3.0], [3.0, 4.0], [4.0, 5.0]], columns=["f1", "f2"])
    y = [0.5, 1.0, 1.5, 2.0]
    model = xgb.XGBRegressor(n_estimators=5, max_depth=2, random_state=1, verbosity=0)
    model.fit(X, y)
    run_id = "run-infer-cp-test"
    reg.save_model_object("BBCA", run_id, model, {"horizon": 5, "features": ["f1", "f2"]})
    with repository_module.get_conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO model_runs (run_id, started_at, status, horizon_days, alpha, cp_method, z_threshold, if_threshold, train_window, cp_window) "
            "VALUES (?, '2026-01-01T00:00:00Z', 'completed', 5, 0.10, 'sliding_cp', 2.0, 0.65, 500, 250)",
            (run_id,),
        )
        conn.execute("DELETE FROM nonconformity_residuals WHERE run_id=?", (run_id,))
        conn.executemany(
            "INSERT INTO nonconformity_residuals (run_id, abs_err_pct) VALUES (?, ?)",
            [(run_id, float(v)) for v in (0.1, 0.2, 0.3, 0.4, 0.5, 1.0, 2.0)],
        )

    response = client.post(
        f"/api/models/BBCA/infer?run_id={run_id}&horizon=5&alpha=0.10",
        json=[[2.5, 3.5]],
    )
    assert response.status_code == 200
    body = response.json()
    assert body["predictions"] == [body["prediction"]]
    assert body["explanation_available"] is True
    assert len(body["shap_items"]) == 2
    assert body["cp_interval"]["alpha"] == 0.10
    assert body["q_hat_pct"] == 2.0
    assert body["cp_interval"]["lower_pct"] < body["prediction"] < body["cp_interval"]["upper_pct"]


def test_survivorship_event_population_never_fabricates_dates():
    result = populate_survivorship_events()
    assert result["inserted"] == 0
    assert result["skipped_no_date"] >= 1

    with pytest.raises(ValueError, match="YYYY-MM-DD"):
        add_corporate_action(
            CorporateAction(
                ticker="ZZZZ",
                event_type="suspensi",
                event_date="bukan-tanggal",
                source="Test",
                license_note="Test",
            )
        )

    event = add_corporate_action(
        CorporateAction(
            ticker="ZZZZ",
            event_type="dividen",
            event_date="2026-06-01",
            source="Test",
            license_note="Test",
            description="Dividen tunai uji",
        )
    )
    assert event["description"] == "Dividen tunai uji"
    assert event["event_date"] == "2026-06-01"


def test_event_gate_still_blocks_on_real_event_date():
    from app.data.events import evaluate_event_gate

    ev = MarketEvent("BBCA", "dividen", "2026-06-01", "Test", "2026-05-30T00:00:00Z", "Test")
    add_market_event(ev)
    assert evaluate_event_gate([ev], "2026-06-01", window_days=1) == "NO_TRADE"


def test_new_read_endpoints_return_real_shapes(client):
    _seed_market_rows()
    market = client.get("/api/market/overview?limit=5")
    assert market.status_code == 200
    body = market.json()
    assert body["universe"]["total"] >= 2
    assert body["ihsg"]["close"] == 7050.0
    assert any(s["sector"] == "Energi" for s in body["sectors"])

    monitoring = client.get("/api/monitoring")
    assert monitoring.status_code == 200
    assert monitoring.json()["database"]["integrity"] == "ok"

    data_mgmt = client.get("/api/data-management")
    assert data_mgmt.status_code == 200
    assert data_mgmt.json()["overview"]["total_issuers"] >= 2
    assert "enrichment" in data_mgmt.json()
    assert all("is_bank" in item for item in data_mgmt.json()["tickers"])

    perf = client.get("/api/model-performance")
    assert perf.status_code == 200
    assert "runs" in perf.json()

    baseline = client.get("/api/baseline")
    assert baseline.status_code == 200
    assert baseline.json()["run_id"] is not None
    assert client.get("/api/settings").status_code == 200


def test_quality_audit_persists_checks_for_all_issuers(client):
    _seed_market_rows()
    before = get_quality_summary()["total_checks"]
    result = audit_all_ohlcv_quality()
    after = get_quality_summary()["total_checks"]
    assert result["checked"] >= 2
    assert after >= before + result["checked"]

    audit = client.post("/api/data-management/quality-audit")
    assert audit.status_code == 200
    assert audit.json()["result"]["checked"] >= 2


def test_metrics_and_monitoring_endpoint_tracks_requests(client):
    client.get("/api/health")
    monitoring = client.get("/api/monitoring")
    assert monitoring.status_code == 200
    assert monitoring.json()["database"]["migration_version"] >= 6
    assert monitoring.json()["database"]["foreign_key_violations"] == 0
