"""Persistence helpers for manually entered portfolio positions."""

import math
from datetime import date, datetime, timezone
from typing import Dict, List, Optional

from .data.repository import get_conn


class UnknownTickerError(ValueError):
    """Raised when a portfolio entry references an unregistered issuer."""


def _validated_entry(ticker: str, shares: int, entry_price: float, transaction_date: str) -> Dict:
    normalized_ticker = ticker.strip().upper() if isinstance(ticker, str) else ""
    if not normalized_ticker:
        raise ValueError("Ticker is required.")
    if isinstance(shares, bool) or not isinstance(shares, int) or shares <= 0:
        raise ValueError("Shares must be a positive integer.")
    if isinstance(entry_price, bool) or not isinstance(entry_price, (int, float)):
        raise ValueError("Entry price must be a positive number.")
    if not math.isfinite(entry_price) or entry_price <= 0:
        raise ValueError("Entry price must be a positive finite number.")
    if not isinstance(transaction_date, str):
        raise ValueError("Transaction date must use YYYY-MM-DD format.")
    try:
        normalized_date = date.fromisoformat(transaction_date).isoformat()
    except ValueError as exc:
        raise ValueError("Transaction date must use YYYY-MM-DD format.") from exc
    if transaction_date != normalized_date:
        raise ValueError("Transaction date must use YYYY-MM-DD format.")
    return {
        "ticker": normalized_ticker,
        "shares": shares,
        "entry_price": float(entry_price),
        "transaction_date": normalized_date,
    }


def _entry_by_id(conn, entry_id: int) -> Optional[Dict]:
    row = conn.execute(
        "SELECT id, ticker, shares, entry_price, transaction_date, created_at "
        "FROM portfolio_entries WHERE id=?",
        (entry_id,),
    ).fetchone()
    return dict(row) if row else None


def list_entries() -> List[Dict]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, ticker, shares, entry_price, transaction_date, created_at
            FROM portfolio_entries
            ORDER BY id
            """
        ).fetchall()
        return [dict(row) for row in rows]


def create_entry(ticker: str, shares: int, entry_price: float, transaction_date: str) -> Dict:
    entry = _validated_entry(ticker, shares, entry_price, transaction_date)
    with get_conn() as conn:
        issuer = conn.execute(
            "SELECT 1 FROM issuers WHERE ticker=?",
            (entry["ticker"],),
        ).fetchone()
        if not issuer:
            raise UnknownTickerError(f"Unknown ticker: {entry['ticker']}")
        cursor = conn.execute(
            """
            INSERT INTO portfolio_entries (ticker, shares, entry_price, transaction_date, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                entry["ticker"],
                entry["shares"],
                entry["entry_price"],
                entry["transaction_date"],
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        return _entry_by_id(conn, cursor.lastrowid)


def update_entry(
    entry_id: int,
    ticker: str,
    shares: int,
    entry_price: float,
    transaction_date: str,
) -> Optional[Dict]:
    entry = _validated_entry(ticker, shares, entry_price, transaction_date)
    with get_conn() as conn:
        issuer = conn.execute(
            "SELECT 1 FROM issuers WHERE ticker=?",
            (entry["ticker"],),
        ).fetchone()
        if not issuer:
            raise UnknownTickerError(f"Unknown ticker: {entry['ticker']}")
        cursor = conn.execute(
            """
            UPDATE portfolio_entries
            SET ticker=?, shares=?, entry_price=?, transaction_date=?
            WHERE id=?
            """,
            (
                entry["ticker"],
                entry["shares"],
                entry["entry_price"],
                entry["transaction_date"],
                entry_id,
            ),
        )
        return _entry_by_id(conn, entry_id) if cursor.rowcount else None


def delete_entry(entry_id: int) -> bool:
    with get_conn() as conn:
        cursor = conn.execute("DELETE FROM portfolio_entries WHERE id=?", (entry_id,))
        return cursor.rowcount > 0
