from dataclasses import dataclass


@dataclass
class NewsItem:
    ticker: str
    headline: str
    url: str
    published_at: str
    fetched_at: str
    source: str
    license_note: str
