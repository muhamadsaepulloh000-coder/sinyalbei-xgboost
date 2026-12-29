"""Real IDX market data ingestion via provider adapters (Yahoo Finance default + licensed adapter hook).

Includes:
- Retry with exponential backoff
- In-memory TTL cache for near-real-time quotes
- Data Contract validation & persistence into `data_quality_checks`
- Transparent source/freshness/license disclosure
"""

import math
import os
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Callable, Dict, List, Optional

import pandas as pd

from .core.config import DEFAULT_HISTORY_YEARS
from .core.logging_config import log_event
from .data.providers.licensed_adapter import LicensedIdxProvider
from .data.providers.yahoo_provider import YahooProvider
from .data.quality import record_quality_check, validate_ohlcv
from .data.repository import get_conn, save_ohlcv_rows, upsert_issuers
from .domain.universe import IHSG_SYMBOL, fetch_public_idx_directory, get_curated_universe

_cache_lock = threading.Lock()
_quote_cache: Dict[str, tuple[float, Dict]] = {}
QUOTE_CACHE_TTL_S = int(os.getenv("QUOTE_CACHE_TTL_S", "60"))


def get_active_provider():
    provider_name = os.getenv("MARKET_DATA_PROVIDER", "yahoo").strip().lower()
    if provider_name in ("licensed", "idx", "rti", "broker"):
        adapter = LicensedIdxProvider()
        if adapter.is_configured:
            return adapter
        log_event("provider_fallback", requested=provider_name, fallback="yahoo", level="WARNING")
    return YahooProvider()


def _retry(fn: Callable, retries: int = 3, base_delay: float = 0.8):
    last_exc = None
    for attempt in range(retries):
        try:
            return fn()
        except Exception as exc:
            last_exc = exc
            if attempt < retries - 1:
                time.sleep(base_delay * (2**attempt))
    raise last_exc


def ensure_universe_seeded(try_public_idx: bool = False) -> Dict:
    curated = get_curated_universe()
    upsert_issuers(curated)

    public_added = 0
    source = "Katalog kurasi bank & saham utama BEI (LQ45/IDX80 + seluruh bank BEI + sampel survivorship bias)"
    if try_public_idx:
        pub = fetch_public_idx_directory()
        if pub:
            curated_tickers = {c["ticker"] for c in curated}
            extra = [p for p in pub if p["ticker"] not in curated_tickers]
            if extra:
                upsert_issuers(extra)
                public_added = len(extra)
                source = f"Direktori publik IDX ({len(pub)} emiten) + metadata kurasi bank/LQ45"

    with get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM issuers").fetchone()[0]
        banks = conn.execute("SELECT COUNT(*) FROM issuers WHERE is_bank=1").fetchone()[0]
        lq45 = conn.execute("SELECT COUNT(*) FROM issuers WHERE is_lq45=1").fetchone()[0]
    return {"total": total, "banks": banks, "lq45": lq45, "public_added": public_added, "source": source}


def _extract_ticker_rows(df: pd.DataFrame, ticker: str) -> List[tuple]:
    rows: List[tuple] = []
    if df is None or df.empty:
        return rows
    df = df.copy()
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = [c[0] for c in df.columns]
    required = ["Open", "High", "Low", "Close", "Volume"]
    if any(col not in df.columns for col in required):
        return rows
    df = df.dropna(subset=["Open", "High", "Low", "Close"])
    seen_dates = set()
    for idx, r in df.iterrows():
        dt = pd.Timestamp(idx).strftime("%Y-%m-%d")
        if dt in seen_dates:
            continue
        seen_dates.add(dt)
        o = float(r["Open"])
        h = float(r["High"])
        l = float(r["Low"])
        c = float(r["Close"])
        v = 0.0 if pd.isna(r["Volume"]) else float(r["Volume"])
        if any(math.isnan(x) or x <= 0 for x in (o, h, l, c)):
            continue
        h = max(h, o, c)
        l = min(l, o, c)
        rows.append((ticker, dt, round(o, 2), round(h, 2), round(l, 2), round(c, 2), max(0.0, v)))
    rows.sort(key=lambda x: x[1])
    return rows


def _rows_to_quality_df(rows: List[tuple]) -> pd.DataFrame:
    return pd.DataFrame(
        rows,
        columns=["ticker", "trade_date", "open_price", "high_price", "low_price", "close_price", "volume"],
    )


def sync_ohlcv_universe(
    tickers: Optional[List[str]] = None,
    years: int = DEFAULT_HISTORY_YEARS,
    batch_size: int = 20,
    progress_cb: Optional[Callable[[str, int, int], None]] = None,
) -> Dict:
    """Downloads real historical daily OHLCV with retry, data contract validation, and SQLite persistence."""
    import yfinance as yf

    provider = get_active_provider()
    end_dt = datetime.now(timezone.utc) + timedelta(days=1)
    start_dt = end_dt - timedelta(days=int(years * 365.25))
    synced_at = datetime.now(timezone.utc).isoformat()

    ihsg_rows = 0
    if progress_cb:
        progress_cb("Mengunduh IHSG (^JKSE)...", 0, 1)
    try:
        ihsg_df = _retry(lambda: provider.fetch_history(IHSG_SYMBOL, start_dt, end_dt), retries=3)
        extracted = _extract_ticker_rows(ihsg_df, IHSG_SYMBOL)
        if extracted:
            report = validate_ohlcv(_rows_to_quality_df(extracted), source=provider.source, fetched_at=synced_at)
            record_quality_check(IHSG_SYMBOL, report)
            if report.valid:
                with get_conn() as conn:
                    conn.executemany(
                        """
                        INSERT INTO daily_ohlcv (ticker, trade_date, open_price, high_price, low_price, close_price, volume)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(ticker, trade_date) DO UPDATE SET
                            open_price=excluded.open_price,
                            high_price=excluded.high_price,
                            low_price=excluded.low_price,
                            close_price=excluded.close_price,
                            volume=excluded.volume
                        """,
                        extracted,
                    )
                ihsg_rows = len(extracted)
    except Exception as exc:
        log_event("ihsg_sync_failed", error=str(exc), level="WARNING")
        if progress_cb:
            progress_cb(f"Peringatan IHSG: {exc}", 0, 1)

    with get_conn() as conn:
        if tickers:
            ph = ",".join("?" for _ in tickers)
            issuer_rows = conn.execute(
                f"SELECT ticker, yahoo_symbol, trading_status FROM issuers WHERE ticker IN ({ph})",
                tickers,
            ).fetchall()
        else:
            issuer_rows = conn.execute(
                "SELECT ticker, yahoo_symbol, trading_status FROM issuers ORDER BY is_lq45 DESC, is_bank DESC, ticker ASC"
            ).fetchall()

    total = len(issuer_rows)
    ok_count = 0
    rejected_quality = 0
    failed: List[str] = []

    for i in range(0, total, batch_size):
        chunk = issuer_rows[i : i + batch_size]
        symbols = [r["yahoo_symbol"] for r in chunk]
        if progress_cb:
            progress_cb(f"Mengunduh batch OHLCV {i + 1}–{min(total, i + batch_size)} dari {total} emiten...", i, total)
        try:
            data = _retry(
                lambda: yf.download(
                    tickers=symbols,
                    start=start_dt.strftime("%Y-%m-%d"),
                    end=end_dt.strftime("%Y-%m-%d"),
                    interval="1d",
                    auto_adjust=False,
                    group_by="ticker",
                    progress=False,
                    threads=True,
                ),
                retries=3,
            )
            for r in chunk:
                t = r["ticker"]
                sym = r["yahoo_symbol"]
                try:
                    sub = (
                        data[sym]
                        if len(symbols) > 1 and isinstance(data.columns, pd.MultiIndex) and sym in data.columns.get_level_values(0)
                        else data if len(symbols) == 1 else pd.DataFrame()
                    )
                    extracted = _extract_ticker_rows(sub, t)
                    if not extracted:
                        failed.append(t)
                        continue
                    report = validate_ohlcv(_rows_to_quality_df(extracted), source=provider.source, fetched_at=synced_at)
                    record_quality_check(t, report)
                    if report.valid:
                        save_ohlcv_rows(t, extracted, synced_at)
                        ok_count += 1
                    else:
                        rejected_quality += 1
                        failed.append(t)
                except Exception:
                    failed.append(t)
        except Exception as exc:
            log_event("batch_sync_failed", batch_start=i, error=str(exc), level="ERROR")
            for r in chunk:
                failed.append(r["ticker"])

    log_event(
        "sync_completed",
        source=provider.source,
        ok_count=ok_count,
        rejected_quality=rejected_quality,
        failed_count=len(failed),
    )
    if progress_cb:
        progress_cb(f"Sinkronisasi selesai: {ok_count}/{total} emiten tersimpan.", total, total)

    return {
        "source": provider.source,
        "synced_at": synced_at,
        "ihsg_rows": ihsg_rows,
        "total_requested": total,
        "ok_count": ok_count,
        "rejected_quality": rejected_quality,
        "failed_count": len(failed),
        "failed_tickers": failed[:30],
    }


def fetch_latest_quote(ticker: str, use_cache: bool = True) -> Dict:
    """Fetches near-real-time / latest daily quote via provider adapter with TTL cache and retry."""
    now_mono = time.monotonic()
    if use_cache:
        with _cache_lock:
            cached = _quote_cache.get(ticker)
            if cached and (now_mono - cached[0]) < QUOTE_CACHE_TTL_S:
                return {**cached[1], "cache_hit": True}

    provider = get_active_provider()
    fetched_at = datetime.now(timezone.utc).isoformat()
    try:
        resp = _retry(lambda: provider.fetch_quote(ticker), retries=2, base_delay=0.5)
        hist = resp.get("history")
        rows = _extract_ticker_rows(hist, ticker)
        if not rows:
            return {
                "ok": False,
                "ticker": ticker,
                "source": provider.source,
                "fetched_at": fetched_at,
                "freshness_status": "missing",
                "error": "Data terbaru tidak tersedia dari provider.",
            }
        report = validate_ohlcv(_rows_to_quality_df(rows), source=provider.source, fetched_at=fetched_at)
        record_quality_check(ticker, report)
        last = rows[-1]
        prev = rows[-2] if len(rows) >= 2 else last
        chg_pct = ((last[5] - prev[5]) / prev[5] * 100.0) if prev[5] > 0 else 0.0
        if report.valid:
            if ticker.startswith("^"):
                with get_conn() as conn:
                    conn.executemany(
                        """
                        INSERT INTO daily_ohlcv (ticker, trade_date, open_price, high_price, low_price, close_price, volume)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(ticker, trade_date) DO UPDATE SET
                            open_price=excluded.open_price,
                            high_price=excluded.high_price,
                            low_price=excluded.low_price,
                            close_price=excluded.close_price,
                            volume=excluded.volume
                        """,
                        rows,
                    )
            else:
                save_ohlcv_rows(ticker, rows, fetched_at)
        result = {
            "ok": report.valid,
            "ticker": ticker,
            "date": last[1],
            "open": last[2],
            "high": last[3],
            "low": last[4],
            "price": last[5],
            "volume": last[6],
            "change_pct": round(chg_pct, 2),
            "source": provider.source,
            "fetched_at": fetched_at,
            "stale_minutes": report.stale_minutes,
            "freshness_status": report.freshness_status,
            "license_note": provider.license_note,
            "cache_hit": False,
        }
        with _cache_lock:
            _quote_cache[ticker] = (now_mono, result)
        return result
    except Exception as exc:
        log_event("quote_refresh_failed", ticker=ticker, error=str(exc), level="WARNING")
        return {
            "ok": False,
            "ticker": ticker,
            "source": provider.source,
            "fetched_at": fetched_at,
            "freshness_status": "error",
            "error": str(exc),
        }
