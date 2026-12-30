import pandas as pd
from fastapi.testclient import TestClient

from app.data.quality import validate_ohlcv
from app.main import app


def test_validate_ohlcv_blocks_non_positive_or_inconsistent_prices():
    df = pd.DataFrame(
        {
            "open_price": [0.0],
            "high_price": [100.0],
            "low_price": [90.0],
            "close_price": [95.0],
        }
    )

    report = validate_ohlcv(df)

    assert report.valid is False
    assert "non_positive_ohlcv" in report.reasons


def test_validate_ohlcv_accepts_valid_historical_data():
    df = pd.DataFrame(
        {
            "open_price": [100.0, 101.0],
            "high_price": [105.0, 103.0],
            "low_price": [99.0, 100.0],
            "close_price": [102.0, 102.5],
        }
    )

    report = validate_ohlcv(df)

    assert report.valid is True
    assert report.reasons == []


def test_validate_ohlcv_rejects_stale_latest_bar():
    from datetime import datetime, timedelta, timezone

    stale_date = (datetime.now(timezone.utc).date() - timedelta(days=7)).isoformat()
    df = pd.DataFrame(
        {
            "trade_date": [stale_date],
            "open_price": [100.0],
            "high_price": [105.0],
            "low_price": [99.0],
            "close_price": [102.0],
            "volume": [1000.0],
        }
    )

    report = validate_ohlcv(df)

    assert report.valid is False
    assert report.freshness_status == "stale"
    assert "stale_data" in report.reasons


def test_validate_ohlcv_rejects_duplicate_dates_and_negative_volume():
    df = pd.DataFrame(
        {
            "trade_date": ["2026-12-30", "2026-12-30"],
            "open_price": [100.0, 101.0],
            "high_price": [105.0, 106.0],
            "low_price": [99.0, 100.0],
            "close_price": [102.0, 103.0],
            "volume": [1000.0, -1.0],
        }
    )

    report = validate_ohlcv(df)

    assert report.valid is False
    assert report.duplicate_dates == 1
    assert "duplicate_dates" in report.reasons
    assert "negative_volume" in report.reasons


def test_validate_ohlcv_rejects_non_finite_prices():
    df = pd.DataFrame(
        {
            "open_price": [100.0],
            "high_price": [float("inf")],
            "low_price": [99.0],
            "close_price": [102.0],
        }
    )

    report = validate_ohlcv(df)

    assert report.valid is False
    assert "non_finite_ohlcv" in report.reasons


def test_health_discloses_unknown_source_without_inventing_provider(monkeypatch, tmp_path):
    from app.data import repository

    monkeypatch.setattr(repository, "DB_PATH", tmp_path / "health-empty.db")
    with TestClient(app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    body = response.json()
    assert body["data"]["source"] is None
    assert body["data"]["degraded"] is True
    assert body["data"]["sync_status"] == "unknown"
    assert "license" in body["data"]
