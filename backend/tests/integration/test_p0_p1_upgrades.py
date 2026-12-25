"""Integration tests verifying P0 and P1 upgrades end-to-end."""

import pandas as pd
import xgboost as xgb
from fastapi.testclient import TestClient

from app.core.security import audit_action
from app.data.events import MarketEvent, evaluate_event_gate
from app.data.news import score_headline_sentiment
from app.data.quality import compute_stale_minutes, get_idx_market_status, validate_ohlcv
from app.data.repository import get_conn, init_db
from app.domain.decision_engine import (
    DecisionConfig,
    DecisionContext,
    evaluate_decision,
    load_active_decision_config,
    save_decision_config,
)
from app.jobs.status_store import (
    acquire_active_lock,
    create_job,
    recover_stale_running_jobs,
    release_active_lock,
)
from app.main import app
from app.ml.predictor import predict_from_artifact
from app.ml.registry import ModelRegistry


def test_data_quality_detects_outliers_duplicates_and_staleness():
    df = pd.DataFrame({
        "trade_date": ["2020-01-02", "2020-01-02", "2020-01-03"],
        "open_price": [1000.0, 1000.0, 1600.0],
        "high_price": [1020.0, 1020.0, 1650.0],
        "low_price": [990.0, 990.0, 1580.0],
        "close_price": [1000.0, 1000.0, 1600.0],  # +60% outlier jump
    })
    rep = validate_ohlcv(df)
    assert rep.duplicate_dates == 1
    assert rep.outliers == 1
    assert "duplicate_dates" in rep.reasons
    assert "stale_data" in rep.reasons
    stale_min, status = compute_stale_minutes("2020-01-03")
    assert stale_min is not None and stale_min > 1000 and status == "stale"
    ms = get_idx_market_status()
    assert "session" in ms and "wib_time" in ms


def test_rbac_and_persistent_audit_log(monkeypatch):
    init_db()
    monkeypatch.setenv("ADMIN_API_TOKEN", "adm-secret")
    monkeypatch.setenv("RESEARCHER_API_TOKEN", "res-secret")
    monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
    client = TestClient(app)

    r_unauth = client.post("/api/models/BBCA/infer?run_id=nope&horizon=5", json=[[0.0]])
    assert r_unauth.status_code == 401

    r_res = client.post(
        "/api/models/BBCA/infer?run_id=nope&horizon=5",
        json=[[0.0]],
        headers={"Authorization": "Bearer res-secret"},
    )
    # Authenticated as researcher -> reaches registry check (404, not 401/403!)
    assert r_res.status_code == 404

    audit_action("test.p0", "pytest", "audit_logs", "ok", role="admin")
    with get_conn() as conn:
        cnt = conn.execute("SELECT COUNT(*) FROM audit_logs WHERE action='test.p0'").fetchone()[0]
    assert cnt >= 1


def test_job_lock_and_stale_recovery():
    init_db()
    job_a = create_job("sync", {"scope": "lq45"}, "lock-test-a")
    assert acquire_active_lock("sync_test", job_a["job_id"]) is True
    assert acquire_active_lock("sync_test", "other-job-id") is False
    release_active_lock("sync_test", job_a["job_id"])
    assert acquire_active_lock("sync_test", "other-job-id") is True
    release_active_lock("sync_test", "other-job-id")
    # Clean recovery call runs safely
    recovered = recover_stale_running_jobs()
    assert recovered >= 0


def test_model_registry_multi_ticker_same_run_and_reproducible_predict(tmp_path):
    init_db()
    reg = ModelRegistry(tmp_path / "models")
    m1 = xgb.XGBRegressor(n_estimators=5, max_depth=2, random_state=1, verbosity=0)
    m2 = xgb.XGBRegressor(n_estimators=5, max_depth=2, random_state=2, verbosity=0)
    X = pd.DataFrame([[1.0, 2.0], [2.0, 3.0], [3.0, 4.0], [4.0, 5.0]], columns=["f1", "f2"])
    y = [0.5, 1.0, 1.5, 2.0]
    m1.fit(X, y)
    m2.fit(X, [2.0, 1.5, 1.0, 0.5])

    run_id = "test-multi-run-001"
    reg.save_model_object("BBCA", run_id, m1, {"horizon": 5, "features": ["f1", "f2"]})
    reg.save_model_object("BMRI", run_id, m2, {"horizon": 5, "features": ["f1", "f2"]})

    rec_bbca = reg.load("BBCA", run_id, 5)
    rec_bmri = reg.load("BMRI", run_id, 5)
    p1 = predict_from_artifact(rec_bbca["artifact_path"], [[2.0, 3.0]], feature_names=["f1", "f2"])
    p2 = predict_from_artifact(rec_bmri["artifact_path"], [[2.0, 3.0]], feature_names=["f1", "f2"])
    assert p1["predictions"][0] != p2["predictions"][0]


def test_parameterized_decision_config_and_confidence_floor():
    init_db()
    cfg = DecisionConfig(config_name="test_cfg", min_confidence_floor=0.65)
    saved = save_decision_config(cfg)
    assert saved["config_name"] == "test_cfg"
    loaded = load_active_decision_config()
    assert loaded.min_confidence_floor == 0.65

    res = evaluate_decision(
        DecisionContext(
            ticker_status="aktif",
            stale_minutes=0,
            anomaly_zscore=0.2,
            anomaly_iforest=0.2,
            predicted_returns=[3.0],
            cp_lower_pct=-1.0,
            cp_upper_pct=5.0,
            cp_width_pct=6.0,
            atr_pct=1.8,
            liquidity_ok=True,
            drift_active=False,
            active_event=False,
            horizon_days=5,
            confidence_score=0.50,  # below floor 0.65
            config=loaded,
        )
    )
    assert res.decision == "hold"
    assert "keyakinan" in res.rationale.lower()

    # Restore default active config cleanly
    save_decision_config(DecisionConfig(config_name="default"))


def test_event_window_and_news_sentiment_lexicon():
    ev = MarketEvent("BBCA", "earnings", "2026-12-24", "IDX", "2026-12-23T00:00:00Z", "Official")
    assert evaluate_event_gate([ev], "2026-12-23", window_days=1) == "NO_TRADE"
    assert evaluate_event_gate([ev], "2026-12-10", window_days=1) == "CLEAR"

    pos = score_headline_sentiment("Laba BBCA tumbuh rekor dan bagikan dividen")
    neg = score_headline_sentiment("Emiten terkena suspensi dan risiko pailit")
    assert pos["label"] == "positif" and pos["event_risk"] is False
    assert neg["label"] == "negatif" and neg["event_risk"] is True


def test_health_includes_correlation_id_freshness_and_market_status():
    client = TestClient(app)
    r = client.get("/api/health")
    assert r.status_code == 200
    assert "x-correlation-id" in r.headers
    body = r.json()
    assert "market_status" in body
    assert "freshness_status" in body["data"]
    assert "metrics_summary" in body
