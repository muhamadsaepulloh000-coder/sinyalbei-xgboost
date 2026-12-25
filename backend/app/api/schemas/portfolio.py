"""Portfolio API schemas."""

from datetime import date
from typing import Optional

from pydantic import BaseModel, Field, StrictInt, field_validator, model_validator


class PortfolioEntryRequest(BaseModel):
    ticker: str
    shares: Optional[StrictInt] = Field(default=None, gt=0)
    lots: Optional[StrictInt] = Field(default=None, gt=0)
    entry_price: float = Field(gt=0, allow_inf_nan=False)
    transaction_date: date

    @field_validator("ticker")
    @classmethod
    def normalize_ticker(cls, value: str) -> str:
        normalized = value.strip().upper()
        if not normalized:
            raise ValueError("Ticker is required.")
        return normalized

    @model_validator(mode="after")
    def validate_quantity_unit(self):
        if (self.shares is None) == (self.lots is None):
            raise ValueError("Provide exactly one of shares or lots.")
        return self

    def normalized_shares(self) -> int:
        if self.shares is not None:
            return self.shares
        if self.lots is None:
            raise ValueError("Provide exactly one of shares or lots.")
        return self.lots * 100
