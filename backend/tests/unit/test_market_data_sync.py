from datetime import datetime, timedelta, timezone

import pandas as pd
import pytest

from app import data_fetcher
from app.data import quality
from app.data import repository


def history_frame(*, inconsistent=False):
    today = datetime.now(timezone.utc).date()
    dates = [today - timedelta(days=1), today]
    high = [105.0, 106.0] if not inconsistent else [105.0, 101.0]
    return pd.DataFrame(
        {
            "Open": [100.0, 102.0],
            "High": high,
            "Low": [99.0, 101.0],
            "Close": [103.0, 104.0],
            "Volume": [1000.0, 1100.0],
        },
        index=pd.to_datetime(dates),
    )


class FakeProvider:
    source = "Test Provider"
    license_note = "test data"

    def __init__(self, results):
        self.results = results
        self.calls = []

    def fetch_history(self, ticker, start, end):
        self.calls.append(ticker)
        result = self.results[ticker]
        if isinstance(result, Exception):
            raise result
        return result

    def fetch_quote(self, ticker):
        raise AssertionError("quote path is not used by historical sync tests")


class FakeConnection:
    def __init__(self, issuers):
        self.issuers = issuers

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        return False

    def execute(self, query, params=()):
        return self

    def fetchall(self):
        return self.issuers

    def executemany(self, query, rows):
        return None


def setup_sync(monkeypatch, issuers, results):
    provider = FakeProvider(results)
    monkeypatch.setattr(data_fetcher, "get_active_provider", lambda: provider)
    monkeypatch.setattr(
        data_fetcher,
        "get_conn",
        lambda: FakeConnection(issuers),
    )
    monkeypatch.setattr(data_fetcher, "_retry", lambda fn, **kwargs: fn())
    saved = []
    monkeypatch.setattr(
        data_fetcher,
        "save_ohlcv_rows",
        lambda ticker, rows, synced_at: saved.append(ticker),
    )
    return provider, saved


def test_sync_accounts_for_ihsg_and_individual_ticker_failures(monkeypatch):
    issuers = [
        {"ticker": "AAA", "yahoo_symbol": "AAA.JK", "trading_status": "aktif"},
        {"ticker": "BBB", "yahoo_symbol": "BBB.JK", "trading_status": "aktif"},
    ]
    provider, saved = setup_sync(
        monkeypatch,
        issuers,
        {
            "^JKSE": TimeoutError("IHSG timeout"),
            "AAA.JK": history_frame(),
            "BBB.JK": TimeoutError("ticker timeout"),
        },
    )
    log_events = []
    monkeypatch.setattr(data_fetcher, "log_event", lambda event, **fields: log_events.append((event, fields)))

    result = data_fetcher.sync_ohlcv_universe(tickers=["AAA", "BBB"], years=1)

    assert result["status"] == "partial"
    assert result["ihsg_status"] == "failed"
    assert result["ok_count"] == 1
    assert result["failed_count"] == 1
    assert result["failed_tickers"] == ["BBB"]
    assert result["failures"][0]["stage"] == "fetch"
    assert result["total_requested"] == result["ok_count"] + result["failed_count"]
    assert saved == ["AAA"]
    assert ("^JKSE" in provider.calls) and ("BBB.JK" in provider.calls)
    assert any(event == "ticker_sync_failed" and fields["ticker"] == "BBB" for event, fields in log_events)


def test_sync_rejects_inconsistent_ohlcv_without_rewriting_prices(monkeypatch):
    issuers = [{"ticker": "BAD", "yahoo_symbol": "BAD.JK", "trading_status": "aktif"}]
    _provider, saved = setup_sync(
        monkeypatch,
        issuers,
        {"^JKSE": history_frame(), "BAD.JK": history_frame(inconsistent=True)},
    )
    quality_reports = []
    monkeypatch.setattr(
        data_fetcher,
        "record_quality_check",
        lambda ticker, report: quality_reports.append((ticker, report)),
    )

    result = data_fetcher.sync_ohlcv_universe(tickers=["BAD"], years=1)

    assert result["ok_count"] == 0
    assert result["rejected_quality"] == 1
    assert result["failed_count"] == 1
    assert result["failed_tickers"] == ["BAD"]
    assert "inconsistent_ohlc" in quality_reports[-1][1].reasons
    assert saved == []


def test_extraction_preserves_duplicate_dates_and_invalid_provider_values():
    frame = history_frame(inconsistent=True)
    frame.index = pd.to_datetime(["2026-12-30", "2026-12-30"])
    frame.loc[frame.index[1], "Volume"] = -10.0

    rows = data_fetcher._extract_ticker_rows(frame, "BAD")

    assert len(rows) == 2
    assert rows[1][1] == rows[0][1]
    assert rows[1][3] == 101.0
    assert rows[1][6] == -10.0


def test_sync_marks_quality_persistence_failure_as_failed(monkeypatch):
    issuers = [{"ticker": "AAA", "yahoo_symbol": "AAA.JK", "trading_status": "aktif"}]
    _provider, saved = setup_sync(
        monkeypatch,
        issuers,
        {"^JKSE": history_frame(), "AAA.JK": history_frame()},
    )
    failures = []
    monkeypatch.setattr(
        data_fetcher,
        "record_quality_check",
        lambda ticker, report: (_ for _ in ()).throw(OSError("quality db unavailable")),
    )
    monkeypatch.setattr(
        data_fetcher,
        "log_event",
        lambda event, **fields: failures.append((event, fields)),
    )

    result = data_fetcher.sync_ohlcv_universe(tickers=["AAA"], years=1)

    assert result["ok_count"] == 0
    assert result["failed_count"] == 1
    assert result["failed_tickers"] == ["AAA"]
    assert saved == []
    assert any(event == "ticker_sync_failed" for event, _fields in failures)


def test_record_quality_check_logs_and_raises_when_persistence_fails(monkeypatch):
    monkeypatch.setattr(
        repository,
        "get_conn",
        lambda: (_ for _ in ()).throw(OSError("disk unavailable")),
    )
    events = []
    monkeypatch.setattr(data_fetcher, "log_event", lambda event, **fields: events.append((event, fields)))
    monkeypatch.setattr(quality, "log_event", lambda event, **fields: events.append((event, fields)), raising=False)
    report = quality.validate_ohlcv(history_frame(), source="Test Provider")

    with pytest.raises(OSError, match="disk unavailable"):
        quality.record_quality_check("AAA", report)

    assert events
    assert events[0][1]["ticker"] == "AAA"


def test_unconfigured_licensed_provider_selection_is_visible_as_fallback(monkeypatch):
    monkeypatch.setenv("MARKET_DATA_PROVIDER", "licensed")
    monkeypatch.delenv("LICENSED_PROVIDER_URL", raising=False)
    monkeypatch.delenv("LICENSED_PROVIDER_API_KEY", raising=False)
    events = []
    monkeypatch.setattr(data_fetcher, "log_event", lambda event, **fields: events.append((event, fields)))

    provider = data_fetcher.get_active_provider()

    assert provider.source == "Yahoo Finance"
    assert provider.requested_provider == "licensed"
    assert provider.selection_status == "fallback"
    assert events[0] == (
        "provider_fallback",
        {"requested": "licensed", "fallback": "yahoo", "level": "WARNING"},
    )
