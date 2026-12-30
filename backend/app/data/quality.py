"""OHLCV Data Contract validation, outlier checks, IDX market session, and freshness persistence."""

import json
import math
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

import pandas as pd

from ..core.logging_config import log_event

WIB = timezone(timedelta(hours=7))


@dataclass
class DataQualityReport:
    valid: bool
    reasons: List[str] = field(default_factory=list)
    missing_bars: int = 0
    outliers: int = 0
    duplicate_dates: int = 0
    latest_date: Optional[str] = None
    stale_minutes: Optional[int] = None
    freshness_status: str = "unknown"
    source: str = "Unknown source"
    fetched_at: Optional[str] = None
    license_note: str = "Provider and license details were not recorded for this quality check."


def get_idx_market_status(now_utc: Optional[datetime] = None) -> Dict:
    """Computes current IDX (BEI) regular trading session status in WIB (UTC+7)."""
    now = (now_utc or datetime.now(timezone.utc)).astimezone(WIB)
    weekday = now.weekday()  # Mon=0 .. Sun=6
    hhmm = now.hour * 60 + now.minute
    if weekday >= 5:
        return {"session": "closed_weekend", "label": "Bursa tutup (akhir pekan)", "is_open": False, "wib_time": now.strftime("%Y-%m-%d %H:%M WIB")}
    # Regular IDX Mon-Thu 09:00-12:00, 13:30-15:49 (Fri 09:00-11:30, 14:00-15:49)
    morning_end = 11 * 60 + 30 if weekday == 4 else 12 * 60
    afternoon_start = 14 * 60 if weekday == 4 else 13 * 60 + 30
    if 9 * 60 <= hhmm < morning_end:
        return {"session": "open_s1", "label": "Bursa buka (Sesi I)", "is_open": True, "wib_time": now.strftime("%Y-%m-%d %H:%M WIB")}
    if morning_end <= hhmm < afternoon_start:
        return {"session": "lunch_break", "label": "Istirahat antar-sesi", "is_open": False, "wib_time": now.strftime("%Y-%m-%d %H:%M WIB")}
    if afternoon_start <= hhmm < 15 * 60 + 50:
        return {"session": "open_s2", "label": "Bursa buka (Sesi II)", "is_open": True, "wib_time": now.strftime("%Y-%m-%d %H:%M WIB")}
    if 15 * 60 + 50 <= hhmm < 16 * 60 + 15:
        return {"session": "post_closing", "label": "Pasca-penutupan", "is_open": False, "wib_time": now.strftime("%Y-%m-%d %H:%M WIB")}
    if hhmm < 9 * 60:
        return {"session": "pre_open", "label": "Pra-pembukaan", "is_open": False, "wib_time": now.strftime("%Y-%m-%d %H:%M WIB")}
    return {"session": "closed_eod", "label": "Bursa tutup (EOD)", "is_open": False, "wib_time": now.strftime("%Y-%m-%d %H:%M WIB")}


def compute_stale_minutes(latest_trade_date: Optional[str], now_utc: Optional[datetime] = None) -> tuple[Optional[int], str]:
    if not latest_trade_date:
        return None, "missing"
    try:
        dt = datetime.strptime(latest_trade_date[:10], "%Y-%m-%d").replace(hour=16, minute=0, tzinfo=WIB)
    except ValueError:
        return None, "invalid_date"
    now = (now_utc or datetime.now(timezone.utc)).astimezone(WIB)
    age_min = max(0, int((now - dt).total_seconds() // 60))
    # Business-day aware threshold: > 4 calendar days (96h) = stale
    if age_min <= 24 * 60:
        return age_min, "fresh_eod"
    if age_min <= 96 * 60:
        return age_min, "delayed_or_weekend"
    return age_min, "stale"


def validate_ohlcv(
    df: pd.DataFrame,
    *,
    source: str = "Unknown source",
    fetched_at: Optional[str] = None,
    max_abs_daily_jump_pct: float = 35.5,
) -> DataQualityReport:
    if df is None or df.empty:
        return DataQualityReport(
            valid=False,
            reasons=["missing_bars"],
            freshness_status="missing",
            source=source,
            fetched_at=fetched_at,
        )

    required = ["open_price", "high_price", "low_price", "close_price"]
    missing = [column for column in required if column not in df.columns]
    if missing:
        return DataQualityReport(
            valid=False,
            reasons=["missing_columns"],
            freshness_status="invalid_schema",
            source=source,
            fetched_at=fetched_at,
        )

    prices = df[required].apply(pd.to_numeric, errors="coerce")
    reasons: List[str] = []
    if ((prices <= 0) | prices.isna()).any().any():
        reasons.append("non_positive_ohlcv")
    if any(not math.isfinite(float(value)) for value in prices.to_numpy().flat):
        reasons.append("non_finite_ohlcv")

    if "volume" in df.columns:
        volume = pd.to_numeric(df["volume"], errors="coerce")
        if any(not math.isfinite(float(value)) for value in volume.to_numpy()):
            reasons.append("non_finite_ohlcv")
        if (volume < 0).any():
            reasons.append("negative_volume")

    inconsistent = (
        (prices["high_price"] < prices[["open_price", "low_price", "close_price"]].max(axis=1))
        | (prices["low_price"] > prices[["open_price", "high_price", "close_price"]].min(axis=1))
    )
    if inconsistent.any():
        reasons.append("inconsistent_ohlc")

    missing_bars = int(prices.isna().any(axis=1).sum())

    # Outlier jump detection (IDX ARA max ~35% for lowest price tier)
    returns = prices["close_price"].pct_change().abs() * 100.0
    outliers = int((returns > max_abs_daily_jump_pct).sum())

    duplicate_dates = 0
    latest_date = None
    if "trade_date" in df.columns:
        duplicate_dates = int(df["trade_date"].duplicated().sum())
        if duplicate_dates > 0:
            reasons.append("duplicate_dates")
        latest_date = str(df["trade_date"].max())[:10]

    stale_minutes, freshness_status = compute_stale_minutes(latest_date)
    if freshness_status == "stale":
        reasons.append("stale_data")

    return DataQualityReport(
        valid=not reasons,
        reasons=reasons,
        missing_bars=missing_bars,
        outliers=outliers,
        duplicate_dates=duplicate_dates,
        latest_date=latest_date,
        stale_minutes=stale_minutes,
        freshness_status=freshness_status,
        source=source,
        fetched_at=fetched_at or datetime.now(timezone.utc).isoformat(),
    )


def record_quality_check(ticker: str, report: DataQualityReport) -> None:
    try:
        from ..data.repository import get_conn

        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO data_quality_checks (
                    ticker, source, valid, reasons_json, missing_bars, outliers,
                    duplicate_dates, latest_date, stale_minutes, license_note, checked_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ticker,
                    report.source,
                    int(report.valid),
                    json.dumps(report.reasons),
                    report.missing_bars,
                    report.outliers,
                    report.duplicate_dates,
                    report.latest_date,
                    report.stale_minutes,
                    report.license_note,
                    report.fetched_at or datetime.now(timezone.utc).isoformat(),
                ),
            )
    except Exception as exc:
        log_event(
            "quality_check_persist_failed",
            ticker=ticker,
            source=report.source,
            error=str(exc),
            level="ERROR",
        )
        raise


def get_quality_summary() -> Dict:
    from ..data.repository import get_conn

    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT COUNT(*) AS total,
                   SUM(CASE WHEN valid=1 THEN 1 ELSE 0 END) AS valid_count,
                   SUM(outliers) AS total_outliers,
                   MAX(checked_at) AS last_checked_at
            FROM data_quality_checks
            """
        ).fetchone()
        latest = conn.execute(
            """
            SELECT ticker, source, valid, reasons_json, latest_date, stale_minutes, checked_at
            FROM data_quality_checks
            ORDER BY checked_at DESC, id DESC
            LIMIT 1
            """
        ).fetchone()
    latest_check = None
    if latest:
        latest_check = {
            "ticker": latest["ticker"],
            "source": latest["source"],
            "valid": bool(latest["valid"]),
            "reasons": json.loads(latest["reasons_json"]),
            "latest_date": latest["latest_date"],
            "stale_minutes": latest["stale_minutes"],
            "checked_at": latest["checked_at"],
        }
    return {
        "total_checks": int(row["total"] or 0),
        "valid_checks": int(row["valid_count"] or 0),
        "total_outliers": int(row["total_outliers"] or 0),
        "last_checked_at": row["last_checked_at"],
        "latest_check": latest_check,
    }


def get_persisted_data_state(latest_trade_date: Optional[str]) -> Dict:
    """Build source, freshness, and degraded indicators only from persisted outcomes."""
    from ..data.repository import get_latest_sync_state

    stale_minutes, freshness_status = compute_stale_minutes(latest_trade_date)
    quality = get_quality_summary()
    sync = get_latest_sync_state()
    sync_result = sync.get("result") if sync else None
    latest_check = quality["latest_check"]

    if sync_result and sync_result.get("source"):
        source = sync_result["source"]
    elif latest_check:
        source = latest_check["source"]
    else:
        source = None

    if sync_result and sync_result.get("status"):
        sync_status = sync_result["status"]
    elif sync and sync["job_status"] == "running":
        sync_status = "running"
    elif sync and sync["job_status"] == "failed":
        sync_status = "failed"
    else:
        sync_status = "unknown"

    degraded = (
        freshness_status in {"missing", "stale", "invalid_date"}
        or sync_status in {"unknown", "partial", "failed"}
        or source is None
        or bool(sync_result and sync_result.get("provider_fallback"))
        or bool(latest_check and not latest_check["valid"])
    )
    return {
        "source": source,
        "latest_trade_date": latest_trade_date,
        "stale_minutes": stale_minutes,
        "freshness_status": freshness_status,
        "degraded": degraded,
        "sync_status": sync_status,
        "last_sync_at": (
            sync_result.get("synced_at") if sync_result else None
        ) or (sync.get("updated_at") if sync else None),
        "sync": {
            "job_status": sync["job_status"] if sync else "unknown",
            "status": sync_status,
            "requested_provider": sync_result.get("requested_provider") if sync_result else None,
            "provider_selection": sync_result.get("provider_selection") if sync_result else None,
            "provider_fallback": bool(sync_result and sync_result.get("provider_fallback")),
            "error": (
                sync_result.get("ihsg_error") if sync_result else None
            ) or (sync.get("error") if sync else None),
            "ihsg_status": sync_result.get("ihsg_status") if sync_result else None,
            "failed_count": sync_result.get("failed_count") if sync_result else None,
            "rejected_quality": sync_result.get("rejected_quality") if sync_result else None,
        },
        "quality": quality,
    }


def audit_all_ohlcv_quality() -> Dict:
    """Validate every issuer's stored OHLCV series and persist quality checks.

    Deterministic and offline: reads only from SQLite, never fabricates data.
    """
    from ..data.repository import get_conn, get_ohlcv_df_rows

    with get_conn() as conn:
        issuers = [r["ticker"] for r in conn.execute("SELECT ticker FROM issuers ORDER BY ticker").fetchall()]

    checked = 0
    valid = 0
    invalid = 0
    invalid_tickers: List[str] = []
    now = datetime.now(timezone.utc).isoformat()
    for ticker in issuers:
        rows = get_ohlcv_df_rows(ticker)
        df = pd.DataFrame(rows)
        rep = validate_ohlcv(
            df,
            source="Stored SQLite OHLCV (original provider unknown)",
            fetched_at=now,
        )
        record_quality_check(ticker, rep)
        checked += 1
        if rep.valid:
            valid += 1
        else:
            invalid += 1
            invalid_tickers.append(ticker)
    return {
        "checked": checked,
        "valid": valid,
        "invalid": invalid,
        "invalid_tickers": invalid_tickers,
        "recorded_at": now,
    }
