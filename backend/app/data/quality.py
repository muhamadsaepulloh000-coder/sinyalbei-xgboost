from dataclasses import dataclass, field
from typing import List

import pandas as pd


@dataclass
class DataQualityReport:
    valid: bool
    reasons: List[str] = field(default_factory=list)
    missing_bars: int = 0
    outliers: int = 0
    stale_minutes: int | None = None
    source: str = "Yahoo Finance"
    fetched_at: str | None = None
    license_note: str = "Delayed/free Yahoo Finance data; no paid Level-2 or licensed order-flow data."


def validate_ohlcv(df: pd.DataFrame) -> DataQualityReport:
    if df is None or df.empty:
        return DataQualityReport(valid=False, reasons=["missing_bars"])

    required = ["open_price", "high_price", "low_price", "close_price"]
    missing = [column for column in required if column not in df.columns]
    if missing:
        return DataQualityReport(valid=False, reasons=["missing_columns"])

    prices = df[required].apply(pd.to_numeric, errors="coerce")
    reasons: List[str] = []
    if ((prices <= 0) | prices.isna()).any().any():
        reasons.append("non_positive_ohlcv")

    inconsistent = (
        (prices["high_price"] < prices[["open_price", "low_price", "close_price"]].max(axis=1))
        | (prices["low_price"] > prices[["open_price", "high_price", "close_price"]].min(axis=1))
    )
    if inconsistent.any():
        reasons.append("inconsistent_ohlc")

    missing_bars = int(prices.isna().any(axis=1).sum())
    return DataQualityReport(
        valid=not reasons,
        reasons=reasons,
        missing_bars=missing_bars,
    )
