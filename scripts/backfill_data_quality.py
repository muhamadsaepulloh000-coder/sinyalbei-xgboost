"""Backfill data_quality_checks from stored OHLCV using deterministic validation."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.data.quality import audit_all_ohlcv_quality  # noqa: E402
from app.data.repository import init_db  # noqa: E402

if __name__ == "__main__":
    init_db()
    print(audit_all_ohlcv_quality())
