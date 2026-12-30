"""Integration tests for the StockScope historical data endpoint."""

import pytest
from fastapi.testclient import TestClient

from app.data import repository as repository_module
from app.main import app


@pytest.fixture
def client():
    return TestClient(app)


HIST_ROWS = [
    # week 2 of January 2026 (Mon Jan 5)
    ("2026-01-05", 100.0, 110.0, 95.0, 105.0, 1000),
    ("2026-01-06", 105.0, 115.0, 100.0, 110.0, 1500),
    ("2026-01-07", 110.0, 112.0, 98.0, 99.0, 800),
    # week 3 of January 2026 (Mon Jan 12)
    ("2026-01-12", 99.0, 120.0, 99.0, 118.0, 2000),
    ("2026-01-13", 118.0, 121.0, 115.0, 120.0, 1200),
    # first week of February 2026 (Mon Feb 2)
    ("2026-02-02", 120.0, 130.0, 119.0, 128.0, 900),
]


def _seed_history_rows():
    with repository_module.get_conn() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO issuers (ticker, yahoo_symbol, company_name, sector, is_bank, is_lq45) "
            "VALUES ('HIST', 'HIST.JK', 'Histori Test Tbk.', 'Perbankan', 1, 0)"
        )
        conn.executemany(
            "INSERT OR REPLACE INTO daily_ohlcv (ticker, trade_date, open_price, high_price, low_price, close_price, volume) "
            "VALUES ('HIST', ?, ?, ?, ?, ?, ?)",
            HIST_ROWS,
        )


def test_history_daily_returns_range_filtered_records_and_insights(client):
    _seed_history_rows()

    response = client.get(
        "/api/stocks/HIST/history?start=2026-01-01&end=2026-01-31&interval=daily"
    )

    assert response.status_code == 200
    body = response.json()
    assert body["ticker"] == "HIST"
    assert body["interval"] == "daily"
    assert body["exchange"] == "IDX"
    assert body["currency"] == "IDR"

    records = body["records"]
    assert [r["date"] for r in records] == [
        "2026-01-05",
        "2026-01-06",
        "2026-01-07",
        "2026-01-12",
        "2026-01-13",
    ]
    assert records[0]["change_pct"] is None
    assert records[1]["change_pct"] == pytest.approx(4.76, abs=0.01)
    assert all(r["adj_close"] == r["close"] for r in records)

    insights = body["insights"]
    assert insights["total_trading_days"] == 5
    assert insights["highest_close"] == 120.0
    assert insights["highest_close_date"] == "2026-01-13"
    assert insights["lowest_close"] == 99.0
    assert insights["lowest_close_date"] == "2026-01-07"
    assert insights["average_close"] == pytest.approx(110.4, abs=0.01)
    assert insights["highest_volume"] == 2000
    assert insights["highest_volume_date"] == "2026-01-12"
    assert insights["period_return_pct"] == pytest.approx(14.29, abs=0.01)
    assert insights["volatility_annual_pct"] is not None

    quote = body["quote"]
    assert quote["as_of_date"] == "2026-01-13"
    assert quote["price"] == 120.0
    assert quote["prev_close"] == 118.0
    assert quote["open"] == 118.0
    assert quote["day_high"] == 121.0
    assert quote["day_low"] == 115.0
    assert quote["volume"] == 1200

    quality = body["quality"]
    assert quality["frequency"].startswith("Harian")
    assert quality["status"] in ("verified", "warning", "incomplete")
    assert "Adj Close" in quality["adjustment_note"]


def test_history_weekly_aggregates_open_high_low_close_volume(client):
    _seed_history_rows()

    response = client.get(
        "/api/stocks/HIST/history?start=2026-01-01&end=2026-06-30&interval=weekly"
    )

    assert response.status_code == 200
    records = response.json()["records"]
    assert [r["date"] for r in records] == ["2026-01-05", "2026-01-12", "2026-02-02"]

    first = records[0]
    assert first["open"] == 100.0
    assert first["high"] == 115.0
    assert first["low"] == 95.0
    assert first["close"] == 99.0
    assert first["volume"] == 3300

    second = records[1]
    assert second["open"] == 99.0
    assert second["high"] == 121.0
    assert second["low"] == 99.0
    assert second["close"] == 120.0
    assert second["volume"] == 3200
    assert second["change_pct"] == pytest.approx(21.21, abs=0.01)

    # Insights remain computed from the underlying daily bars.
    insights = response.json()["insights"]
    assert insights["total_trading_days"] == 6


def test_history_monthly_aggregates_by_calendar_month(client):
    _seed_history_rows()

    response = client.get(
        "/api/stocks/HIST/history?interval=monthly"
    )

    assert response.status_code == 200
    records = response.json()["records"]
    assert [r["date"] for r in records] == ["2026-01-05", "2026-02-02"]

    january = records[0]
    assert january["open"] == 100.0
    assert january["high"] == 121.0
    assert january["low"] == 95.0
    assert january["close"] == 120.0
    assert january["volume"] == 6500


def test_history_validates_ticker_and_parameters(client):
    _seed_history_rows()

    unknown = client.get("/api/stocks/NOPE123/history")
    assert unknown.status_code == 404
    assert "tidak ditemukan" in unknown.json()["detail"]

    bad_interval = client.get("/api/stocks/HIST/history?interval=yearly")
    assert bad_interval.status_code == 422
    assert "Interval" in bad_interval.json()["detail"]

    bad_date = client.get("/api/stocks/HIST/history?start=20260101")
    assert bad_date.status_code == 422
    assert "YYYY-MM-DD" in bad_date.json()["detail"]

    inverted = client.get("/api/stocks/HIST/history?start=2026-02-01&end=2026-01-01")
    assert inverted.status_code == 422

    future = client.get("/api/stocks/HIST/history?start=2999-01-01")
    assert future.status_code == 422


def test_history_empty_range_returns_honest_empty_payload(client):
    _seed_history_rows()

    response = client.get(
        "/api/stocks/HIST/history?start=2020-01-01&end=2020-12-31"
    )

    assert response.status_code == 200
    body = response.json()
    assert body["records"] == []
    assert body["insights"]["total_trading_days"] == 0
    assert body["insights"]["highest_close"] is None
    assert body["quote"]["price"] is None
    assert body["quality"]["status"] == "incomplete"
