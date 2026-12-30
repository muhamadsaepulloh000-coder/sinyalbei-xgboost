from datetime import datetime, timezone

import pandas as pd
import pytest

from app.core.logging_config import ProviderUnavailableError
from app.data.providers import yahoo_provider
from app.data.providers.yahoo_provider import YahooProvider


START = datetime(2026, 1, 1, tzinfo=timezone.utc)
END = datetime(2026, 2, 1, tzinfo=timezone.utc)


def history_frame() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "Open": [100.0],
            "High": [105.0],
            "Low": [99.0],
            "Close": [103.0],
            "Volume": [1000.0],
        },
        index=pd.to_datetime(["2026-01-30"]),
    )


def test_yahoo_history_normalizes_valid_flat_payload_and_uses_jk_symbol(monkeypatch):
    calls = []
    expected = history_frame()

    def download(symbol, **kwargs):
        calls.append((symbol, kwargs))
        return expected

    monkeypatch.setattr(yahoo_provider.yf, "download", download)

    result = YahooProvider().fetch_history("BBCA", START, END)

    assert result.equals(expected)
    assert calls[0][0] == "BBCA.JK"


@pytest.mark.parametrize(
    ("ticker", "expected_symbol"),
    [("^JKSE", "^JKSE"), ("BBCA.JK", "BBCA.JK")],
)
def test_yahoo_history_preserves_index_and_already_qualified_symbols(
    monkeypatch, ticker, expected_symbol
):
    calls = []
    monkeypatch.setattr(
        yahoo_provider.yf,
        "download",
        lambda symbol, **kwargs: calls.append(symbol) or history_frame(),
    )

    YahooProvider().fetch_history(ticker, START, END)

    assert calls == [expected_symbol]


@pytest.mark.parametrize(
    "columns",
    [
        pd.MultiIndex.from_product(
            [["Open", "High", "Low", "Close", "Volume"], ["BBCA.JK"]]
        ),
        pd.MultiIndex.from_product(
            [["BBCA.JK"], ["Open", "High", "Low", "Close", "Volume"]]
        ),
    ],
)
def test_yahoo_history_normalizes_supported_multiindex_column_orders(monkeypatch, columns):
    values = [[100.0, 105.0, 99.0, 103.0, 1000.0]]
    payload = pd.DataFrame(
        [values[0] if columns[0][0] == "Open" else values[0]],
        columns=columns,
        index=pd.to_datetime(["2026-01-30"]),
    )
    monkeypatch.setattr(yahoo_provider.yf, "download", lambda *args, **kwargs: payload)

    result = YahooProvider().fetch_history("BBCA", START, END)

    assert list(result.columns) == ["Open", "High", "Low", "Close", "Volume"]


def test_yahoo_history_ignores_supported_extra_multiindex_columns(monkeypatch):
    columns = pd.MultiIndex.from_product(
        [["Open", "High", "Low", "Close", "Adj Close", "Volume"], ["BBCA.JK"]]
    )
    payload = pd.DataFrame(
        [[100.0, 105.0, 99.0, 103.0, 103.0, 1000.0]],
        columns=columns,
        index=pd.to_datetime(["2026-01-30"]),
    )
    monkeypatch.setattr(yahoo_provider.yf, "download", lambda *args, **kwargs: payload)

    result = YahooProvider().fetch_history("BBCA", START, END)

    assert list(result.columns) == ["Open", "High", "Low", "Close", "Volume"]


def test_yahoo_quote_normalizes_history_and_uses_qualified_symbol(monkeypatch):
    calls = []

    class FakeTicker:
        def __init__(self, symbol):
            calls.append(symbol)

        def history(self, **kwargs):
            return history_frame()

    monkeypatch.setattr(yahoo_provider.yf, "Ticker", FakeTicker)

    result = YahooProvider().fetch_quote("BBCA")

    assert calls == ["BBCA.JK"]
    assert result["ticker"] == "BBCA"
    assert list(result["history"].columns) == ["Open", "High", "Low", "Close", "Volume"]


def test_yahoo_history_raises_provider_error_for_empty_payload(monkeypatch):
    monkeypatch.setattr(yahoo_provider.yf, "download", lambda *args, **kwargs: pd.DataFrame())

    with pytest.raises(ProviderUnavailableError, match="empty"):
        YahooProvider().fetch_history("BBCA", START, END)


def test_yahoo_history_raises_provider_error_for_malformed_payload(monkeypatch):
    monkeypatch.setattr(
        yahoo_provider.yf,
        "download",
        lambda *args, **kwargs: pd.DataFrame({"Open": [100.0]}),
    )

    with pytest.raises(ProviderUnavailableError, match="required"):
        YahooProvider().fetch_history("BBCA", START, END)


def test_yahoo_history_wraps_provider_exception_with_symbol_context(monkeypatch):
    def fail(*args, **kwargs):
        raise TimeoutError("provider timed out")

    monkeypatch.setattr(yahoo_provider.yf, "download", fail)

    with pytest.raises(ProviderUnavailableError, match="BBCA.JK") as error:
        YahooProvider().fetch_history("BBCA", START, END)

    assert isinstance(error.value.__cause__, TimeoutError)
