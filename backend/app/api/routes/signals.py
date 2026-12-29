"""Signals & controlled model inference API routes."""

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from ...core.config import MODEL_DIR
from ...core.security import AuthPrincipal, audit_action, require_role
from ...data.events import MarketEvent, evaluate_event_gate, list_market_events
from ...data.repository import get_conn, get_latest_completed_run
from ...domain.decision_engine import (
    RISK_PROFILES,
    config_for_risk_mode,
    decision_context_from_signal,
    evaluate_decision,
    load_active_decision_config,
)
from ...domain.idx_rules import get_tick_size, round_to_tick
from ...ml.features import FEATURE_COLUMNS
from ...ml.predictor import predict_from_artifact
from ...ml.registry import ModelRegistry

router = APIRouter()


@router.get("/api/signals")
def list_signals(
    search: str = "",
    sector: str = "all",
    group: str = "all",  # all | bank | lq45 | nonbank
    gate: str = "all",   # all | lolos | waspada | diblokir
    risk_mode: Optional[str] = Query(default=None),
    z_block: Optional[float] = Query(default=None, ge=1.0, le=6.0),
    if_block: Optional[float] = Query(default=None, ge=0.2, le=0.99),
):
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "signals": [], "counts": {"lolos": 0, "waspada": 0, "diblokir": 0}}

    run_id = latest["run_id"]
    cfg = config_for_risk_mode(risk_mode) if (risk_mode and risk_mode.lower() in RISK_PROFILES) else load_active_decision_config()
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT s.*, i.company_name, i.sector, i.is_bank, i.is_lq45, i.board, i.trading_status, i.note,
                   i.last_date AS issuer_last_date, i.last_close AS issuer_last_close
            FROM signals s
            JOIN issuers i ON s.ticker = i.ticker
            WHERE s.run_id = ?
            ORDER BY s.pred_return_pct DESC
            """,
            (run_id,),
        ).fetchall()
        stale_tickers = [
            r["ticker"]
            for r in rows
            if r["issuer_last_date"] and str(r["issuer_last_date"]) > str(r["as_of_date"])
        ]
        prev_close_map = {}
        if stale_tickers:
            ph = ",".join("?" for _ in stale_tickers)
            recent_bars = conn.execute(
                f"""
                SELECT ticker, trade_date, close_price FROM (
                    SELECT ticker, trade_date, close_price,
                           ROW_NUMBER() OVER (PARTITION BY ticker ORDER BY trade_date DESC) AS rn
                    FROM daily_ohlcv
                    WHERE ticker IN ({ph})
                ) WHERE rn <= 2
                ORDER BY ticker, trade_date DESC
                """,
                stale_tickers,
            ).fetchall()
            grouped = {}
            for b in recent_bars:
                grouped.setdefault(b["ticker"], []).append(b)
            for tk, bars in grouped.items():
                if bars:
                    cur_b = bars[0]
                    prv_b = bars[1] if len(bars) >= 2 else cur_b
                    prev_close_map[tk] = (
                        str(cur_b["trade_date"]),
                        float(cur_b["close_price"]),
                        float(prv_b["close_price"]),
                    )

    z_thr = z_block if z_block is not None else float(latest["z_threshold"])
    if_thr = if_block if if_block is not None else float(latest["if_threshold"])
    z_warn = max(1.2, round(z_thr - 0.5, 2))
    if_warn = max(0.35, round(if_thr - 0.15, 2))

    events_by_ticker = {}
    for ev in list_market_events(limit=300):
        events_by_ticker.setdefault(ev["ticker"], []).append(
            MarketEvent(
                ticker=ev["ticker"],
                event_type=ev["event_type"],
                event_date=ev["event_date"],
                source=ev["source"],
                fetched_at=ev["fetched_at"],
                license_note=ev["license_note"],
            )
        )

    q = search.strip().lower()
    results = []
    counts = {"lolos": 0, "waspada": 0, "diblokir": 0}

    for r in rows:
        item = dict(r)
        item.pop("shap_json", None)
        item.pop("issuer_last_date", None)
        item.pop("issuer_last_close", None)
        item["model_as_of_date"] = item["as_of_date"]
        fresh_pair = prev_close_map.get(item["ticker"])
        if fresh_pair and fresh_pair[0] > str(item["as_of_date"]):
            fresh_dt, fresh_spot, fresh_prev = fresh_pair
            fresh_chg = ((fresh_spot - fresh_prev) / fresh_prev * 100.0) if fresh_prev > 0 else 0.0
            item["spot_price"] = round(fresh_spot, 2)
            item["prev_close"] = round(fresh_prev, 2)
            item["change_pct"] = round(fresh_chg, 2)
            item["as_of_date"] = fresh_dt
            item["pred_price"] = round_to_tick(fresh_spot * (1.0 + float(item["pred_return_pct"]) / 100.0))
            item["cp_lower_price"] = round_to_tick(fresh_spot * (1.0 + float(item["cp_lower_pct"]) / 100.0), "floor")
            item["cp_upper_price"] = round_to_tick(fresh_spot * (1.0 + float(item["cp_upper_pct"]) / 100.0), "ceil")
        item["tick_size"] = get_tick_size(item["spot_price"])

        active_event = evaluate_event_gate(events_by_ticker.get(item["ticker"], []), item["as_of_date"], window_days=1) == "NO_TRADE"

        decision = evaluate_decision(
            decision_context_from_signal(
                item,
                active_event=active_event,
                z_warn_threshold=z_warn,
                iforest_warn_threshold=if_warn,
                z_block_threshold=z_thr,
                iforest_block_threshold=if_thr,
                config=cfg,
            )
        )
        dyn_gate = decision.gate
        dyn_dec = decision.decision
        dyn_lbl = {
            "buy": "BUY terkendali" if decision.size_multiplier >= 1.0 else "BUY terbatas",
            "sell": "SELL / Hindari",
            "hold": "HOLD",
            "no_trade": "NO TRADE (gerbang risiko)",
        }[dyn_dec]

        item["gate_status"] = dyn_gate
        item["decision"] = dyn_dec
        item["decision_label"] = dyn_lbl
        item["decision_score"] = decision.score
        item["size_multiplier"] = decision.size_multiplier
        item["stop_loss_pct"] = decision.stop_loss_pct
        item["take_profit_pct"] = decision.take_profit_pct
        item["invalidation"] = decision.invalidation
        item["valid_until"] = decision.valid_until
        item["rationale"] = decision.rationale
        counts[dyn_gate] += 1

        if group == "bank" and not item["is_bank"]:
            continue
        if group == "lq45" and not item["is_lq45"]:
            continue
        if group == "nonbank" and item["is_bank"]:
            continue
        if sector != "all" and item["sector"] != sector:
            continue
        if gate != "all" and dyn_gate != gate:
            continue
        if q and q not in f"{item['ticker']} {item['company_name']} {item['sector']}".lower():
            continue
        results.append(item)

    sectors = sorted({r["sector"] for r in rows})
    return {
        "run_id": run_id,
        "as_of_date": latest["finished_at"],
        "thresholds": {"z_block": z_thr, "if_block": if_thr, "z_warn": z_warn, "if_warn": if_warn},
        "sectors": sectors,
        "counts": counts,
        "signals": results,
    }


@router.get("/api/models/{ticker}/infer")
def model_artifact_status(ticker: str, run_id: str, horizon: int = 5):
    try:
        return ModelRegistry(MODEL_DIR).load(ticker.upper(), run_id, horizon)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/api/models/{ticker}/infer")
def model_infer(
    ticker: str,
    run_id: str,
    horizon: int,
    features: List[List[float]],
    principal: AuthPrincipal = Depends(require_role("researcher")),
):
    try:
        record = ModelRegistry(MODEL_DIR).load(ticker.upper(), run_id, horizon)
        feat_names = record["metadata"].get("features") or (FEATURE_COLUMNS if len(features[0]) == len(FEATURE_COLUMNS) else None)
        result = predict_from_artifact(record["artifact_path"], features, feature_names=feat_names)
        audit_action("model.infer", principal.actor, f"{ticker.upper()}:{run_id}", "ok", role=principal.role)
        return {
            "ticker": ticker.upper(),
            "run_id": run_id,
            "horizon": horizon,
            "artifact_sha256": record["artifact_sha256"],
            **result,
        }
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
