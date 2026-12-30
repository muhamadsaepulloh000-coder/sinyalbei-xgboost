"""SQLite storage layer for SinyalBEI real-data IDX XGBoost + CP + Anomaly pipeline."""

import json
import sqlite3
import shutil
from datetime import datetime, timezone
from contextlib import contextmanager
from pathlib import Path
from typing import Iterable, List, Dict, Optional

from ..core.config import DB_PATH
from ..db.migrations import run_migrations


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def get_conn():
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        run_migrations(conn)


def backup_db(source: Path, destination_dir: Path) -> Path:
    source = Path(source)
    destination_dir = Path(destination_dir)
    destination_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    destination = destination_dir / f"{source.stem}-{timestamp}.db"
    shutil.copy2(source, destination)
    return destination


def upsert_issuers(items: Iterable[Dict]) -> None:
    with get_conn() as conn:
        conn.executemany(
            """
            INSERT INTO issuers (ticker, yahoo_symbol, company_name, sector, is_bank, is_lq45, board, trading_status, note)
            VALUES (:ticker, :yahoo_symbol, :company_name, :sector, :is_bank, :is_lq45, :board, :trading_status, :note)
            ON CONFLICT(ticker) DO UPDATE SET
                company_name=excluded.company_name,
                sector=excluded.sector,
                is_bank=excluded.is_bank,
                is_lq45=excluded.is_lq45,
                board=excluded.board,
                trading_status=excluded.trading_status,
                note=excluded.note
            """,
            list(items),
        )


def save_ohlcv_rows(ticker: str, rows: List[tuple], synced_at: str) -> None:
    if not rows:
        return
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
        last = rows[-1]
        conn.execute(
            """
            UPDATE issuers
            SET last_synced_at=?, row_count=(SELECT COUNT(*) FROM daily_ohlcv WHERE ticker=?),
                last_close=?, last_date=?
            WHERE ticker=?
            """,
            (synced_at, ticker, last[5], last[1], ticker),
        )


def get_latest_completed_run() -> Optional[Dict]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM model_runs WHERE status='completed' ORDER BY finished_at DESC LIMIT 1"
        ).fetchone()
        if not row:
            return None
        d = dict(row)
        d["summary"] = json.loads(d["summary_json"]) if d.get("summary_json") else {}
        return d


def get_latest_sync_state() -> Optional[Dict]:
    """Return the newest persisted sync job outcome without inferring provider health."""
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT status, result_json, error, updated_at
            FROM jobs
            WHERE kind='sync'
            ORDER BY updated_at DESC
            LIMIT 1
            """
        ).fetchone()
    if not row:
        return None
    result = json.loads(row["result_json"]) if row["result_json"] else None
    return {
        "job_status": row["status"],
        "result": result,
        "error": row["error"],
        "updated_at": row["updated_at"],
    }


def get_ohlcv_df_rows(ticker: str, limit: Optional[int] = None) -> List[Dict]:
    with get_conn() as conn:
        if limit:
            rows = conn.execute(
                """
                SELECT trade_date, open_price, high_price, low_price, close_price, volume
                FROM (
                    SELECT * FROM daily_ohlcv WHERE ticker=? ORDER BY trade_date DESC LIMIT ?
                ) sub ORDER BY trade_date ASC
                """,
                (ticker, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT trade_date, open_price, high_price, low_price, close_price, volume FROM daily_ohlcv WHERE ticker=? ORDER BY trade_date ASC",
                (ticker,),
            ).fetchall()
        return [dict(r) for r in rows]
