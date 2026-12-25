"""FastAPI backend serving real IDX market data, XGBoost + CP + Volume Anomaly + ADWIN API,
and the built React + TypeScript frontend.
"""

from __future__ import annotations

import json
import threading
import os
from datetime import date, datetime, timezone
from typing import Dict, Optional, List

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StrictInt, field_validator, model_validator

from .config import (
    DEFAULT_ALPHA,
    DEFAULT_CP_WINDOW,
    DEFAULT_HISTORY_YEARS,
    DEFAULT_HORIZON,
    DEFAULT_IF_BLOCK,
    DEFAULT_TRAIN_WINDOW,
    DEFAULT_Z_BLOCK,
    FRONTEND_DIST,
)
from .data_fetcher import ensure_universe_seeded, fetch_latest_quote, sync_ohlcv_universe
from .db import get_conn, get_latest_completed_run, get_ohlcv_df_rows, init_db
from .idx_rules import compute_position_size, get_tick_size
from .idx_universe import IHSG_SYMBOL
from .models import run_walk_forward_pipeline
from .core.security import audit_action, enforce_trigger_rate_limit, require_internal_token
from .jobs.status_store import claim_job, create_job, get_job, update_job
from .ml.predictor import predict_from_artifact
from .ml.registry import ModelRegistry
from .config import MODEL_DIR
from .domain.decision_engine import decision_context_from_signal, evaluate_decision
from . import portfolio
from .portfolio import UnknownTickerError

allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
    ).split(",")
    if origin.strip()
]

app = FastAPI(
    title="SinyalBEI API",
    version="2.0.0",
    description="Real-data IDX decision-support backend using XGBoost, Conformal Prediction, Volume Anomaly Detection, and ADWIN.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Background pipeline status tracker (in-memory thread-safe)
_task_lock = threading.Lock()
_task_state: Dict = {
    "running": False,
    "kind": None,
    "message": "Siap.",
    "progress": 0,
    "total": 0,
    "last_result": None,
    "last_error": None,
    "updated_at": None,
}


def _set_task(running: bool, kind: Optional[str], message: str, progress: int = 0, total: int = 0, result=None, error=None):
    with _task_lock:
        _task_state.update({
            "running": running,
            "kind": kind,
            "message": message,
            "progress": progress,
            "total": total,
            "last_result": result,
            "last_error": error,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        })


class PortfolioEntryRequest(BaseModel):
    ticker: str
    shares: Optional[StrictInt] = Field(default=None, gt=0)
    lots: Optional[StrictInt] = Field(default=None, gt=0)
    entry_price: float = Field(gt=0, allow_inf_nan=False)
    transaction_date: date

    @field_validator("ticker")
    @classmethod
    def normalize_ticker(cls, value: str) -> str:
        normalized = value.strip().upper()
        if not normalized:
            raise ValueError("Ticker is required.")
        return normalized

    @model_validator(mode="after")
    def validate_quantity_unit(self):
        if (self.shares is None) == (self.lots is None):
            raise ValueError("Provide exactly one of shares or lots.")
        return self

    def normalized_shares(self) -> int:
        if self.shares is not None:
            return self.shares
        if self.lots is None:
            raise ValueError("Provide exactly one of shares or lots.")
        return self.lots * 100


def _portfolio_values(req: PortfolioEntryRequest) -> Dict:
    return {
        "ticker": req.ticker,
        "shares": req.normalized_shares(),
        "entry_price": req.entry_price,
        "transaction_date": req.transaction_date.isoformat(),
    }


@app.on_event("startup")
def startup():
    init_db()
    ensure_universe_seeded(try_public_idx=False)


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


class SizingRequest(BaseModel):
    capital_idr: float = 100_000_000
    max_risk_pct: float = 1.5
    entry_price: float
    stop_loss_price: float
    size_multiplier: float = 1.0


@app.get("/api/health")
def health():
    migration_version = 1
    try:
        with get_conn() as conn:
            row = conn.execute("SELECT MAX(version) AS version FROM schema_migrations").fetchone()
            migration_version = int(row["version"] or 1)
    except Exception:
        migration_version = 0
    return {
        "status": "ok",
        "time": datetime.now(timezone.utc).isoformat(),
        "database": {"migration_version": migration_version},
        "data": {
            "source": "Yahoo Finance",
            "license": "Delayed/free data; no paid Level-2 or licensed order-flow data.",
            "disclosure": "Data freshness and source limits must be shown with each decision.",
        },
    }


@app.get("/api/meta")
def get_meta():
    with get_conn() as conn:
        total_issuers = conn.execute("SELECT COUNT(*) FROM issuers").fetchone()[0]
        synced_issuers = conn.execute("SELECT COUNT(*) FROM issuers WHERE row_count > 0").fetchone()[0]
        total_banks = conn.execute("SELECT COUNT(*) FROM issuers WHERE is_bank=1").fetchone()[0]
        synced_banks = conn.execute("SELECT COUNT(*) FROM issuers WHERE is_bank=1 AND row_count > 0").fetchone()[0]
        total_lq45 = conn.execute("SELECT COUNT(*) FROM issuers WHERE is_lq45=1").fetchone()[0]
        survivorship_rows = conn.execute(
            "SELECT ticker, company_name, trading_status, note FROM issuers WHERE trading_status != 'aktif'"
        ).fetchall()
        ihsg_last = conn.execute(
            "SELECT trade_date, close_price FROM daily_ohlcv WHERE ticker=? ORDER BY trade_date DESC LIMIT 2",
            (IHSG_SYMBOL,),
        ).fetchall()
        total_bars = conn.execute("SELECT COUNT(*) FROM daily_ohlcv").fetchone()[0]

    ihsg_info = None
    if ihsg_last:
        cur = ihsg_last[0]
        prev = ihsg_last[1] if len(ihsg_last) > 1 else cur
        chg = ((cur["close_price"] - prev["close_price"]) / prev["close_price"] * 100.0) if prev["close_price"] else 0.0
        ihsg_info = {"date": cur["trade_date"], "close": round(cur["close_price"], 2), "change_pct": round(chg, 2)}

    latest_run = get_latest_completed_run()
    with _task_lock:
        task = dict(_task_state)

    return {
        "universe": {
            "total_issuers": total_issuers,
            "synced_issuers": synced_issuers,
            "total_banks": total_banks,
            "synced_banks": synced_banks,
            "total_lq45": total_lq45,
            "total_ohlcv_rows": total_bars,
            "survivorship_audit": [dict(r) for r in survivorship_rows],
        },
        "ihsg": ihsg_info,
        "latest_run": latest_run,
        "task": task,
        "data": {
            "source": "Yahoo Finance",
            "license": "Delayed/free data; no paid Level-2 or licensed order-flow data.",
            "freshness": "Validate latest trade_date before using a signal.",
        },
        "disclaimer": (
            "Sistem bersifat riset akademis dan pendukung keputusan (decision-support), bukan penasihat investasi "
            "dan tidak mengeksekusi order otomatis. Data bersumber dari Yahoo Finance (.JK, delay ~15 menit / EOD harian)."
        ),
    }


@app.get("/api/signals")
def list_signals(
    search: str = "",
    sector: str = "all",
    group: str = "all",  # all | bank | lq45 | nonbank
    gate: str = "all",   # all | lolos | waspada | diblokir
    z_block: Optional[float] = Query(default=None, ge=1.0, le=6.0),
    if_block: Optional[float] = Query(default=None, ge=0.2, le=0.99),
):
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "signals": [], "counts": {"lolos": 0, "waspada": 0, "diblokir": 0}}

    run_id = latest["run_id"]
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT s.*, i.company_name, i.sector, i.is_bank, i.is_lq45, i.board, i.trading_status, i.note
            FROM signals s
            JOIN issuers i ON s.ticker = i.ticker
            WHERE s.run_id = ?
            ORDER BY s.pred_return_pct DESC
            """,
            (run_id,),
        ).fetchall()

    z_thr = z_block if z_block is not None else float(latest["z_threshold"])
    if_thr = if_block if if_block is not None else float(latest["if_threshold"])
    z_warn = max(1.2, round(z_thr - 0.5, 2))
    if_warn = max(0.35, round(if_thr - 0.15, 2))

    q = search.strip().lower()
    results = []
    counts = {"lolos": 0, "waspada": 0, "diblokir": 0}

    for r in rows:
        item = dict(r)
        item.pop("shap_json", None)
        item["tick_size"] = get_tick_size(item["spot_price"])

        # Dynamic live threshold re-evaluation so sliders update instantly!
        az = abs(item["vol_zscore_20"])
        ifs = item["iforest_score"]
        if item["trading_status"] != "aktif" or az >= z_thr or ifs >= if_thr:
            dyn_gate = "diblokir"
            dyn_dec = "no_trade"
            dyn_lbl = "NO TRADE (anomali)" if item["trading_status"] == "aktif" else "NO TRADE (status)"
        elif az >= z_warn or ifs >= if_warn or item["cp_width_pct"] > 14.0:
            dyn_gate = "waspada"
            dyn_dec = "buy" if (item["pred_return_pct"] >= 1.2 and item["cp_lower_pct"] >= -5.5) else item["decision"]
            dyn_lbl = "BUY terbatas" if dyn_dec == "buy" else ("SELL / Hindari" if item["pred_return_pct"] <= -1.2 else "HOLD")
        else:
            dyn_gate = "lolos"
            if item["pred_return_pct"] >= 1.2 and item["cp_lower_pct"] >= -5.5:
                dyn_dec, dyn_lbl = "buy", "BUY terkendali"
            elif item["pred_return_pct"] <= -1.2 and item["cp_upper_pct"] <= 2.5:
                dyn_dec, dyn_lbl = "sell", "SELL / Hindari"
            else:
                dyn_dec, dyn_lbl = "hold", "HOLD"

        decision = evaluate_decision(
            decision_context_from_signal(
                item,
                z_warn_threshold=z_warn,
                iforest_warn_threshold=if_warn,
                z_block_threshold=z_thr,
                iforest_block_threshold=if_thr,
            )
        )
        dyn_gate = decision.gate
        dyn_dec = decision.decision
        dyn_lbl = {
            "buy": "BUY terkendali",
            "sell": "SELL / Hindari",
            "hold": "HOLD",
            "no_trade": "NO TRADE (gerbang risiko)",
        }[dyn_dec]

        item["gate_status"] = dyn_gate
        item["decision"] = dyn_dec
        item["decision_label"] = dyn_lbl
        item["decision_score"] = decision.score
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


@app.get("/api/stocks/{ticker}")
def get_stock_detail(ticker: str, bars: int = Query(default=120, ge=30, le=600)):
    tk = ticker.upper()
    latest = get_latest_completed_run()
    with get_conn() as conn:
        iss = conn.execute("SELECT * FROM issuers WHERE ticker=?", (tk,)).fetchone()
        if not iss:
            raise HTTPException(status_code=404, detail=f"Emiten {tk} tidak ditemukan.")
        ohlcv = get_ohlcv_df_rows(tk, limit=bars)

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
        "ohlcv": ohlcv,
        "signal_history": history,
        "adwin_events": drifts,
        "latest_run": latest,
    }


@app.get("/api/stocks/{ticker}/quote")
def refresh_quote(ticker: str):
    quote = fetch_latest_quote(ticker.upper())
    quote.setdefault("fetched_at", datetime.now(timezone.utc).isoformat())
    quote.setdefault("freshness_status", "delayed_or_eod")
    quote.setdefault(
        "license_note",
        "Yahoo Finance quotes are delayed/EOD; public display and redistribution rights are not verified.",
    )
    return quote


@app.get("/api/portfolio")
def get_portfolio():
    entries = portfolio.list_entries()
    grouped: Dict[str, Dict] = {}
    for entry in entries:
        position = grouped.setdefault(
            entry["ticker"],
            {"ticker": entry["ticker"], "shares": 0, "cost_basis": 0.0, "entries_count": 0},
        )
        position["shares"] += entry["shares"]
        position["cost_basis"] += entry["shares"] * entry["entry_price"]
        position["entries_count"] += 1

    positions = []
    for position in grouped.values():
        position["average_entry_price"] = position["cost_basis"] / position["shares"]
        positions.append(position)
    positions.sort(key=lambda position: position["ticker"])
    return {"entries": entries, "positions": positions}


@app.post("/api/portfolio/entries", status_code=201)
def create_portfolio_entry(req: PortfolioEntryRequest):
    try:
        return portfolio.create_entry(**_portfolio_values(req))
    except UnknownTickerError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.put("/api/portfolio/entries/{entry_id}")
def update_portfolio_entry(entry_id: int, req: PortfolioEntryRequest):
    try:
        entry = portfolio.update_entry(entry_id, **_portfolio_values(req))
    except UnknownTickerError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if entry is None:
        raise HTTPException(status_code=404, detail="Portfolio entry not found.")
    return entry


@app.delete("/api/portfolio/entries/{entry_id}")
def delete_portfolio_entry(entry_id: int):
    if not portfolio.delete_entry(entry_id):
        raise HTTPException(status_code=404, detail="Portfolio entry not found.")
    return {"deleted": True}


@app.post("/api/position-size")
def position_size(req: SizingRequest):
    return compute_position_size(
        capital_idr=req.capital_idr,
        max_risk_pct=req.max_risk_pct,
        entry_price=req.entry_price,
        stop_loss_price=req.stop_loss_price,
        size_multiplier=req.size_multiplier,
    )


@app.get("/api/calibration")
def get_calibration():
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "points": [], "residuals": [], "adwin_events": [], "summary": {}}
    run_id = latest["run_id"]
    with get_conn() as conn:
        pts = [dict(r) for r in conn.execute("SELECT * FROM calibration_points WHERE run_id=? ORDER BY alpha ASC", (run_id,)).fetchall()]
        res = [r["abs_err_pct"] for r in conn.execute("SELECT abs_err_pct FROM nonconformity_residuals WHERE run_id=?", (run_id,)).fetchall()]
        drifts = [dict(r) for r in conn.execute("SELECT ticker, event_date, old_mean, new_mean, window_len FROM adwin_events WHERE run_id=? ORDER BY event_date DESC LIMIT 40", (run_id,)).fetchall()]
    return {
        "run_id": run_id,
        "cp_method": latest["cp_method"],
        "alpha": latest["alpha"],
        "summary": latest["summary"],
        "points": pts,
        "residuals": res,
        "adwin_events": drifts,
    }


@app.get("/api/anomalies")
def get_anomalies(
    z_block: Optional[float] = Query(default=None, ge=1.0, le=6.0),
    if_block: Optional[float] = Query(default=None, ge=0.2, le=0.99),
):
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "events": [], "thresholds": {}}
    z_thr = z_block if z_block is not None else float(latest["z_threshold"])
    if_thr = if_block if if_block is not None else float(latest["if_threshold"])
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT s.ticker, i.company_name, i.is_bank, i.sector, s.as_of_date, s.vol_ratio_ma20,
                   s.vol_zscore_20, s.iforest_score, s.change_pct, s.anomaly_type, s.rationale, s.pred_return_pct
            FROM signals s
            JOIN issuers i ON s.ticker = i.ticker
            WHERE s.run_id=?
            ORDER BY ABS(s.vol_zscore_20) DESC
            """,
            (latest["run_id"],),
        ).fetchall()
    return {
        "run_id": latest["run_id"],
        "thresholds": {"z_block": z_thr, "if_block": if_thr, "z_warn": max(1.2, round(z_thr - 0.5, 2))},
        "events": [dict(r) for r in rows],
    }


@app.get("/api/ablation")
def get_ablation():
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "metrics": [], "series": [], "trades": []}
    run_id = latest["run_id"]
    with get_conn() as conn:
        metrics = [dict(r) for r in conn.execute("SELECT * FROM ablation_metrics WHERE run_id=? AND scope='PORTFOLIO'", (run_id,)).fetchall()]
        series = [dict(r) for r in conn.execute("SELECT * FROM backtest_series WHERE run_id=? ORDER BY trade_date ASC", (run_id,)).fetchall()]
        trades = [dict(r) for r in conn.execute("SELECT ticker, entry_date, exit_date, entry_price, exit_price, gross_ret_pct, net_ret_pct, exit_reason, vol_zscore FROM backtest_trades WHERE run_id=? ORDER BY entry_date DESC", (run_id,)).fetchall()]
    return {"run_id": run_id, "summary": latest["summary"], "metrics": metrics, "series": series, "trades": trades}


@app.get("/api/pipeline/status")
def pipeline_status():
    with _task_lock:
        return dict(_task_state)


@app.get("/api/jobs/{job_id}")
def pipeline_job(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    return job


@app.post("/api/pipeline/sync")
def trigger_sync(
    req: SyncRequest,
    request: Request,
    _token: str = Depends(require_internal_token),
):
    enforce_trigger_rate_limit(request)
    audit_action("pipeline.sync", "internal-api", req.scope, "started")
    with _task_lock:
        if _task_state["running"]:
            raise HTTPException(status_code=409, detail="Pipeline sedang berjalan.")
    idempotency_key = f"sync:{req.scope}:{req.years}:{req.try_public_idx}"
    job = create_job("sync", req.model_dump(), idempotency_key)
    if job["status"] not in ("queued",):
        return {"started": False, "job_id": job["job_id"], "status": job["status"]}

    def _worker():
        try:
            claim_job(job["job_id"])
            _set_task(True, "sync", "Menyiapkan katalog emiten BEI...", 0, 1)
            update_job(job["job_id"], status="running", progress=0, total=1)
            ensure_universe_seeded(try_public_idx=req.try_public_idx)
            with get_conn() as conn:
                if req.scope == "banks":
                    tks = [r["ticker"] for r in conn.execute("SELECT ticker FROM issuers WHERE is_bank=1").fetchall()]
                elif req.scope == "lq45":
                    tks = [r["ticker"] for r in conn.execute("SELECT ticker FROM issuers WHERE is_lq45=1").fetchall()]
                else:
                    tks = None
            res = sync_ohlcv_universe(
                tickers=tks,
                years=req.years,
                progress_cb=lambda m, p, tot: (
                    _set_task(True, "sync", m, p, tot),
                    update_job(job["job_id"], status="running", progress=p, total=tot),
                ),
            )
            _set_task(False, "sync", f"Sinkronisasi selesai: {res['ok_count']}/{res['total_requested']} emiten.", res["total_requested"], res["total_requested"], result=res)
            update_job(job["job_id"], status="completed", progress=res["total_requested"], total=res["total_requested"], result=res)
        except Exception as exc:
            _set_task(False, "sync", f"Gagal sinkronisasi: {exc}", error=str(exc))
            update_job(job["job_id"], status="failed", error=str(exc))

    threading.Thread(target=_worker, daemon=True).start()
    return {"started": True, "kind": "sync", "job_id": job["job_id"]}


@app.post("/api/pipeline/train")
def trigger_train(
    req: TrainRequest,
    request: Request,
    _token: str = Depends(require_internal_token),
):
    enforce_trigger_rate_limit(request)
    audit_action("pipeline.train", "internal-api", str(req.horizon), "started")
    with _task_lock:
        if _task_state["running"]:
            raise HTTPException(status_code=409, detail="Pipeline sedang berjalan.")
    idempotency_key = (
        f"train:{req.horizon}:{req.alpha}:{req.cp_method}:{req.z_block}:"
        f"{req.if_block}:{req.train_window}:{req.cp_window}:{req.max_tickers}"
    )
    job = create_job("train", req.model_dump(), idempotency_key)
    if job["status"] not in ("queued",):
        return {"started": False, "job_id": job["job_id"], "status": job["status"]}

    def _worker():
        try:
            claim_job(job["job_id"])
            _set_task(True, "train", "Memulai pelatihan walk-forward XGBoost...", 0, 1)
            update_job(job["job_id"], status="running", progress=0, total=1)
            res = run_walk_forward_pipeline(
                horizon=req.horizon,
                alpha=req.alpha,
                cp_method=req.cp_method,
                z_block=req.z_block,
                if_block=req.if_block,
                train_window=req.train_window,
                cp_window=req.cp_window,
                max_tickers=req.max_tickers,
                progress_cb=lambda m, p, tot: (
                    _set_task(True, "train", m, p, tot),
                    update_job(job["job_id"], status="running", progress=p, total=tot),
                ),
            )
            _set_task(False, "train", f"Training selesai: {res['tickers_trained']} emiten, {res['total_oos_preds']} prediksi OOS.", res["tickers_trained"], res["tickers_trained"], result=res)
            update_job(job["job_id"], status="completed", progress=res["tickers_trained"], total=res["tickers_trained"], result=res)
        except Exception as exc:
            _set_task(False, "train", f"Gagal training: {exc}", error=str(exc))
            update_job(job["job_id"], status="failed", error=str(exc))

    threading.Thread(target=_worker, daemon=True).start()
    return {"started": True, "kind": "train", "job_id": job["job_id"]}


@app.get("/api/models/{ticker}/infer")
def model_artifact_status(ticker: str, run_id: str, horizon: int = 5):
    try:
        return ModelRegistry(MODEL_DIR).load(ticker.upper(), run_id, horizon)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.post("/api/models/{ticker}/infer")
def model_infer(ticker: str, run_id: str, horizon: int, features: List[List[float]]):
    try:
        record = ModelRegistry(MODEL_DIR).load(ticker.upper(), run_id, horizon)
        result = predict_from_artifact(record["artifact_path"], features)
        return {"ticker": ticker.upper(), "run_id": run_id, "horizon": horizon, **result}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


# Serve built React frontend at root if dist/ exists
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint tidak ditemukan.")
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
