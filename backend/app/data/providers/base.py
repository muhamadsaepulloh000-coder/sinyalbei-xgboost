from abc import ABC, abstractmethod
from datetime import datetime
from typing import Dict

import pandas as pd


class MarketDataProvider(ABC):
    @abstractmethod
    def fetch_history(self, ticker: str, start: datetime, end: datetime) -> pd.DataFrame:
        raise NotImplementedError

    @abstractmethod
    def fetch_quote(self, ticker: str) -> Dict:
        raise NotImplementedError
