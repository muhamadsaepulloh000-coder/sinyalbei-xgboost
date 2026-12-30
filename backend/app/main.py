"""FastAPI application bootstrap with lifespan, structured JSON logging, correlation ID, and metrics."""

import os
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .api.routes.anomalies import router as anomalies_router
from .api.routes.calibration import router as calibration_router
from .api.routes.history import router as history_router
from .api.routes.market import router as market_router
from .api.routes.meta import router as meta_router
from .api.routes.model_performance import router as model_performance_router
from .api.routes.monitoring import router as monitoring_router
from .api.routes.pipeline import router as pipeline_router
from .api.routes.portfolio import router as portfolio_router
from .api.routes.settings import router as settings_router
from .api.routes.signals import router as signals_router
from .api.routes.sizing import router as sizing_router
from .api.routes.stocks import router as stocks_router
from .core.config import FRONTEND_DIST
from .core.logging_config import AppError, correlation_id_var, log_event
from .core.metrics import metrics
from .data.repository import init_db
from .data_fetcher import ensure_universe_seeded
from .jobs.status_store import recover_stale_running_jobs

allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
    ).split(",")
    if origin.strip()
]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    ensure_universe_seeded(try_public_idx=False)
    recovered = recover_stale_running_jobs()
    if recovered:
        log_event("recovered_stale_jobs", count=recovered, level="WARNING")
    log_event("app_started", version="2.1.0")
    yield
    log_event("app_shutdown")


app = FastAPI(
    title="SinyalBEI API",
    version="2.1.0",
    description="Real-data IDX decision-support backend using XGBoost, Conformal Prediction, Volume Anomaly Detection, and ADWIN.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Internal-Token", "X-Correlation-ID"],
)


@app.middleware("http")
async def observability_middleware(request: Request, call_next):
    cid = request.headers.get("X-Correlation-ID") or str(uuid.uuid4())
    token = correlation_id_var.set(cid)
    t0 = time.monotonic()
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        response.headers["X-Correlation-ID"] = cid
        return response
    finally:
        latency_ms = (time.monotonic() - t0) * 1000.0
        metrics.record_request(request.method, request.url.path, status_code, latency_ms)
        if request.url.path.startswith("/api/"):
            log_event(
                "http_request",
                method=request.method,
                path=request.url.path,
                status_code=status_code,
                latency_ms=round(latency_ms, 2),
            )
        correlation_id_var.reset(token)


@app.exception_handler(AppError)
async def app_error_handler(_request: Request, exc: AppError):
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": exc.code, "message": exc.message, "details": exc.details}},
    )


app.include_router(meta_router)
app.include_router(signals_router)
app.include_router(stocks_router)
app.include_router(pipeline_router)
app.include_router(calibration_router)
app.include_router(anomalies_router)
app.include_router(portfolio_router)
app.include_router(sizing_router)
app.include_router(market_router)
app.include_router(monitoring_router)
app.include_router(settings_router)
app.include_router(model_performance_router)
app.include_router(history_router)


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
