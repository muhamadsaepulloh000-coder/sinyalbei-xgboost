import sys
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app import db


@pytest.fixture
def isolated_db(monkeypatch, tmp_path):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "portfolio.db")
    db.init_db()
    with db.get_conn() as conn:
        conn.execute(
            """
            INSERT INTO issuers (ticker, yahoo_symbol, company_name, sector)
            VALUES ('BBCA', 'BBCA.JK', 'Bank Central Asia', 'Keuangan')
            """
        )


@pytest.fixture
def client(isolated_db):
    from app.main import app

    return TestClient(app)


def test_portfolio_entries_support_create_update_list_and_delete(isolated_db):
    from app import portfolio

    entry = portfolio.create_entry("BBCA", 200, 9500, "2026-01-15")
    assert entry["ticker"] == "BBCA"
    assert entry["shares"] == 200
    assert portfolio.list_entries() == [entry]

    updated = portfolio.update_entry(entry["id"], "BBCA", 300, 9600, "2026-01-16")
    assert updated["shares"] == 300
    assert updated["entry_price"] == 9600

    assert portfolio.delete_entry(entry["id"]) is True
    assert portfolio.list_entries() == []


def test_portfolio_repository_rejects_unknown_issuer(isolated_db):
    from app import portfolio

    with pytest.raises(ValueError, match="Unknown ticker"):
        portfolio.create_entry("ZZZZ", 100, 1500, "2026-01-15")


def test_portfolio_repository_persists_quantities_as_shares(isolated_db):
    from app import portfolio

    entry = portfolio.create_entry("BBCA", 300, 9500, "2026-01-15")

    assert entry["shares"] == 300


def test_portfolio_api_normalizes_lots_and_aggregates_cost_basis(client):
    first = client.post(
        "/api/portfolio/entries",
        json={
            "ticker": "BBCA",
            "shares": 200,
            "entry_price": 9500,
            "transaction_date": "2026-01-15",
        },
    )
    second = client.post(
        "/api/portfolio/entries",
        json={
            "ticker": "BBCA",
            "lots": 2,
            "entry_price": 9600,
            "transaction_date": "2026-01-16",
        },
    )

    assert first.status_code == 201
    assert second.status_code == 201
    assert second.json()["shares"] == 200
    position = client.get("/api/portfolio").json()["positions"][0]
    assert position["shares"] == 400
    assert position["cost_basis"] == 3_820_000
    assert position["average_entry_price"] == 9550


@pytest.mark.parametrize(
    "payload",
    [
        {"ticker": "BBCA", "entry_price": 9500, "transaction_date": "2026-01-15"},
        {"ticker": "BBCA", "shares": 100, "lots": 1, "entry_price": 9500, "transaction_date": "2026-01-15"},
        {"ticker": "BBCA", "shares": 0, "entry_price": 9500, "transaction_date": "2026-01-15"},
        {"ticker": "BBCA", "lots": 0, "entry_price": 9500, "transaction_date": "2026-01-15"},
        {"ticker": "BBCA", "shares": 100, "entry_price": 0, "transaction_date": "2026-01-15"},
        {"ticker": "BBCA", "shares": 100, "entry_price": 9500, "transaction_date": "not-a-date"},
    ],
)
def test_portfolio_api_rejects_invalid_entry_payloads(client, payload):
    response = client.post("/api/portfolio/entries", json=payload)

    assert response.status_code == 422


def test_portfolio_api_returns_not_found_for_unknown_ticker_and_entry(client):
    payload = {
        "ticker": "ZZZZ",
        "shares": 100,
        "entry_price": 1500,
        "transaction_date": "2026-01-15",
    }

    assert client.post("/api/portfolio/entries", json=payload).status_code == 404
    assert client.put("/api/portfolio/entries/999", json={**payload, "ticker": "BBCA"}).status_code == 404
    assert client.delete("/api/portfolio/entries/999").status_code == 404


def test_portfolio_api_updates_and_deletes_an_entry(client):
    created = client.post(
        "/api/portfolio/entries",
        json={
            "ticker": "BBCA",
            "shares": 100,
            "entry_price": 9500,
            "transaction_date": "2026-01-15",
        },
    )
    entry_id = created.json()["id"]

    updated = client.put(
        f"/api/portfolio/entries/{entry_id}",
        json={
            "ticker": "BBCA",
            "lots": 3,
            "entry_price": 9600,
            "transaction_date": "2026-01-16",
        },
    )

    assert updated.status_code == 200
    assert updated.json()["shares"] == 300
    deleted = client.delete(f"/api/portfolio/entries/{entry_id}")
    assert deleted.status_code == 200
    assert deleted.json() == {"deleted": True}


def test_quote_refresh_includes_source_fetch_time_and_license_limits(monkeypatch, client):
    from app import main

    monkeypatch.setattr(
        main,
        "fetch_latest_quote",
        lambda ticker: {
            "ok": True,
            "ticker": ticker,
            "date": "2026-01-15",
            "price": 9500,
            "source": "Yahoo Finance (delayed/EOD)",
        },
    )

    response = client.get("/api/stocks/BBCA/quote")

    assert response.status_code == 200
    quote = response.json()
    assert quote["source"] == "Yahoo Finance (delayed/EOD)"
    assert datetime.fromisoformat(quote["fetched_at"]).tzinfo is not None
    assert quote["freshness_status"] == "delayed_or_eod"
    assert "not verified" in quote["license_note"]
