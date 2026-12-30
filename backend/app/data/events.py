"""Market events calendar (earnings, RUPS, dividen, corporate action) with source attribution."""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, Iterable, List, Optional


@dataclass
class MarketEvent:
    ticker: str
    event_type: str
    event_date: str
    source: str
    fetched_at: str
    license_note: str
    description: Optional[str] = None


def evaluate_event_gate(events: Iterable[MarketEvent], as_of_date: str, window_days: int = 0) -> str:
    try:
        ref = datetime.strptime(as_of_date[:10], "%Y-%m-%d").date()
    except ValueError:
        ref = None
    for event in events:
        if not event.source or not event.fetched_at or not event.license_note:
            return "NO_TRADE"
        if window_days <= 0 or ref is None:
            if event.event_date == as_of_date:
                return "NO_TRADE"
        else:
            try:
                ev_dt = datetime.strptime(event.event_date[:10], "%Y-%m-%d").date()
                if abs((ev_dt - ref).days) <= window_days:
                    return "NO_TRADE"
            except ValueError:
                return "NO_TRADE"
    return "CLEAR"


def list_market_events(ticker: Optional[str] = None, limit: int = 100) -> List[Dict]:
    from .repository import get_conn

    with get_conn() as conn:
        if ticker:
            rows = conn.execute(
                "SELECT * FROM market_events WHERE ticker=? ORDER BY event_date DESC LIMIT ?",
                (ticker.upper(), limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM market_events ORDER BY event_date DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]


def add_market_event(event: MarketEvent) -> Dict:
    from .repository import get_conn

    if not event.source or not event.license_note:
        raise ValueError("Source dan license_note wajib diisi untuk atribusi event.")
    fetched = event.fetched_at or datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO market_events (ticker, event_type, event_date, source, fetched_at, license_note, description)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                event.ticker.upper(),
                event.event_type,
                event.event_date,
                event.source,
                fetched,
                event.license_note,
                event.description,
            ),
        )
        row = conn.execute(
            "SELECT * FROM market_events WHERE ticker=? AND event_type=? AND event_date=?",
            (event.ticker.upper(), event.event_type, event.event_date),
        ).fetchone()
        return dict(row) if row else {}
