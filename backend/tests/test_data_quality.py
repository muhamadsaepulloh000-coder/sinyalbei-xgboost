import sys
from pathlib import Path

import pandas as pd
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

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


def test_health_discloses_data_source_and_license():
    client = TestClient(app)

    response = client.get("/api/health")

    assert response.status_code == 200
    body = response.json()
    assert body["data"]["source"] == "Yahoo Finance"
    assert "license" in body["data"]
