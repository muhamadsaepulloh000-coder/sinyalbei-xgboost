"""News attribution storage & transparent Indonesian/English lexicon sentiment scoring."""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, List, Optional

POS_WORDS = {
    "laba", "tumbuh", "naik", "surplus", "dividen", "ekspansi", "rekor", "positif", "buyback",
    "profit", "growth", "beat", "upgrade", "bullish", "surge", "record", "dividend",
}
NEG_WORDS = {
    "rugi", "turun", "anjlok", "gagal", "pailit", "suspensi", "uma", "sanksi", "gugatan", "turunkan",
    "loss", "drop", "miss", "downgrade", "bearish", "default", "bankruptcy", "lawsuit", "fraud", "cut",
}
RISK_EVENT_WORDS = {"suspensi", "pailit", "gugatan", "uma", "rights issue", "stock split", "tender offer", "default", "fraud"}


@dataclass
class NewsItem:
    ticker: str
    headline: str
    url: str
    published_at: str
    fetched_at: str
    source: str
    license_note: str


def score_headline_sentiment(headline: str) -> Dict:
    """Deterministic, auditable lexicon sentiment scorer (no opaque black-box claims)."""
    text = headline.lower()
    tokens = {tok.strip(".,!?:;()[]\"'") for tok in text.split()}
    pos_hits = len(tokens & POS_WORDS)
    neg_hits = len(tokens & NEG_WORDS)
    total = pos_hits + neg_hits
    score = 0.0 if total == 0 else (pos_hits - neg_hits) / total
    label = "positif" if score > 0.2 else ("negatif" if score < -0.2 else "netral")
    event_risk = any(k in text for k in RISK_EVENT_WORDS)
    return {
        "score": round(score, 3),
        "label": label,
        "event_risk": bool(event_risk),
        "model_name": "idx-lexicon-v1",
    }


def add_news_item(item: NewsItem) -> Dict:
    from .repository import get_conn

    if not item.source or not item.url or not item.license_note:
        raise ValueError("Source, url, dan license_note wajib diisi untuk atribusi berita.")
    now = datetime.now(timezone.utc).isoformat()
    sent = score_headline_sentiment(item.headline)
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO news_items (ticker, headline, url, published_at, fetched_at, source, license_note)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (item.ticker.upper(), item.headline, item.url, item.published_at, item.fetched_at or now, item.source, item.license_note),
        )
        nid = cur.lastrowid
        conn.execute(
            """
            INSERT INTO news_sentiment_scores (news_id, ticker, score, label, event_risk, model_name, scored_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (nid, item.ticker.upper(), sent["score"], sent["label"], int(sent["event_risk"]), sent["model_name"], now),
        )
        row = conn.execute("SELECT rowid AS id, * FROM news_items WHERE rowid=?", (nid,)).fetchone()
        return {**dict(row), "sentiment": sent}


def list_news_items(ticker: Optional[str] = None, limit: int = 50) -> List[Dict]:
    from .repository import get_conn

    with get_conn() as conn:
        if ticker:
            rows = conn.execute(
                """
                SELECT n.rowid AS id, n.*, s.score AS sentiment_score, s.label AS sentiment_label, s.event_risk
                FROM news_items n
                LEFT JOIN news_sentiment_scores s ON s.news_id = n.rowid
                WHERE n.ticker = ?
                ORDER BY n.published_at DESC LIMIT ?
                """,
                (ticker.upper(), limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT n.rowid AS id, n.*, s.score AS sentiment_score, s.label AS sentiment_label, s.event_risk
                FROM news_items n
                LEFT JOIN news_sentiment_scores s ON s.news_id = n.rowid
                ORDER BY n.published_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]
