"""Settings API schemas."""

from pydantic import BaseModel, Field


class DecisionConfigRequest(BaseModel):
    config_name: str = Field(default="default", min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    min_return_base_pct: float = Field(default=1.0, ge=0.0, le=20.0)
    atr_return_multiplier: float = Field(default=0.55, ge=0.0, le=5.0)
    max_cp_width_base_pct: float = Field(default=12.0, ge=1.0, le=50.0)
    atr_width_multiplier: float = Field(default=2.2, ge=0.0, le=10.0)
    max_downside_cp_pct: float = Field(default=-3.5, ge=-50.0, le=0.0)
    min_reward_to_risk: float = Field(default=0.8, ge=0.0, le=10.0)
    min_confidence_floor: float = Field(default=0.45, ge=0.0, le=1.0)
    z_warn_threshold: float = Field(default=1.5, ge=0.5, le=10.0)
    z_block_threshold: float = Field(default=2.0, ge=0.5, le=10.0)
    iforest_warn_threshold: float = Field(default=0.50, ge=0.0, le=1.0)
    iforest_block_threshold: float = Field(default=0.65, ge=0.0, le=1.0)
    max_stale_minutes: int = Field(default=2880, ge=15, le=10080)
    stop_atr_multiplier: float = Field(default=1.5, ge=0.1, le=10.0)
    take_profit_rr_target: float = Field(default=2.0, ge=0.5, le=10.0)
