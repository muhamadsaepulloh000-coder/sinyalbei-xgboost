from datetime import datetime
from typing import Dict

import pandas as pd
import yfinance as yf

from ...core.logging_config import ProviderUnavailableError
from .base import MarketDataProvider


_REQUIRED_COLUMNS = ("Open", "High", "Low", "Close", "Volume")


def _yahoo_symbol(ticker: str) -> str:
    normalized = ticker.strip()
    if normalized.startswith("^") or normalized.upper().endswith(".JK"):
        return normalized
    return f"{normalized}.JK"


def _normalize_history(payload: object, ticker: str) -> pd.DataFrame:
    if not isinstance(payload, pd.DataFrame):
        raise ProviderUnavailableError(
            f"Yahoo Finance returned a non-tabular history payload for {ticker}.",
            details={"provider": "Yahoo Finance", "ticker": ticker},
        )
    if payload.empty:
        raise ProviderUnavailableError(
            f"Yahoo Finance returned empty history for {ticker}.",
            details={"provider": "Yahoo Finance", "ticker": ticker},
        )

    frame = payload.copy()
    if isinstance(frame.columns, pd.MultiIndex):
        normalized_columns = []
        for index, column in enumerate(frame.columns):
            parts = [str(part) for part in column]
            matches = [name for name in _REQUIRED_COLUMNS if name in parts]
            normalized_columns.append(matches[0] if len(matches) == 1 else f"__extra_{index}")
    else:
        normalized_columns = [str(column) for column in frame.columns]

    frame.columns = normalized_columns
    missing = [column for column in _REQUIRED_COLUMNS if column not in frame.columns]
    if missing:
        raise ProviderUnavailableError(
            f"Yahoo Finance history for {ticker} is missing required columns: {', '.join(missing)}.",
            details={"provider": "Yahoo Finance", "ticker": ticker, "missing_columns": missing},
        )
    if frame.columns.duplicated().any():
        raise ProviderUnavailableError(
            f"Yahoo Finance returned duplicate history columns for {ticker}.",
            details={"provider": "Yahoo Finance", "ticker": ticker},
        )
    return frame.loc[:, list(_REQUIRED_COLUMNS)]


class YahooProvider(MarketDataProvider):
    source = "Yahoo Finance"
    license_note = "Delayed/free data; no paid Level-2 or licensed order-flow data."

    def fetch_history(self, ticker: str, start: datetime, end: datetime) -> pd.DataFrame:
        symbol = _yahoo_symbol(ticker)
        try:
            payload = yf.download(
                symbol,
                start=start.strftime("%Y-%m-%d"),
                end=end.strftime("%Y-%m-%d"),
                interval="1d",
                auto_adjust=False,
                progress=False,
                threads=False,
                timeout=10,
            )
        except Exception as exc:
            raise ProviderUnavailableError(
                f"Yahoo Finance history request failed for {symbol}: {exc}",
                details={"provider": self.source, "ticker": symbol},
            ) from exc
        return _normalize_history(payload, symbol)

    def fetch_quote(self, ticker: str) -> Dict:
        symbol = _yahoo_symbol(ticker)
        try:
            payload = yf.Ticker(symbol).history(period="5d", interval="1d", auto_adjust=False)
        except Exception as exc:
            raise ProviderUnavailableError(
                f"Yahoo Finance quote request failed for {symbol}: {exc}",
                details={"provider": self.source, "ticker": symbol},
            ) from exc
        return {
            "ticker": ticker,
            "source": self.source,
            "license_note": self.license_note,
            "history": _normalize_history(payload, symbol),
        }
