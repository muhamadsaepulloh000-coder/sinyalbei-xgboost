"""Real causal market-context analytics computed strictly from SQLite OHLCV + IHSG (^JKSE).

Provides:
- Trend & momentum (MA20/50/200, RSI-14, ADX-14, ATR-14%, realized vol 20D, higher-high/low structure)
- Liquidity & execution friction (20D avg volume, 20D avg value IDR, tick-spread proxy)
- Index/peer relative context (RS vs IHSG 5D/20D, rolling 60D beta & correlation, tailwind/headwind)
- Multi-horizon directional consensus (XGBoost active horizon + clearly labeled trend/momentum proxies)
- Scenario & stress-test calculator (-1 ATR, -2 ATR, gap down -7% / -10%)
"""

from __future__ import annotations

import math
from typing import Dict, List

import numpy as np
import pandas as pd

from .idx_rules import get_tick_size, round_to_tick


def _compute_adx(high: pd.Series, low: pd.Series, close: pd.Series, period: int = 14) -> float:
    if len(close) < period * 2 + 2:
        return 0.0
    up_move = high.diff()
    down_move = -low.diff()
    plus_dm = up_move.where((up_move > down_move) & (up_move > 0), 0.0)
    minus_dm = down_move.where((down_move > up_move) & (down_move > 0), 0.0)
    prev_c = close.shift(1)
    tr = pd.concat([high - low, (high - prev_c).abs(), (low - prev_c).abs()], axis=1).max(axis=1)
    atr = tr.ewm(alpha=1 / period, min_periods=period, adjust=False).mean().replace(0.0, np.nan)
    plus_di = 100.0 * (plus_dm.ewm(alpha=1 / period, min_periods=period, adjust=False).mean() / atr)
    minus_di = 100.0 * (minus_dm.ewm(alpha=1 / period, min_periods=period, adjust=False).mean() / atr)
    dx = (100.0 * (plus_di - minus_di).abs() / (plus_di + minus_di).replace(0.0, np.nan)).fillna(0.0)
    adx = dx.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    val = float(adx.iloc[-1])
    return 0.0 if math.isnan(val) else round(val, 1)


def compute_market_context(
    ohlcv_rows: List[Dict],
    ihsg_rows: List[Dict],
    min_avg_value_idr: float = 5_000_000_000.0,
) -> Dict:
    """Computes full trend, liquidity, volatility, and IHSG-relative context from real OHLCV."""
    if not ohlcv_rows or len(ohlcv_rows) < 25:
        return {
            "available": False,
            "liquidity_ok": False,
            "trend_regime": "unknown",
            "market_wind": "netral",
        }

    df = pd.DataFrame(ohlcv_rows).sort_values("trade_date").reset_index(drop=True)
    close = df["close_price"].astype(float)
    high = df["high_price"].astype(float)
    low = df["low_price"].astype(float)
    vol = df["volume"].astype(float)
    spot = float(close.iloc[-1])
    tick = get_tick_size(spot)

    # Moving Averages
    ma20 = float(close.rolling(20, min_periods=20).mean().iloc[-1])
    ma50 = float(close.rolling(50, min_periods=20).mean().iloc[-1])
    ma200 = float(close.rolling(200, min_periods=50).mean().iloc[-1]) if len(close) >= 50 else ma50

    # ATR-14% & Realized Vol 20D (annualized %)
    prev_c = close.shift(1)
    tr = pd.concat([high - low, (high - prev_c).abs(), (low - prev_c).abs()], axis=1).max(axis=1)
    atr14 = float(tr.rolling(14, min_periods=10).mean().iloc[-1])
    atr14_pct = (atr14 / spot) * 100.0 if spot > 0 else 0.0

    rets = close.pct_change()
    realized_vol_20 = float(rets.rolling(20, min_periods=15).std().iloc[-1] * math.sqrt(252) * 100.0)
    if math.isnan(realized_vol_20):
        realized_vol_20 = atr14_pct * math.sqrt(252) * 0.7

    # RSI-14
    delta = close.diff()
    gain = delta.clip(lower=0.0).ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    loss = (-delta.clip(upper=0.0)).ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    rs = gain / loss.replace(0.0, np.nan)
    rsi14 = float((100.0 - 100.0 / (1.0 + rs)).fillna(50.0).iloc[-1])
    adx14 = _compute_adx(high, low, close, 14)

    # Market Structure (Higher-High / Higher-Low over last 20D vs prior 20D)
    structure = "konsolidasi"
    if len(close) >= 40:
        hi_now, lo_now = float(high.iloc[-20:].max()), float(low.iloc[-20:].min())
        hi_prev, lo_prev = float(high.iloc[-40:-20].max()), float(low.iloc[-40:-20].min())
        if hi_now > hi_prev and lo_now > lo_prev:
            structure = "higher_high_low"
        elif hi_now < hi_prev and lo_now < lo_prev:
            structure = "lower_high_low"

    # Trend Regime classification
    above_20 = spot > ma20
    above_50 = spot > ma50
    above_200 = spot > ma200
    if atr14_pct >= 3.8 or realized_vol_20 >= 48.0:
        vol_regime = "high_vol"
    elif atr14_pct <= 1.7 and realized_vol_20 <= 24.0:
        vol_regime = "calm"
    else:
        vol_regime = "normal"

    if above_20 and above_50 and (above_200 or ma20 > ma50) and adx14 >= 18:
        trend_regime = "uptrend"
    elif (not above_20) and (not above_50) and (not above_200) and adx14 >= 18:
        trend_regime = "downtrend"
    else:
        trend_regime = "sideways"

    # Liquidity & execution friction
    avg_vol_20 = float(vol.iloc[-20:].mean())
    avg_val_20_idr = float((close * vol).iloc[-20:].mean())
    spread_proxy_pct = (tick / spot) * 100.0 if spot > 0 else 0.0
    liquidity_ok = avg_val_20_idr >= min_avg_value_idr and avg_vol_20 >= 50_000.0

    # Multi-horizon directional proxy from real causal momentum
    ret_5d = float((spot / float(close.iloc[-6]) - 1.0) * 100.0) if len(close) >= 6 else 0.0
    ret_20d = float((spot / float(close.iloc[-21]) - 1.0) * 100.0) if len(close) >= 21 else 0.0

    # Relative context vs IHSG (^JKSE)
    rs_5d = 0.0
    rs_20d = 0.0
    beta_60 = 1.0
    corr_60 = 0.0
    ihsg_trend = "sideways"
    if ihsg_rows and len(ihsg_rows) >= 25:
        idf = pd.DataFrame(ihsg_rows)[["trade_date", "close_price"]].rename(columns={"close_price": "ihsg_close"})
        m = df[["trade_date", "close_price"]].merge(idf, on="trade_date", how="inner").sort_values("trade_date")
        if len(m) >= 25:
            ic = m["ihsg_close"].astype(float)
            ir = ic.pct_change()
            sr = m["close_price"].astype(float).pct_change()
            ihsg_ret_5 = float((float(ic.iloc[-1]) / float(ic.iloc[-6]) - 1.0) * 100.0) if len(ic) >= 6 else 0.0
            ihsg_ret_20 = float((float(ic.iloc[-1]) / float(ic.iloc[-21]) - 1.0) * 100.0) if len(ic) >= 21 else 0.0
            rs_5d = ret_5d - ihsg_ret_5
            rs_20d = ret_20d - ihsg_ret_20
            cov = float(sr.iloc[-60:].cov(ir.iloc[-60:]))
            var = float(ir.iloc[-60:].var())
            corr = float(sr.iloc[-60:].corr(ir.iloc[-60:]))
            if var > 1e-10 and not math.isnan(cov):
                beta_60 = max(-2.0, min(3.5, cov / var))
            if not math.isnan(corr):
                corr_60 = corr
            ihsg_ma20 = float(ic.iloc[-20:].mean())
            ihsg_ma50 = float(ic.iloc[-50:].mean()) if len(ic) >= 50 else ihsg_ma20
            if float(ic.iloc[-1]) > ihsg_ma20 and ihsg_ma20 >= ihsg_ma50:
                ihsg_trend = "uptrend"
            elif float(ic.iloc[-1]) < ihsg_ma20 and ihsg_ma20 < ihsg_ma50:
                ihsg_trend = "downtrend"

    if ihsg_trend == "uptrend" and rs_20d >= -1.0:
        market_wind = "tailwind"
    elif ihsg_trend == "downtrend" and rs_20d <= 1.0:
        market_wind = "headwind"
    else:
        market_wind = "netral"

    return {
        "available": True,
        "spot_price": spot,
        "tick_size": tick,
        "ma20": round(ma20, 2),
        "ma50": round(ma50, 2),
        "ma200": round(ma200, 2),
        "above_ma20": above_20,
        "above_ma50": above_50,
        "above_ma200": above_200,
        "rsi_14": round(rsi14, 1),
        "adx_14": adx14,
        "atr_14_idr": round(atr14, 2),
        "atr_14_pct": round(atr14_pct, 2),
        "realized_vol_20d_pct": round(realized_vol_20, 1),
        "structure": structure,
        "trend_regime": trend_regime,
        "vol_regime": vol_regime,
        "avg_vol_20_shares": round(avg_vol_20, 0),
        "avg_vol_20_lots": round(avg_vol_20 / 100.0, 0),
        "avg_value_20_idr": round(avg_val_20_idr, 0),
        "spread_proxy_pct": round(spread_proxy_pct, 3),
        "liquidity_ok": bool(liquidity_ok),
        "ret_5d_pct": round(ret_5d, 2),
        "ret_20d_pct": round(ret_20d, 2),
        "rs_vs_ihsg_5d_pct": round(rs_5d, 2),
        "rs_vs_ihsg_20d_pct": round(rs_20d, 2),
        "beta_ihsg_60d": round(beta_60, 2),
        "corr_ihsg_60d": round(corr_60, 2),
        "ihsg_trend": ihsg_trend,
        "market_wind": market_wind,
    }


def build_stress_scenarios(
    spot: float,
    atr_pct: float,
    capital_idr: float = 100_000_000.0,
    lots: int = 0,
    fallback_alloc_pct: float = 20.0,
) -> Dict:
    """Computes downside stress-test scenarios (-1 ATR, -2 ATR, Gap Down -7%, Gap Down -10%)."""
    eff_lots = lots if lots > 0 else max(1, int((capital_idr * (fallback_alloc_pct / 100.0)) // max(1.0, spot * 100.0)))
    shares = eff_lots * 100
    position_value = shares * spot

    def _row(name: str, shock_pct: float, note: str) -> Dict:
        new_price = round_to_tick(max(50.0, spot * (1.0 + shock_pct / 100.0)), "floor")
        pnl_idr = round((new_price - spot) * shares)
        port_impact_pct = round((pnl_idr / capital_idr) * 100.0, 2) if capital_idr > 0 else 0.0
        return {
            "scenario": name,
            "shock_pct": round(shock_pct, 2),
            "target_price": new_price,
            "pnl_idr": pnl_idr,
            "portfolio_impact_pct": port_impact_pct,
            "note": note,
        }

    return {
        "evaluated_lots": eff_lots,
        "used_fallback_alloc": lots <= 0,
        "position_value_idr": round(position_value),
        "scenarios": [
            _row("−1 ATR harian", -atr_pct, "Fluktuasi normal satu hari volatilitas."),
            _row("−2 ATR harian", -2.0 * atr_pct, "Tekanan jual berat / berita sektor negatif."),
            _row("Gap down −7%", -7.0, "Guncangan pembukaan pasar / risiko overnight."),
            _row("Gap down −10%", -10.0, "Skenario stres ekstrem mendekati batas koreksi harian."),
        ],
    }
