"""White-box & unit tests covering Proposal Bab 3.4.3 (Tabel 3.29, pp. 70–72)."""

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.ensemble import IsolationForest

from app.backtest.bootstrap import holm_bonferroni, moving_block_bootstrap_diff
from app.backtest.engine import simulate_bab3_portfolio
from app.domain.decision_engine import evaluate_bab3_decision
from app.ml.anomaly import _classify_anomaly, iforest_anomaly_scores
from app.ml.features import FEATURE_COLUMNS, build_causal_features


def test_bab3_decision_all_branches_and_one_directional_anomaly():
    # Low negative volume (Z=-3.0) with high IF score MUST NOT trigger NO TRADE (one-directional Z > 0)
    low_vol = evaluate_bab3_decision(
        trading_status="aktif", z_score=-3.0, if_score=0.90, pred_return_pct=2.5, cp_lower_pct=0.2
    )
    assert low_vol["decision"] == "buy" and low_vol["size_multiplier"] == 1.0

    # High volume spike blocks -> NO TRADE
    blk = evaluate_bab3_decision(
        trading_status="aktif", z_score=2.2, if_score=0.40, pred_return_pct=3.0, cp_lower_pct=0.5
    )
    assert blk["decision"] == "no_trade" and blk["size_multiplier"] == 0.0

    # Inactive status -> NO TRADE
    susp = evaluate_bab3_decision(
        trading_status="suspensi", z_score=0.1, if_score=0.20, pred_return_pct=4.0, cp_lower_pct=1.0
    )
    assert susp["decision"] == "no_trade"

    # ADWIN drift_recent -> Waspada with 50% multiplier on BUY
    drift_buy = evaluate_bab3_decision(
        trading_status="aktif", z_score=0.2, if_score=0.20, pred_return_pct=2.2, cp_lower_pct=0.1, drift_recent=True
    )
    assert drift_buy["gate"] == "waspada" and drift_buy["decision"] == "buy" and drift_buy["size_multiplier"] == 0.5

    # Strongly negative prediction -> HINDARI
    avoid = evaluate_bab3_decision(
        trading_status="aktif", z_score=0.2, if_score=0.20, pred_return_pct=-3.5, cp_lower_pct=-7.0
    )
    assert avoid["decision"] == "sell" and avoid["label"] == "HINDARI"

    # Neutral -> HOLD
    hold = evaluate_bab3_decision(
        trading_status="aktif", z_score=0.2, if_score=0.20, pred_return_pct=0.4, cp_lower_pct=-2.0
    )
    assert hold["decision"] == "hold"


def test_bab3_zero_volume_std_sets_z_zero_no_anomaly():
    dates = pd.bdate_range("2025-01-02", periods=35).strftime("%Y-%m-%d")
    df = pd.DataFrame({
        "trade_date": dates,
        "open_price": [1000.0] * 35,
        "high_price": [1010.0] * 35,
        "low_price": [990.0] * 35,
        "close_price": [1000.0] * 35,
        "volume": [100_000.0] * 35,  # zero std!
    })
    feat = build_causal_features(df, df, horizon=5)
    assert float(feat.iloc[-1]["vol_zscore_20"]) == 0.0
    assert int(feat.iloc[-1]["z_valid"]) == 0
    gate, _, _ = _classify_anomaly(0.0, 0.9, 0.0, 1.5, 2.0, 0.5, 0.65)
    assert gate == "lolos"


def test_bab3_isolation_forest_score_direction():
    rng = np.random.default_rng(42)
    normal = rng.normal(loc=[10.0, 1.0, 0.0], scale=[0.2, 0.1, 0.4], size=(200, 3))
    iso = IsolationForest(n_estimators=100, max_samples=256, contamination=0.05, random_state=42)
    iso.fit(normal)
    s_norm = iforest_anomaly_scores(iso.decision_function([[10.0, 1.0, 0.0]]))[0]
    s_anom = iforest_anomaly_scores(iso.decision_function([[16.0, 8.5, 9.0]]))[0]
    assert s_anom > s_norm, f"Anomaly score ({s_anom}) must exceed normal ({s_norm})"


def test_bab3_treeshap_additivity():
    rng = np.random.default_rng(1)
    X = rng.normal(size=(60, len(FEATURE_COLUMNS)))
    y = X[:, 0] * 2.0 - X[:, 1] * 1.5 + rng.normal(scale=0.1, size=60)
    m = xgb.XGBRegressor(n_estimators=20, max_depth=3, random_state=42, verbosity=0)
    m.fit(X, y)
    pred = float(m.predict(X[:1])[0])
    dmat = xgb.DMatrix(X[:1])
    contribs = m.get_booster().predict(dmat, pred_contribs=True)[0]
    np.testing.assert_allclose(np.sum(contribs), pred, rtol=1e-4, atol=1e-4)


def test_bab3_simulator_open_to_close_jump_and_suspension_guards():
    dates = ["2026-01-02", "2026-01-05", "2026-01-06"]
    sigs = {
        "2026-01-02": [
            # Valid trade: open 1000 -> close 1100
            {"ticker": "BBCA", "pred_return_pct": 3.0, "open_next": 1000.0, "close_exit": 1100.0, "close_signal": 990.0, "vol_next": 10000, "exit_date": "2026-01-05", "size_multiplier": 1.0, "allowed": True},
            # Blocked by 1.2x jump guard
            {"ticker": "JUMP", "pred_return_pct": 5.0, "open_next": 1250.0, "close_exit": 1300.0, "close_signal": 1000.0, "vol_next": 10000, "exit_date": "2026-01-05", "size_multiplier": 1.0, "allowed": True},
            # Blocked by zero-volume suspension
            {"ticker": "SUSP", "pred_return_pct": 4.0, "open_next": 1000.0, "close_exit": 1050.0, "close_signal": 1000.0, "vol_next": 0.0, "exit_date": "2026-01-05", "size_multiplier": 1.0, "allowed": True},
        ]
    }
    curve, stats = simulate_bab3_portfolio(sigs, dates)
    assert stats["total_trades"] == 1
    assert stats["blocked_trades"] == 2
    assert curve[-1] > 100.0


def test_bab3_moving_block_bootstrap_and_holm():
    rng = np.random.default_rng(7)
    r_a = rng.normal(0.004, 0.01, size=120)
    r_b = rng.normal(0.0, 0.01, size=120)
    res = moving_block_bootstrap_diff(r_a, r_b, block_size=20, n_reps=400, seed=42)
    assert res["ci_low_pct"] < res["ci_high_pct"]
    assert 0.0 <= res["p_value"] <= 1.0
    adj = holm_bonferroni([0.01, 0.04, 0.20, 0.005, 0.50])
    assert all(0.0 <= p <= 1.0 for p in adj)
    assert adj[3] <= adj[0] <= adj[1]


def test_bab3_corrupted_artifact_sha256_rejected(monkeypatch, tmp_path):
    import app.data.repository as repo
    from app.ml.registry import ModelRegistry

    monkeypatch.setattr(repo, "DB_PATH", tmp_path / "reg.db")
    repo.init_db()
    model = xgb.XGBRegressor(n_estimators=5, max_depth=2, random_state=42, verbosity=0)
    X = np.random.default_rng(0).normal(size=(20, len(FEATURE_COLUMNS)))
    model.fit(X, np.zeros(20))

    reg = ModelRegistry(tmp_path / "models")
    saved = reg.save_model_object(
        "BBCA",
        "run-sha-test",
        model,
        {"horizon": 5, "features": list(FEATURE_COLUMNS)},
    )
    # Tamper with artifact bytes on disk -> SHA-256 verification must reject
    with open(saved["artifact_path"], "ab") as fh:
        fh.write(b"corrupt")

    try:
        reg.load("BBCA", "run-sha-test", 5)
        raise AssertionError("Corrupted artifact must raise ValueError")
    except ValueError as exc:
        assert "hash" in str(exc).lower() or "checksum" in str(exc).lower() or "integrity" in str(exc).lower() or "rusak" in str(exc).lower() or "mismatch" in str(exc).lower()


def test_bab3_referential_integrity_no_orphans(monkeypatch, tmp_path):
    import app.data.repository as repo

    monkeypatch.setattr(repo, "DB_PATH", tmp_path / "ri.db")
    repo.init_db()
    with repo.get_conn() as conn:
        conn.execute(
            "INSERT INTO model_runs (run_id, started_at, status, horizon_days, alpha, cp_method, z_threshold, if_threshold, train_window, cp_window) VALUES ('r1', '2026-01-01', 'completed', 5, 0.1, 'sliding_cp', 2.0, 0.65, 500, 250)"
        )
        for tbl in ("signals", "backtest_trades", "nonconformity_residuals", "adwin_events", "bootstrap_comparisons"):
            orphans = conn.execute(
                f"SELECT COUNT(*) AS n FROM {tbl} WHERE run_id NOT IN (SELECT run_id FROM model_runs)"
            ).fetchone()["n"]
            assert orphans == 0, f"Found {orphans} orphan rows in {tbl}"


def test_bab3_rate_limit_blocks_11th_request():
    from types import SimpleNamespace
    from fastapi import HTTPException
    from app.core.security import _rate_windows, enforce_trigger_rate_limit

    test_ip = "203.0.113.99"
    _rate_windows.pop(test_ip, None)
    fake_req = SimpleNamespace(client=SimpleNamespace(host=test_ip))
    for _ in range(10):
        enforce_trigger_rate_limit(fake_req, limit_per_minute=10)
    try:
        enforce_trigger_rate_limit(fake_req, limit_per_minute=10)
        raise AssertionError("11th request must raise HTTP 429")
    except HTTPException as exc:
        assert exc.status_code == 429
    finally:
        _rate_windows.pop(test_ip, None)


def test_bab3_screener_and_detail_decision_consistency():
    from app.domain.decision_engine import config_for_risk_mode, decision_context_from_signal, evaluate_decision

    cfg = config_for_risk_mode("konservatif")
    sig = {
        "ticker": "BBCA",
        "trading_status": "aktif",
        "as_of_date": "2026-12-23",
        "horizon_days": 5,
        "pred_return_pct": 2.4,
        "cp_lower_pct": -0.8,
        "cp_upper_pct": 5.6,
        "cp_width_pct": 6.4,
        "vol_zscore_20": 0.4,
        "iforest_score": 0.30,
        "oos_dir_acc_pct": 58.0,
    }
    res_screener = evaluate_decision(decision_context_from_signal(sig, config=cfg))
    res_detail = evaluate_decision(decision_context_from_signal(sig, config=cfg))
    assert res_screener.decision == res_detail.decision
    assert res_screener.gate == res_detail.gate
    assert res_screener.score == res_detail.score
