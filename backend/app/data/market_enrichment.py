"""Market context enrichment: corporate actions, news, and fundamentals.

All functions require explicit source attribution and license_note.
No data is fabricated — callers must provide real data from verified sources.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, List, Optional

from .events import MarketEvent, add_market_event, list_market_events
from .news import NewsItem, add_news_item, list_news_items
from .repository import get_conn


DEFAULT_LICENSE_NOTE = (
    "Data pendukung dari sumber publik. Hak display dan redistribusi belum diverifikasi. "
    "Bukan data live dari BEI/IDX resmi."
)


@dataclass
class CorporateAction:
    ticker: str
    event_type: str  # 'dividen', 'rights_issue', 'stock_split', 'rubah_nama', 'suspensi', 'delisting'
    event_date: str
    source: str
    license_note: str
    fetched_at: Optional[str] = None
    description: Optional[str] = None


def add_corporate_action(action: CorporateAction) -> Dict:
    """Record a corporate action / market event with full provenance.

    Requires source and license_note. Rejects events without attribution.
    """
    if not action.source or not action.license_note:
        raise ValueError("Source dan license_note wajib diisi untuk atribusi event korporasi.")
    # Reject fabricated/unparseable dates - only real ISO calendar dates may drive event gates.
    try:
        datetime.strptime(action.event_date, "%Y-%m-%d")
    except (TypeError, ValueError) as exc:
        raise ValueError("event_date wajib berupa tanggal ISO YYYY-MM-DD yang valid.") from exc
    evt = MarketEvent(
        ticker=action.ticker,
        event_type=action.event_type,
        event_date=action.event_date,
        source=action.source,
        fetched_at=action.fetched_at or datetime.now(timezone.utc).isoformat(),
        license_note=action.license_note,
        description=action.description,
    )
    return add_market_event(evt)


def get_market_events_for_ticker(ticker: str, limit: int = 50) -> List[Dict]:
    """Retrieve market events for a ticker, newest first."""
    return list_market_events(ticker, limit=limit)


@dataclass
class NewsItemEnriched:
    ticker: str
    headline: str
    url: str
    published_at: str
    source: str
    license_note: str
    fetched_at: Optional[str] = None


def add_news(item: NewsItemEnriched) -> Dict:
    """Record a news item with full provenance and lexicon sentiment scoring.

    Requires source, url, and license_note. Rejects items without attribution.
    """
    if not item.source or not item.url or not item.license_note:
        raise ValueError("Source, url, dan license_note wajib diisi untuk atribusi berita.")
    news = NewsItem(
        ticker=item.ticker,
        headline=item.headline,
        url=item.url,
        published_at=item.published_at,
        fetched_at=item.fetched_at or datetime.now(timezone.utc).isoformat(),
        source=item.source,
        license_note=item.license_note,
    )
    return add_news_item(news)


def get_news_for_ticker(ticker: str, limit: int = 20) -> List[Dict]:
    """Retrieve news items for a ticker, newest first."""
    return list_news_items(ticker, limit=limit)


@dataclass
class FundamentalSnapshot:
    ticker: str
    pe: Optional[float] = None
    pbv: Optional[float] = None
    roe: Optional[float] = None
    nim: Optional[float] = None
    npl: Optional[float] = None
    source: str = ""
    license_note: str = ""
    fetched_at: Optional[str] = None


def save_fundamental_snapshot(snap: FundamentalSnapshot) -> Dict:
    """Store a fundamental snapshot with full provenance.

    Requires source and license_note. Rejects snapshots without attribution.
    """
    if not snap.source or not snap.license_note:
        raise ValueError("Source dan license_note wajib diisi untuk fundamental snapshot.")
    now = snap.fetched_at or datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO fundamental_snapshots
                (ticker, pe, pbv, roe, nim, npl, source, license_note, fetched_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                snap.ticker,
                snap.pe,
                snap.pbv,
                snap.roe,
                snap.nim,
                snap.npl,
                snap.source,
                snap.license_note,
                now,
            ),
        )
        row = conn.execute(
            "SELECT * FROM fundamental_snapshots WHERE ticker=? ORDER BY fetched_at DESC LIMIT 1",
            (snap.ticker,),
        ).fetchone()
        return dict(row) if row else {}


def get_latest_fundamental(ticker: str) -> Optional[Dict]:
    """Retrieve the latest fundamental snapshot for a ticker."""
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT pe, pbv, roe, nim, npl, source, license_note, fetched_at
            FROM fundamental_snapshots
            WHERE ticker=?
            ORDER BY fetched_at DESC LIMIT 1
            """,
            (ticker,),
        ).fetchone()
        return dict(row) if row else None


def enrich_stock_detail_with_context(ticker: str, detail: Dict) -> Dict:
    """Attach market events, news, and fundamentals to a stock detail response.

    All attached data includes provenance (source, fetched_at, license_note).
    Missing data is reported as null/empty — never fabricated.
    """
    events = get_market_events_for_ticker(ticker, limit=12)
    news = get_news_for_ticker(ticker, limit=8)
    fundamentals = get_latest_fundamental(ticker)

    detail["events"] = [
        {
            "ticker": e["ticker"],
            "event_type": e["event_type"],
            "event_date": e["event_date"],
            "source": e["source"],
            "license_note": e.get("license_note", DEFAULT_LICENSE_NOTE),
            "description": e.get("description"),
        }
        for e in events
    ]
    detail["news"] = [
        {
            "headline": n["headline"],
            "url": n["url"],
            "source": n["source"],
            "published_at": n["published_at"],
            "sentiment_label": n.get("sentiment_label"),
        }
        for n in news
    ]
    if fundamentals:
        detail["fundamentals"] = {
            "pe": fundamentals["pe"],
            "pbv": fundamentals["pbv"],
            "roe": fundamentals["roe"],
            "nim": fundamentals["nim"],
            "npl": fundamentals["npl"],
            "source": fundamentals["source"],
            "fetched_at": fundamentals["fetched_at"],
        }
    else:
        detail["fundamentals"] = None

    return detail


def populate_survivorship_events() -> Dict:
    """Populate market_events from the curated universe's survivorship notes.

    Only inserts events for tickers with non-aktif trading_status that carry an
    explicit ISO date (YYYY-MM-DD) in their note. Notes without a verifiable date
    are skipped rather than assigned a fabricated date - such events must never
    trigger event gates.
    """
    from ..domain.universe import get_curated_universe

    inserted = 0
    skipped_active = 0
    skipped_no_date = 0
    skipped_existing = 0
    now = datetime.now(timezone.utc).isoformat()
    date_re = re.compile(r"^(\d{4}-\d{2}-\d{2})\b")

    for item in get_curated_universe():
        if item["trading_status"] == "aktif":
            skipped_active += 1
            continue
        note = item.get("note", "") or ""
        match = date_re.match(note.strip())
        if not match:
            skipped_no_date += 1
            continue
        event_type = "delisting" if "delisting" in item["trading_status"] else "suspensi"
        action = CorporateAction(
            ticker=item["ticker"],
            event_type=event_type,
            event_date=match.group(1),
            source="Katalog kurasi BEI (LQ45/IDX80 + seluruh bank + sampel survivorship bias)",
            license_note=(
                "Data katalog kurasi untuk transparansi survivorship bias. "
                "Bukan data live dari BEI/IDX resmi."
            ),
            fetched_at=now,
            description=note,
        )
        try:
            add_corporate_action(action)
            inserted += 1
        except Exception:
            skipped_existing += 1

    return {
        "inserted": inserted,
        "skipped": skipped_active + skipped_no_date + skipped_existing,
        "skipped_active": skipped_active,
        "skipped_no_date": skipped_no_date,
        "skipped_existing": skipped_existing,
        "source": "curated_universe",
        "note": "Event tanpa tanggal ISO yang dapat diverifikasi dilewati (tidak ada tanggal fabrikasi).",
    }
