"""Adapter interface stub for licensed IDX / RTI / broker market-data providers.

Never fabricates prices or bypasses paywalls: raises ProviderUnavailableError until
LICENSED_PROVIDER_URL and LICENSED_PROVIDER_API_KEY are configured in environment.
"""

import os
from datetime import datetime
from typing import Dict

import pandas as pd

from ...core.logging_config import ProviderUnavailableError
from .base import MarketDataProvider


class LicensedIdxProvider(MarketDataProvider):
    source = "Licensed IDX / RTI / Broker Adapter"
    license_note = "Memerlukan kontrak API resmi BEI/RTI/broker (LICENSED_PROVIDER_URL & LICENSED_PROVIDER_API_KEY)."

    def __init__(self) -> None:
        self.base_url = os.getenv("LICENSED_PROVIDER_URL", "").strip()
        self.api_key = os.getenv("LICENSED_PROVIDER_API_KEY", "").strip()

    @property
    def is_configured(self) -> bool:
        return bool(self.base_url and self.api_key)

    def fetch_history(self, ticker: str, start: datetime, end: datetime) -> pd.DataFrame:
        if not self.is_configured:
            raise ProviderUnavailableError(
                "Adapter berlisensi IDX/RTI/broker belum dikonfigurasi. Gunakan YahooProvider atau isi env provider resmi."
            )
        raise ProviderUnavailableError("Implementasi HTTP adapter resmi bergantung pada spesifikasi vendor yang dilisensikan.")

    def fetch_quote(self, ticker: str) -> Dict:
        if not self.is_configured:
            raise ProviderUnavailableError(
                "Adapter berlisensi IDX/RTI/broker belum dikonfigurasi."
            )
        raise ProviderUnavailableError("Implementasi quote adapter resmi bergantung pada spesifikasi vendor yang dilisensikan.")
