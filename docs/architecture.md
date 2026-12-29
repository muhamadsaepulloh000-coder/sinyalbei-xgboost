# Architecture

SinyalBEI is a layered research and decision-support application for Indonesia Stock Exchange (IDX / BEI) equities and banks.

```text
Market Data Provider Adapter (Yahoo Finance .JK default; LicensedIdxProvider hook)
        |  (retry + backoff + TTL quote cache + DataQualityReport validation)
        v
backend/app/data_fetcher.py ---> backend/data/sinyalbei.db (SQLite WAL + v001..v003 migrations)
        |                                     |
        |                       +-------------+-------------+
        |                       |                           |
        v                       v                           v
backend/app/ml/features.py   jobs / job_locks         audit_logs /
  (causal zero-leakage)      job_events               data_quality_checks /
        |                       |                     decision_configs
        v                       v
backend/app/ml/trainer.py <--- backend/app/jobs/worker.py (standalone or embedded queue)
  - XGBoost + TreeSHAP
  - Split & Sliding-Window CP
  - Z-Score + Isolation Forest
  - ADWIN Drift Detector
  - Backtester (fees + slippage + spread + liquidity)
  - ModelRegistry (joblib + metadata + SHA-256)
        |
        v
backend/app/domain/decision_engine.py (parameterized, volatility-adaptive, event gate)
        |
        v
backend/app/main.py (FastAPI: RBAC auth, CORS allowlist, rate limit, correlation ID, JSON logs)
        |
        v
frontend/dist (React 18 + TypeScript: DataStatusBanner, ErrorBoundary, HiDPI Canvas charts)
```

## Key Security & Reliability Guarantees
- **Auth & RBAC:** Token authentication (`Authorization: Bearer` / `X-Internal-Token`) with `admin` / `researcher` roles, rate limiting, CORS allowlist, and persistent `audit_logs`.
- **Job Queue Reliability:** SQLite `jobs`, `job_events`, and `job_locks` survive API restarts; standalone worker runs via `python -m app.jobs.worker`.
- **Reproducibility:** Trained models are persisted per `(ticker, run_id)` via `ModelRegistry` with SHA-256 checksums and verified during inference.
- **Data Limits:** Default provider is free/delayed Yahoo Finance (`.JK`), with no Level-2/orderbook feed or automated broker execution. All outputs are informational research signals, not investment advice.
