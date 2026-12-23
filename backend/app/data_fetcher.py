"""Real IDX market data ingestion via yfinance (daily OHLCV + near-real-time quote refresh).

Transparent data-source disclosure:
Yahoo Finance (.JK) supplies free historical daily OHLCV and ~15-min delayed quotes
for IDX tickers and IHSG (^JKSE). Paid official IDX Level-2 real-time feeds are not used.
"""

from datetime import datetime, timedelta, timezone
from typing import List, Dict, Optional, Callable
import math
import pandas as pd
import yfinance as yf

from .config import DEFAULT_HISTORY_YEARS
from .db import get_conn, upsert_issuers, save_ohlcv_rows
from .idx_universe import IHSG_SYMBOL, get_curated_universe, fetch_public_idx_directory


def ensure_universe_seeded(try_public_idx: bool = False) -> Dict:
    curated = get_curated_universe()
    upsert_issuers(curated)

    # Also ensure IHSG row exists in daily_ohlcv meta (not in tradable issuers table or marked benchmark)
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
    for idx, r in df.iterrows():
        dt = pd.Timestamp(idx).strftime("%Y-%m-%d")
        o = float(r["Open"])
        h = float(r["High"])
        l = float(r["Low"])
        c = float(r["Close"])
        v = 0.0 if pd.isna(r["Volume"]) else float(r["Volume"])
        if any(math.isnan(x) or x <= 0 for x in (o, h, l, c)):
            continue
        # Ensure OHLC consistency
        h = max(h, o, c)
        l = min(l, o, c)
        rows.append((ticker, dt, round(o, 2), round(h, 2), round(l, 2), round(c, 2), max(0.0, v)))
    return rows


def sync_ohlcv_universe(
    tickers: Optional[List[str]] = None,
    years: int = DEFAULT_HISTORY_YEARS,
    batch_size: int = 20,
    progress_cb: Optional[Callable[[str, int, int], None]] = None,
) -> Dict:
    """Downloads real historical daily OHLCV via yfinance in chunks and persists to SQLite."""
    end_dt = datetime.now(timezone.utc) + timedelta(days=1)
    start_dt = end_dt - timedelta(days=int(years * 365.25))
    synced_at = datetime.now(timezone.utc).isoformat()

    # 1. Fetch IHSG benchmark first
    ihsg_rows = 0
    if progress_cb:
        progress_cb("Mengunduh IHSG (^JKSE)...", 0, 1)
    try:
        ihsg_df = yf.download(
            IHSG_SYMBOL,
            start=start_dt.strftime("%Y-%m-%d"),
            end=end_dt.strftime("%Y-%m-%d"),
            interval="1d",
            auto_adjust=False,
            progress=False,
            threads=False,
        )
        extracted = _extract_ticker_rows(ihsg_df, IHSG_SYMBOL)
        if extracted:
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
        if progress_cb:
            progress_cb(f"Peringatan IHSG: {exc}", 0, 1)

    # 2. Fetch selected IDX tickers (default: all active issuers in DB)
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
    failed: List[str] = []

    for i in range(0, total, batch_size):
        chunk = issuer_rows[i : i + batch_size]
        symbols = [r["yahoo_symbol"] for r in chunk]
        if progress_cb:
            progress_cb(f"Mengunduh batch OHLCV {i + 1}–{min(total, i + batch_size)} dari {total} emiten...", i, total)
        try:
            data = yf.download(
                tickers=symbols,
                start=start_dt.strftime("%Y-%m-%d"),
                end=end_dt.strftime("%Y-%m-%d"),
                interval="1d",
                auto_adjust=False,
                group_by="ticker",
                progress=False,
                threads=True,
            )
            for r in chunk:
                t = r["ticker"]
                sym = r["yahoo_symbol"]
                try:
                    sub = data[sym] if len(symbols) > 1 and sym in data.columns.get_level_values(0) else data if len(symbols) == 1 else pd.DataFrame()
                    extracted = _extract_ticker_rows(sub, t)
                    if extracted:
                        save_ohlcv_rows(t, extracted, synced_at)
                        ok_count += 1
                    else:
                        failed.append(t)
                except Exception:
                    failed.append(t)
        except Exception:
            for r in chunk:
                failed.append(r["ticker"])

    if progress_cb:
        progress_cb(f"Sinkronisasi selesai: {ok_count}/{total} emiten tersimpan.", total, total)

    return {
        "synced_at": synced_at,
        "ihsg_rows": ihsg_rows,
        "total_requested": total,
        "ok_count": ok_count,
        "failed_count": len(failed),
        "failed_tickers": failed[:30],
    }


def fetch_latest_quote(ticker: str) -> Dict:
    """Fetches near-real-time / latest intraday quote via yfinance fast_info + 5d bars."""
    sym = ticker if ticker.startswith("^") else f"{ticker}.JK"
    try:
        tk = yf.Ticker(sym)
        hist = tk.history(period="5d", interval="1d", auto_adjust=False)
        rows = _extract_ticker_rows(hist, ticker)
        if not rows:
            return {"ok": False, "ticker": ticker, "error": "Data terbaru tidak tersedia dari Yahoo Finance."}
        last = rows[-1]
        prev = rows[-2] if len(rows) >= 2 else last
        chg_pct = ((last[5] - prev[5]) / prev[5] * 100.0) if prev[5] > 0 else 0.0
        if not ticker.startswith("^"):
            save_ohlcv_rows(ticker, rows, datetime.now(timezone.utc).isoformat())
        return {
            "ok": True,
            "ticker": ticker,
            "date": last[1],
            "open": last[2],
            "high": last[3],
            "low": last[4],
            "price": last[5],
            "volume": last[6],
            "change_pct": round(chg_pct, 2),
            "source": "Yahoo Finance (delay ~15 mnt jam bursa / EOD)",
        }
    except Exception as exc:
        return {"ok": False, "ticker": ticker, "error": str(exc)}
