from dataclasses import dataclass
from typing import Iterable


@dataclass
class MarketEvent:
    ticker: str
    event_type: str
    event_date: str
    source: str
    fetched_at: str
    license_note: str


def evaluate_event_gate(events: Iterable[MarketEvent], as_of_date: str) -> str:
    for event in events:
        if not event.source or not event.fetched_at or not event.license_note:
            return "NO_TRADE"
        if event.event_date == as_of_date:
            return "NO_TRADE"
    return "CLEAR"
