"""Stocks API routes enriched with market context, 3-layer decisions, stress tests, and attribution."""

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ...core.security import AuthPrincipal, enforce_rate_limit, require_role
from ...data.events import MarketEvent, evaluate_event_gate
from ...data.market_enrichment import get_market_events_for_ticker, get_news_for_ticker
from ...data.quality import compute_stale_minutes
from ...data.repository import get_conn, get_latest_completed_run, get_ohlcv_df_rows
from ...data_fetcher import fetch_latest_quote
from ...domain.decision_engine import (
    RISK_PROFILES,
    build_action_levels_idr,
    config_for_risk_mode,
    decision_context_from_signal,
    evaluate_decision,
)
from ...domain.idx_rules import get_tick_size, round_to_tick
from ...domain.market_context import build_stress_scenarios, compute_market_context
from ...domain.universe import IHSG_SYMBOL

router = APIRouter()


@router.get("/api/stocks/{ticker}")
def get_stock_detail(
    request: Request,
    ticker: str,
    bars: int = Query(default=160, ge=30, le=600),
    risk_mode: str = Query(default="konservatif"),
    capital_idr: float = Query(default=100_000_000.0, ge=1_000_000.0),
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="stocks")
    tk = ticker.upper()
    mode = risk_mode.lower() if risk_mode.lower() in RISK_PROFILES else "konservatif"
    prof = RISK_PROFILES[mode]
    cfg = config_for_risk_mode(mode)

    latest = get_latest_completed_run()
    with get_conn() as conn:
        iss = conn.execute("SELECT * FROM issuers WHERE ticker=?", (tk,)).fetchone()
        if not iss:
            raise HTTPException(status_code=404, detail=f"Emiten {tk} tidak ditemukan.")
        # Pull enough bars for MA200 / ADX / beta calculations while returning `bars` for chart
        ohlcv_full = get_ohlcv_df_rows(tk, limit=max(bars, 260))
        ohlcv = ohlcv_full[-bars:]
        ihsg_full = get_ohlcv_df_rows(IHSG_SYMBOL, limit=260)

        sig = None
        history = []
        drifts = []
        if latest:
            s_row = conn.execute(
                "SELECT * FROM signals WHERE run_id=? AND ticker=?",
                (latest["run_id"], tk),
            ).fetchone()
            if s_row:
                sig = dict(s_row)
                sig["shap"] = json.loads(sig.pop("shap_json"))
                sig["model_as_of_date"] = sig["as_of_date"]
                # Overlay newest synced OHLCV market price when daily_ohlcv is newer than frozen model run
                if ohlcv_full:
                    latest_bar = ohlcv_full[-1]
                    if str(latest_bar["trade_date"]) > str(sig["as_of_date"]):
                        prev_bar = ohlcv_full[-2] if len(ohlcv_full) >= 2 else latest_bar
                        fresh_spot = float(latest_bar["close_price"])
                        fresh_prev = float(prev_bar["close_price"])
                        fresh_chg = ((fresh_spot - fresh_prev) / fresh_prev * 100.0) if fresh_prev > 0 else 0.0
                        sig["spot_price"] = round(fresh_spot, 2)
                        sig["prev_close"] = round(fresh_prev, 2)
                        sig["change_pct"] = round(fresh_chg, 2)
                        sig["as_of_date"] = str(latest_bar["trade_date"])
                        sig["pred_price"] = round_to_tick(fresh_spot * (1.0 + float(sig["pred_return_pct"]) / 100.0))
                        sig["cp_lower_price"] = round_to_tick(fresh_spot * (1.0 + float(sig["cp_lower_pct"]) / 100.0), "floor")
                        sig["cp_upper_price"] = round_to_tick(fresh_spot * (1.0 + float(sig["cp_upper_pct"]) / 100.0), "ceil")
                sig["tick_size"] = get_tick_size(sig["spot_price"])
            h_rows = conn.execute(
                "SELECT * FROM signal_history WHERE run_id=? AND ticker=? ORDER BY trade_date DESC",
                (latest["run_id"], tk),
            ).fetchall()
            history = [dict(r) for r in h_rows]
            d_rows = conn.execute(
                "SELECT event_date, old_mean, new_mean, window_len FROM adwin_events WHERE run_id=? AND ticker=? ORDER BY event_date DESC LIMIT 12",
                (latest["run_id"], tk),
            ).fetchall()
            drifts = [dict(r) for r in d_rows]

        fund_row = conn.execute(
            "SELECT * FROM fundamental_snapshots WHERE ticker=? ORDER BY fetched_at DESC LIMIT 1",
            (tk,),
        ).fetchone()
        fundamentals = dict(fund_row) if fund_row else None

    # Compute rich real market context strictly from SQLite OHLCV + IHSG
    mctx = compute_market_context(ohlcv_full, ihsg_full, min_avg_value_idr=prof["min_avg_value_idr"])
    events = get_market_events_for_ticker(tk, limit=12)
    news = get_news_for_ticker(tk, limit=8)

    decision_detail = None
    stress_test = None
    horizon_consensus = []
    if sig:
        stale_min, _fresh = compute_stale_minutes(sig["as_of_date"])
        ev_objs = [
            MarketEvent(e["ticker"], e["event_type"], e["event_date"], e["source"], e["fetched_at"], e["license_note"])
            for e in events
        ]
        active_event = evaluate_event_gate(ev_objs, sig["as_of_date"], window_days=1) == "NO_TRADE"

        # Multi-horizon consensus: active XGBoost horizon + causal H=5 / H=20 momentum proxies (transparently labeled!)
        p_xgb = float(sig["pred_return_pct"])
        p_5 = round(float(mctx.get("ret_5d_pct", 0.0)) * 0.25, 2) if mctx.get("available") else p_xgb
        p_20 = round(float(mctx.get("ret_20d_pct", 0.0)) * 0.15, 2) if mctx.get("available") else p_xgb
        horizon_consensus = [
            {"horizon": f"H+{sig['horizon_days']} (XGBoost)", "return_pct": round(p_xgb, 2), "kind": "model"},
            {"horizon": "H+5 (Proxy tren)", "return_pct": p_5, "kind": "proxy"},
            {"horizon": "H+20 (Proxy tren)", "return_pct": p_20, "kind": "proxy"},
        ]

        sig_enriched = {**sig, "trading_status": iss["trading_status"]}
        d_ctx = decision_context_from_signal(
            sig_enriched,
            stale_minutes=stale_min or 0,
            liquidity_ok=bool(mctx.get("liquidity_ok", True)),
            drift_active=any(h.get("adwin_drift") == 1 for h in history[:2]),
            active_event=active_event,
            config=cfg,
            trend_regime=str(mctx.get("trend_regime", "sideways")),
            atr_pct_override=float(mctx.get("atr_14_pct", 0.0)) or None,
            horizon_returns=[p_xgb, p_5, p_20],
        )
        d_res = evaluate_decision(d_ctx)
        levels = build_action_levels_idr(sig["spot_price"], d_res)

        decision_detail = {
            "risk_mode": mode,
            "risk_profile": prof,
            "decision": d_res.decision,
            "gate": d_res.gate,
            "score": d_res.score,
            "score_breakdown": d_res.score_breakdown,
            "size_multiplier": d_res.size_multiplier,
            "sell_subtype": d_res.sell_subtype,
            "sell_subtype_label": d_res.sell_subtype_label,
            "layers": d_res.layers,
            "why_not_buy": d_res.why_not_buy,
            "invalidation": d_res.invalidation,
            "valid_until": d_res.valid_until,
            "rationale": d_res.rationale,
            "notification_eligible": d_res.notification_eligible,
            "action_levels": levels,
            "horizon_consensus": horizon_consensus,
            "model_version": latest["run_id"] if latest else None,
        }

        stress_test = build_stress_scenarios(
            spot=sig["spot_price"],
            atr_pct=float(mctx.get("atr_14_pct", 2.0) or 2.0),
            capital_idr=capital_idr,
            lots=0,
            fallback_alloc_pct=prof["max_exposure_pct"],
        )

    # Attach rolling MA20 volume + lagged Z-score on OHLCV bars for charting
    for i in range(len(ohlcv)):
        w_start = max(0, i - 20)
        prev_vols = [b["volume"] for b in ohlcv[w_start:i]] or [ohlcv[i]["volume"]]
        mean_v = sum(prev_vols) / len(prev_vols)
        var_v = sum((v - mean_v) ** 2 for v in prev_vols) / max(1, len(prev_vols) - 1)
        std_v = var_v ** 0.5
        ohlcv[i]["ma20_vol"] = round(mean_v, 0)
        ohlcv[i]["vol_zscore"] = round(((ohlcv[i]["volume"] - mean_v) / std_v) if std_v > 0 else 0.0, 2)

    return {
        "issuer": dict(iss),
        "signal": sig,
        "decision_detail": decision_detail,
        "market_context": mctx,
        "stress_test": stress_test,
        "fundamentals": fundamentals,
        "events": events,
        "news": news,
        "ohlcv": ohlcv,
        "signal_history": history,
        "adwin_events": drifts,
        "latest_run": latest,
    }


@router.get("/api/stocks/{ticker}/quote")
def refresh_quote(
    request: Request,
    ticker: str,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, limit_per_minute=30, key_prefix="quote")
    quote = fetch_latest_quote(ticker.upper())
    quote.setdefault("fetched_at", datetime.now(timezone.utc).isoformat())
    quote.setdefault("freshness_status", "delayed_or_eod")
    quote.setdefault(
        "license_note",
        "Yahoo Finance quotes are delayed/EOD; public display and redistribution rights are not verified.",
    )
    return quote
