from datetime import datetime
from typing import Dict

import pandas as pd
import yfinance as yf

from .base import MarketDataProvider


class YahooProvider(MarketDataProvider):
    source = "Yahoo Finance"
    license_note = "Delayed/free data; no paid Level-2 or licensed order-flow data."

    def fetch_history(self, ticker: str, start: datetime, end: datetime) -> pd.DataFrame:
        return yf.download(
            ticker,
            start=start.strftime("%Y-%m-%d"),
            end=end.strftime("%Y-%m-%d"),
            interval="1d",
            auto_adjust=False,
            progress=False,
            threads=False,
        )

    def fetch_quote(self, ticker: str) -> Dict:
        symbol = ticker if ticker.startswith("^") else f"{ticker}.JK"
        history = yf.Ticker(symbol).history(period="5d", interval="1d", auto_adjust=False)
        return {
            "ticker": ticker,
            "source": self.source,
            "license_note": self.license_note,
            "history": history,
        }
