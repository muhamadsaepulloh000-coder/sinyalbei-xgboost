"""Pipeline API schemas."""

from typing import Optional

from pydantic import BaseModel

from ...core.config import (
    DEFAULT_ALPHA,
    DEFAULT_CP_WINDOW,
    DEFAULT_HISTORY_YEARS,
    DEFAULT_HORIZON,
    DEFAULT_IF_BLOCK,
    DEFAULT_TRAIN_WINDOW,
    DEFAULT_Z_BLOCK,
)


class SyncRequest(BaseModel):
    scope: str = "all"  # "all" | "banks" | "lq45"
    years: int = DEFAULT_HISTORY_YEARS
    try_public_idx: bool = False


class TrainRequest(BaseModel):
    horizon: int = DEFAULT_HORIZON
    alpha: float = DEFAULT_ALPHA
    cp_method: str = "sliding_cp"  # "sliding_cp" | "split_cp"
    z_block: float = DEFAULT_Z_BLOCK
    if_block: float = DEFAULT_IF_BLOCK
    train_window: int = DEFAULT_TRAIN_WINDOW
    cp_window: int = DEFAULT_CP_WINDOW
    max_tickers: Optional[int] = None
