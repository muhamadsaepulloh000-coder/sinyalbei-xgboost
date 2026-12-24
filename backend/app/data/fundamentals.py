from dataclasses import dataclass


@dataclass
class FundamentalSnapshot:
    ticker: str
    pe: float | None
    pbv: float | None
    roe: float | None
    nim: float | None
    npl: float | None
    source: str
    fetched_at: str
    license_note: str
