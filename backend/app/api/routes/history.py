"""StockScope historical data endpoint.

Range-filtered OHLCV query with daily/weekly/monthly aggregation, market
insights computed from real stored bars, and data-quality provenance.
No simulated values: adjusted close is reported honestly as equal to close
until corporate-action adjustments are implemented.
"""

import json
import math
from datetime import date, datetime
from statistics import stdev
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ...core.security import AuthPrincipal, enforce_rate_limit, require_role
from ...data.repository import get_conn

router = APIRouter()

VALID_INTERVALS = ("daily", "weekly", "monthly")
TRADING_DAYS_PER_YEAR = 252


def _parse_date_param(value: str, field: str) -> date:
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail=f"Parameter '{field}' tidak valid: gunakan format YYYY-MM-DD.",
        )


def _period_key(day: date, interval: str) -> tuple:
    if interval == "weekly":
        iso = day.isocalendar()
        return (iso[0], iso[1])
    return (day.year, day.month)


def _aggregate_rows(rows: List[Dict], interval: str) -> List[Dict]:
    """Aggregate daily bars into weekly/monthly bars (open=first, close=last)."""
    if interval == "daily" or not rows:
        return rows

    grouped: Dict[tuple, Dict] = {}
    order: List[tuple] = []
    for row in rows:
        key = _period_key(row["day"], interval)
        bucket = grouped.get(key)
        if bucket is None:
            bucket = {
                "day": row["day"],
                "open": row["open"],
                "high": row["high"],
                "low": row["low"],
                "close": row["close"],
                "volume": row["volume"],
            }
            grouped[key] = bucket
            order.append(key)
        else:
            bucket["high"] = max(bucket["high"], row["high"])
            bucket["low"] = min(bucket["low"], row["low"])
            bucket["close"] = row["close"]
            bucket["volume"] += row["volume"]
    return [grouped[key] for key in order]


def _compute_insights(daily_rows: List[Dict]) -> Dict:
    closes = [row["close"] for row in daily_rows]
    volumes = [row["volume"] for row in daily_rows]
    highest_close_row = max(daily_rows, key=lambda row: row["close"]) if daily_rows else None
    lowest_close_row = min(daily_rows, key=lambda row: row["close"]) if daily_rows else None
    highest_volume_row = max(daily_rows, key=lambda row: row["volume"]) if daily_rows else None

    period_return_pct = None
    if len(closes) >= 2 and closes[0] > 0:
        period_return_pct = round((closes[-1] / closes[0] - 1.0) * 100.0, 2)

    volatility_annual_pct = None
    if len(closes) >= 3:
        returns = [
            (closes[i] / closes[i - 1] - 1.0)
            for i in range(1, len(closes))
            if closes[i - 1] > 0
        ]
        if len(returns) >= 2:
            volatility_annual_pct = round(
                stdev(returns) * math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0, 2
            )

    return {
        "highest_close": highest_close_row["close"] if highest_close_row else None,
        "highest_close_date": highest_close_row["day"].isoformat() if highest_close_row else None,
        "lowest_close": lowest_close_row["close"] if lowest_close_row else None,
        "lowest_close_date": lowest_close_row["day"].isoformat() if lowest_close_row else None,
        "average_close": round(sum(closes) / len(closes), 2) if closes else None,
        "highest_volume": highest_volume_row["volume"] if highest_volume_row else None,
        "highest_volume_date": highest_volume_row["day"].isoformat() if highest_volume_row else None,
        "average_volume": round(sum(volumes) / len(volumes)) if volumes else None,
        "total_trading_days": len(daily_rows),
        "period_return_pct": period_return_pct,
        "volatility_annual_pct": volatility_annual_pct,
    }


def _quality_status(quality_row: Optional[Dict]) -> str:
    if quality_row is None or quality_row["valid"] is None:
        return "incomplete"
    if (
        bool(quality_row["valid"])
        and (quality_row["missing_bars"] or 0) == 0
        and (quality_row["duplicate_dates"] or 0) == 0
    ):
        return "verified"
    return "warning"


@router.get("/api/stocks/{ticker}/history")
def get_stock_history(
    request: Request,
    ticker: str,
    interval: str = Query(default="daily"),
    start: Optional[str] = Query(default=None),
    end: Optional[str] = Query(default=None),
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="history")

    tk = ticker.upper().strip()
    if interval not in VALID_INTERVALS:
        raise HTTPException(
            status_code=422,
            detail=f"Interval '{interval}' tidak valid; pilih: {', '.join(VALID_INTERVALS)}.",
        )

    start_date = _parse_date_param(start, "start") if start else None
    end_date = _parse_date_param(end, "end") if end else None
    today = date.today()
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=422, detail="'start' tidak boleh setelah 'end'.")
    if start_date and start_date > today:
        raise HTTPException(status_code=422, detail="'start' tidak boleh di masa depan.")
    if end_date and end_date > today:
        raise HTTPException(status_code=422, detail="'end' tidak boleh di masa depan.")

    with get_conn() as conn:
        issuer = conn.execute("SELECT * FROM issuers WHERE ticker=?", (tk,)).fetchone()
        if not issuer:
            raise HTTPException(status_code=404, detail=f"Emiten '{tk}' tidak ditemukan di master emiten.")

        clauses = ["ticker=?"]
        params: List[object] = [tk]
        if start_date:
            clauses.append("trade_date >= ?")
            params.append(start_date.isoformat())
        if end_date:
            clauses.append("trade_date <= ?")
            params.append(end_date.isoformat())
        daily_rows = conn.execute(
            f"""
            SELECT trade_date, open_price, high_price, low_price, close_price, volume
            FROM daily_ohlcv
            WHERE {' AND '.join(clauses)}
            ORDER BY trade_date ASC
            """,
            params,
        ).fetchall()
        quality_row = conn.execute(
            """
            SELECT valid, reasons_json, missing_bars, outliers, duplicate_dates, checked_at, source
            FROM data_quality_checks
            WHERE ticker=?
            ORDER BY id DESC
            LIMIT 1
            """,
            (tk,),
        ).fetchone()

    daily_records: List[Dict] = []
    for row in daily_rows:
        daily_records.append(
            {
                "day": date.fromisoformat(str(row["trade_date"])),
                "open": float(row["open_price"]),
                "high": float(row["high_price"]),
                "low": float(row["low_price"]),
                "close": float(row["close_price"]),
                "volume": int(row["volume"]),
            }
        )

    series = _aggregate_rows(daily_records, interval)
    records: List[Dict] = []
    prev_close: Optional[float] = None
    for bar in series:
        change_pct = (
            round((bar["close"] / prev_close - 1.0) * 100.0, 2)
            if prev_close is not None and prev_close > 0
            else None
        )
        records.append(
            {
                "date": bar["day"].isoformat(),
                "open": round(bar["open"], 2),
                "high": round(bar["high"], 2),
                "low": round(bar["low"], 2),
                "close": round(bar["close"], 2),
                "adj_close": round(bar["close"], 2),
                "volume": bar["volume"],
                "change_pct": change_pct,
            }
        )
        prev_close = bar["close"]

    last_daily = daily_records[-1] if daily_records else None
    prev_daily = daily_records[-2] if len(daily_records) >= 2 else None
    quote_change_pct = (
        round((last_daily["close"] / prev_daily["close"] - 1.0) * 100.0, 2)
        if last_daily and prev_daily and prev_daily["close"] > 0
        else None
    )

    reasons: List[str] = []
    if quality_row is not None and quality_row["reasons_json"]:
        try:
            parsed_reasons = json.loads(quality_row["reasons_json"])
            if isinstance(parsed_reasons, list):
                reasons = [str(item) for item in parsed_reasons]
        except (ValueError, TypeError):
            reasons = []

    return {
        "ticker": tk,
        "yahoo_symbol": issuer["yahoo_symbol"],
        "company_name": issuer["company_name"],
        "sector": issuer["sector"],
        "exchange": "IDX",
        "currency": "IDR",
        "interval": interval,
        "start": start_date.isoformat() if start_date else None,
        "end": end_date.isoformat() if end_date else None,
        "records": records,
        "insights": _compute_insights(daily_records),
        "quality": {
            "source": quality_row["source"] if quality_row else None,
            "last_synced_at": issuer["last_synced_at"],
            "last_date": issuer["last_date"],
            "frequency": "Harian (hari bursa IDX)",
            "record_count": issuer["row_count"],
            "missing_bars": quality_row["missing_bars"] if quality_row else None,
            "duplicate_dates": quality_row["duplicate_dates"] if quality_row else None,
            "outliers": quality_row["outliers"] if quality_row else None,
            "valid": bool(quality_row["valid"]) if quality_row and quality_row["valid"] is not None else None,
            "reasons": reasons,
            "checked_at": quality_row["checked_at"] if quality_row else None,
            "adjustment_note": (
                "Adj Close sama dengan Close; penyesuaian harga aksi korporat "
                "(stock split/dividen) belum diterapkan pada histori ini."
            ),
            "status": _quality_status(quality_row),
        },
        "quote": {
            "as_of_date": last_daily["day"].isoformat() if last_daily else None,
            "price": last_daily["close"] if last_daily else None,
            "prev_close": prev_daily["close"] if prev_daily else None,
            "change_pct": quote_change_pct,
            "open": last_daily["open"] if last_daily else None,
            "day_high": last_daily["high"] if last_daily else None,
            "day_low": last_daily["low"] if last_daily else None,
            "volume": last_daily["volume"] if last_daily else None,
        },
    }
