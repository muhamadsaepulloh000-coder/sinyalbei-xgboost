"""Strictly causal (zero look-ahead) feature engineering for IDX stocks + IHSG context."""

import numpy as np
import pandas as pd
from typing import List, Tuple

FEATURE_COLUMNS: List[str] = [
    "ret_1d",
    "ret_3d",
    "ret_5d",
    "ret_10d",
    "ret_20d",
    "ma_gap_10",
    "ma_gap_20",
    "ma_gap_60",
    "rsi_14",
    "macd_hist",
    "atr_14_pct",
    "bb_width_20",
    "vol_ratio_ma20",
    "vol_zscore_20",
    "intraday_range_pct",
    "obv_slope_10",
    "ihsg_ret_5d",
    "ihsg_ret_20d",
    "ihsg_beta_60",
    "rel_strength_5d",
]

FEATURE_LABELS = {
    "ret_1d": "Return 1 hari",
    "ret_3d": "Return 3 hari",
    "ret_5d": "Momentum return 5 hari",
    "ret_10d": "Momentum return 10 hari",
    "ret_20d": "Momentum return 20 hari",
    "ma_gap_10": "Deviasi dari MA10",
    "ma_gap_20": "Deviasi dari MA20",
    "ma_gap_60": "Deviasi dari MA60",
    "rsi_14": "RSI 14 hari",
    "macd_hist": "MACD histogram (12,26,9)",
    "atr_14_pct": "ATR 14% volatilitas",
    "bb_width_20": "Lebar Bollinger Band 20H",
    "vol_ratio_ma20": "Rasio volume / MA20",
    "vol_zscore_20": "Z-score volume 20 hari",
    "intraday_range_pct": "Rentang intraday (H−L)/C",
    "obv_slope_10": "Slope OBV 10 hari",
    "ihsg_ret_5d": "Return IHSG 5 hari",
    "ihsg_ret_20d": "Return IHSG 20 hari",
    "ihsg_beta_60": "Beta terhadap IHSG 60H",
    "rel_strength_5d": "Kekuatan relatif vs IHSG 5H",
}


def build_causal_features(
    ohlcv_df: pd.DataFrame,
    ihsg_df: pd.DataFrame,
    horizon: int = 5,
) -> pd.DataFrame:
    """Computes strictly past-looking features at time t and forward target return at t+horizon.

    Guarantee: every feature column at row t depends ONLY on data with index <= t.
    Target column `target_ret` uses shift(-horizon) and is strictly NULL on the last `horizon` rows.
    """
    df = ohlcv_df.copy().sort_values("trade_date").reset_index(drop=True)
    close = df["close_price"].astype(float)
    high = df["high_price"].astype(float)
    low = df["low_price"].astype(float)
    vol = df["volume"].astype(float)

    # Returns (causal: uses past close only)
    df["ret_1d"] = close.pct_change(1) * 100.0
    df["ret_3d"] = close.pct_change(3) * 100.0
    df["ret_5d"] = close.pct_change(5) * 100.0
    df["ret_10d"] = close.pct_change(10) * 100.0
    df["ret_20d"] = close.pct_change(20) * 100.0

    # Moving average gaps
    ma10 = close.rolling(10, min_periods=10).mean()
    ma20 = close.rolling(20, min_periods=20).mean()
    ma60 = close.rolling(60, min_periods=60).mean()
    df["ma_gap_10"] = ((close - ma10) / ma10) * 100.0
    df["ma_gap_20"] = ((close - ma20) / ma20) * 100.0
    df["ma_gap_60"] = ((close - ma60) / ma60) * 100.0

    # RSI 14 (Wilder EMA)
    delta = close.diff()
    gain = delta.clip(lower=0.0).ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    loss = (-delta.clip(upper=0.0)).ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    rs = gain / loss.replace(0.0, np.nan)
    df["rsi_14"] = 100.0 - (100.0 / (1.0 + rs))
    df["rsi_14"] = df["rsi_14"].fillna(50.0)

    # MACD Histogram normalized by close price (%)
    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    macd = ema12 - ema26
    signal = macd.ewm(span=9, adjust=False).mean()
    df["macd_hist"] = ((macd - signal) / close) * 100.0

    # ATR 14%
    prev_close = close.shift(1)
    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    df["atr_14_pct"] = (tr.rolling(14, min_periods=14).mean() / close) * 100.0

    # Bollinger Band Width 20
    std20 = close.rolling(20, min_periods=20).std()
    df["bb_width_20"] = ((4.0 * std20) / ma20) * 100.0

    # Volume features (causal: rolling mean/std strictly up to t-1 so spike doesn't mask itself)
    vol_ma20 = vol.rolling(20, min_periods=20).mean()
    vol_std20 = vol.rolling(20, min_periods=20).std()
    vol_ma20_lag = vol_ma20.shift(1)
    vol_std20_lag = vol_std20.shift(1)
    df["vol_ma20"] = vol_ma20_lag.fillna(vol_ma20)
    df["log_volume"] = np.log1p(vol.clip(lower=0.0))
    df["vol_ratio_ma20"] = (vol / df["vol_ma20"].replace(0.0, np.nan)).fillna(1.0).clip(0.0, 20.0)
    # Bab 3.3.9 edge case: when 20D volume std == 0, do not divide by zero; set Z=0 and z_valid=0
    valid_std = vol_std20_lag.notna() & (vol_std20_lag > 0.0)
    df["z_valid"] = valid_std.astype(int)
    z_raw = np.where(valid_std, (vol - df["vol_ma20"]) / vol_std20_lag.replace(0.0, np.nan), 0.0)
    df["vol_zscore_20"] = pd.Series(z_raw, index=df.index).fillna(0.0).clip(-6.0, 12.0)

    df["intraday_range_pct"] = ((high - low) / close) * 100.0

    # Normalized OBV 10-day change
    obv = (np.sign(delta.fillna(0.0)) * vol).cumsum()
    df["obv_slope_10"] = ((obv - obv.shift(10)) / (vol_ma20.replace(0.0, np.nan) * 10.0)).fillna(0.0).clip(-5.0, 5.0)

    # Merge IHSG context strictly by exact trade_date (forward fill only past dates)
    if ihsg_df is not None and not ihsg_df.empty:
        idx_df = ihsg_df[["trade_date", "close_price"]].copy().sort_values("trade_date")
        idx_df["ihsg_ret_1d"] = idx_df["close_price"].pct_change(1) * 100.0
        idx_df["ihsg_ret_5d"] = idx_df["close_price"].pct_change(5) * 100.0
        idx_df["ihsg_ret_20d"] = idx_df["close_price"].pct_change(20) * 100.0
        df = df.merge(
            idx_df[["trade_date", "ihsg_ret_1d", "ihsg_ret_5d", "ihsg_ret_20d"]],
            on="trade_date",
            how="left",
        )
        df[["ihsg_ret_1d", "ihsg_ret_5d", "ihsg_ret_20d"]] = (
            df[["ihsg_ret_1d", "ihsg_ret_5d", "ihsg_ret_20d"]].ffill().fillna(0.0)
        )
    else:
        df["ihsg_ret_1d"] = 0.0
        df["ihsg_ret_5d"] = 0.0
        df["ihsg_ret_20d"] = 0.0

    cov = df["ret_1d"].rolling(60, min_periods=30).cov(df["ihsg_ret_1d"])
    var = df["ihsg_ret_1d"].rolling(60, min_periods=30).var().replace(0.0, np.nan)
    df["ihsg_beta_60"] = (cov / var).fillna(1.0).clip(-2.0, 4.0)
    df["rel_strength_5d"] = df["ret_5d"] - df["ihsg_ret_5d"]

    # Forward target (Bab 3.3.8): open_{t+1} to close_{t+h} (executable return, zero look-ahead)
    open_next = df["open_price"].astype(float).shift(-1)
    df["open_next"] = open_next
    df["target_ret_o2c"] = ((close.shift(-horizon) / open_next.replace(0.0, np.nan)) - 1.0) * 100.0
    # Close-to-close target kept as alias for legacy compatibility checks
    df["target_ret"] = ((close.shift(-horizon) / close) - 1.0) * 100.0
    df["target_date"] = df["trade_date"].shift(-horizon)
    # Corporate-action jump marker (> 40% abs raw jump suspended from labeling)
    df["is_corp_action_jump"] = (close.shift(-horizon).pct_change().abs() > 0.40).fillna(False).astype(int)

    return df


def split_feature_rows(df: pd.DataFrame) -> Tuple[pd.DataFrame, pd.DataFrame]:
    """Splits engineered frame into complete labeled historical rows and latest live row."""
    clean = df.dropna(subset=FEATURE_COLUMNS).copy()
    labeled = clean.dropna(subset=["target_ret"]).copy().reset_index(drop=True)
    latest = clean.iloc[[-1]].copy() if not clean.empty else pd.DataFrame()
    return labeled, latest
