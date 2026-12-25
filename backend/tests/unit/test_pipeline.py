"""Unit & anti-leakage tests for SinyalBEI Python ML pipeline."""

import numpy as np
import pandas as pd

from app.ml.features import FEATURE_COLUMNS, build_causal_features
from app.domain.idx_rules import compute_position_size, get_tick_size, round_to_tick
from app.ml.anomaly import _classify_anomaly
from app.ml.conformal import _conformal_quantile
from app.ml.drift import ADWINDetector


def _make_sample_ohlcv(n: int = 120) -> pd.DataFrame:
    rng = np.random.default_rng(7)
    dates = pd.bdate_range("2025-01-02", periods=n).strftime("%Y-%m-%d")
    close = 5000.0 * np.cumprod(1.0 + rng.normal(0.0005, 0.015, size=n))
    return pd.DataFrame({
        "trade_date": dates,
        "open_price": close * 0.995,
        "high_price": close * 1.01,
        "low_price": close * 0.99,
        "close_price": close,
        "volume": rng.uniform(500000, 1500000, size=n),
    })


def test_zero_lookahead_leakage():
    df = _make_sample_ohlcv(120)
    ihsg = _make_sample_ohlcv(120)
    base = build_causal_features(df, ihsg, horizon=5)

    # Mutate all prices AFTER index 80 dramatically
    df_mut = df.copy()
    df_mut.loc[81:, ["open_price", "high_price", "low_price", "close_price"]] *= 2.5
    df_mut.loc[81:, "volume"] *= 10.0
    ihsg_mut = ihsg.copy()
    ihsg_mut.loc[81:, "close_price"] *= 0.4

    mut = build_causal_features(df_mut, ihsg_mut, horizon=5)

    # Every single causal feature at index <= 80 MUST be identical!
    for col in FEATURE_COLUMNS:
        s1 = base.loc[:80, col].to_numpy(dtype=float)
        s2 = mut.loc[:80, col].to_numpy(dtype=float)
        np.testing.assert_allclose(s1, s2, rtol=1e-10, atol=1e-10, equal_nan=True)


def test_idx_tick_and_lot_sizing():
    assert get_tick_size(78) == 1
    assert get_tick_size(350) == 2
    assert get_tick_size(965) == 5
    assert get_tick_size(2980) == 10
    assert get_tick_size(9875) == 25
    assert round_to_tick(9863, "floor") == 9850
    assert round_to_tick(9863, "ceil") == 9875

    blocked = compute_position_size(100_000_000, 1.5, 9875, 9575, 0.0)
    assert blocked["lots"] == 0 and blocked["blocked"] is True

    ok = compute_position_size(100_000_000, 1.5, 9875, 9575, 1.0)
    assert ok["valid"] is True and ok["lots"] > 0 and ok["max_loss_net"] <= 1_500_000


def test_adwin_detects_mean_shift():
    det = ADWINDetector(delta=0.02, max_window=120, min_subwindow=12)
    rng = np.random.default_rng(99)
    drifts = 0
    for _ in range(40):
        if det.update(float(rng.normal(1.2, 0.25))):
            drifts += 1
    for _ in range(40):
        if det.update(float(rng.normal(5.8, 0.35))):
            drifts += 1
    assert drifts >= 1, "ADWIN should detect a clear distribution shift from 1.2 to 5.8"


def test_conformal_quantile_uses_finite_sample_order_statistic():
    assert _conformal_quantile(np.array([4.0, 1.0, 2.0]), alpha=0.25) == 4.0
    assert _conformal_quantile(np.array([]), alpha=0.25) == 4.5


def test_anomaly_classifier_preserves_blocking_threshold_behavior():
    status, category, _ = _classify_anomaly(
        z_score=2.0,
        if_score=0.2,
        ret_1d=0.0,
        z_warn=1.8,
        z_block=2.0,
        if_warn=0.5,
        if_block=0.65,
    )

    assert status == "diblokir"
    assert category == "Divergensi harga-volume"
