# Complete Risk and Quality Revisions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring SinyalBEI from its current monolithic prototype to an auditable, risk-gated, persistent, tested P0-P2 implementation while preserving its decision-support scope.

**Architecture:** Keep the existing FastAPI + React/Vite application, introduce provider/repository/job/decision-engine boundaries, store jobs and model artifacts in SQLite with migration support, and split the frontend by feature. Implement in independently testable P0, P1, and P2 phases; do not add order execution or claims of guaranteed profit.

**Tech Stack:** Python/FastAPI/Pydantic/Pandas/NumPy/XGBoost/scikit-learn/yfinance; SQLite with migration support; React/TypeScript/Vite; Pytest/Vitest/Playwright; GitHub Actions.

**Spec:** `C:\Users\Hype AMD\AppData\Roaming\Code\agentSessionData\d1b6633e-bd8c-4321-a1bc-6ad539a7c3d3\attachments\8626ae65-f35b-476d-84c0-23088fe88972\Pasted text #1.txt`

## Global Constraints

- The system remains research and decision support; UI/API copy must not claim accuracy or profit.
- Paid Level-2/order-flow data is not used unless licensed and documented.
- Every external news, fundamental, or market-data source stores source, attribution, fetch time, and license limitations.
- No auto-execution is implemented.
- One lot remains 100 shares and IDX tick size rounding remains mandatory.
- Data freshness, stale status, source disclosure, and disclaimer are visible in decision surfaces.
- Existing API behavior is preserved unless a task explicitly introduces a versioned replacement.
- P0 security fixes must not enable or simulate broker execution.

## Review Focus

- Stale or missing OHLCV must block decisions, not silently return stale prices. Test provider quality output and `/api/health`.
- Restarting the server must not lose a running/completed job status or permit duplicate one-kind jobs. Test `jobs` table and worker endpoint.
- Model loading must reject mismatched ticker/horizon/run metadata. Test `ModelRegistry.load()`.
- A data or anomaly gate failure must return `NO-TRADE/HOLD`, never a positive BUY. Test the decision engine matrix.
- Backtest fills must respect lot, tick, fee, slippage, and liquidity assumptions. Test a 150-share fill and a zero-liquidity block.
- Authentication and CORS must fail closed by default for trigger endpoints. Test missing/invalid token and configured origin.

---

## Task 1: Add Data Contract, Provider Interface, and Quality Checks

**Files:**
- Create: `backend/app/data/providers/base.py`
- Create: `backend/app/data/providers/yahoo_provider.py`
- Create: `backend/app/data/quality.py`
- Modify: `backend/app/data_fetcher.py`
- Modify: `backend/app/db.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_data_quality.py`

**Interfaces:**
- Consumes: existing `fetch_latest_quote()` and `sync_ohlcv_universe()` callers.
- Produces: `MarketDataProvider.fetch_history(ticker, start, end) -> pd.DataFrame`, `MarketDataProvider.fetch_quote(ticker) -> QuoteResult`, `validate_ohlcv(df) -> DataQualityReport`, and `DataQualityReport` fields `missing_bars`, `outliers`, `stale_minutes`, `source`, `fetched_at`, `license_note`.

- [ ] **Step 1: Write failing tests for missing bars, non-positive OHLCV, stale quote, and Yahoo source disclosure.**

```python
def test_validate_ohlcv_blocks_non_positive_or_inconsistent_prices():
    report = validate_ohlcv(pd.DataFrame({"open_price": [0.0], "high_price": [100.0], "low_price": [90.0], "close_price": [95.0]}))
    assert report.valid is False
    assert "non_positive_ohlcv" in report.reasons
```

- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_data_quality.py -v` and verify it fails.**
- [ ] **Step 3: Implement `MarketDataProvider`, Yahoo adapter, quality validator, and provider metadata persistence.**
- [ ] **Step 4: Change sync/latest quote paths to use the provider and include freshness/source status in `/api/health` and `/api/meta`.**
- [ ] **Step 5: Run the targeted test and existing pipeline tests; expected PASS.**

## Task 2: Secure API and Add Audit Logging

**Files:**
- Create: `backend/app/core/security.py`
- Create: `backend/app/core/logging.py`
- Modify: `backend/app/config.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_security.py`

**Interfaces:**
- Produces: `require_internal_token(request) -> str`, `audit_action(action, actor, resource, outcome, correlation_id) -> None`, and `SecurityConfig` fields `internal_token`, `allowed_origins`, `trigger_rate_limit_per_minute`.

- [ ] **Step 1: Write failing tests proving trigger endpoints reject missing/invalid token, trusted origins pass CORS, and audit records are written.**
- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_security.py -v` and verify it fails.**
- [ ] **Step 3: Add bearer token authentication, configured CORS allowlist, trigger rate limiting, and JSON audit logs.**
- [ ] **Step 4: Protect `/api/pipeline/sync` and `/api/pipeline/train`; keep read endpoints usable only through existing local network policy.**
- [ ] **Step 5: Run targeted and existing tests; expected PASS.**

## Task 3: Replace Thread State with Persistent Jobs

**Files:**
- Modify: `backend/app/db.py`
- Create: `backend/app/jobs/status_store.py`
- Create: `backend/app/jobs/worker.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_jobs.py`

**Interfaces:**
- Produces: `JobRecord` fields `job_id`, `kind`, `status`, `progress`, `total`, `request_json`, `result_json`, `error`, `idempotency_key`, `started_at`, `finished_at`.
- Produces: `create_job(kind, request, idempotency_key) -> JobRecord`, `claim_job(job_id) -> bool`, `update_job(...) -> None`, `get_job(job_id) -> JobRecord`.

- [ ] **Step 1: Write failing tests for duplicate same-kind jobs, restart status recovery, completion, and idempotency.**
- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_jobs.py -v` and verify it fails.**
- [ ] **Step 3: Add `jobs` and `job_events` tables through migration logic and replace `_task_state` updates with status-store calls.**
- [ ] **Step 4: Add `/api/jobs/{job_id}` and return `202` with `job_id`; maintain `/api/pipeline/status` as a compatibility view.**
- [ ] **Step 5: Run targeted tests plus API tests; expected PASS.**

## Task 4: Add Model Registry and Controlled Re-inference

**Files:**
- Modify: `backend/app/db.py`
- Create: `backend/app/ml/registry.py`
- Create: `backend/app/ml/predictor.py`
- Modify: `backend/app/models.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_model_registry.py`

**Interfaces:**
- Produces: `ModelRegistry.save(ticker, run_id, artifact_path, metadata) -> ModelArtifact`, `load(ticker, run_id) -> LoadedModel`, and `predict(ticker, run_id, horizon) -> PredictionResult`.
- Artifact metadata includes ticker, run id, horizon, feature columns, alpha, cp method, q-hat, training range, model version, and SHA-256.

- [ ] **Step 1: Write failing tests for save/load, mismatched ticker, mismatched horizon, missing artifact, and SHA mismatch.**
- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_model_registry.py -v` and verify it fails.**
- [ ] **Step 3: Persist per-run artifacts and metadata, then route serving to the registry instead of DB-only reconstructed state.**
- [ ] **Step 4: Add versioned `/api/models/{ticker}/infer` with re-inference limited to registered artifacts.**
- [ ] **Step 5: Run registry and pipeline tests; expected PASS.**

## Task 5: Extract Adaptive Decision Engine

**Files:**
- Create: `backend/app/domain/decision_engine.py`
- Create: `backend/app/domain/idx_rules.py`
- Modify: `backend/app/main.py`
- Modify: `backend/app/models.py`
- Test: `backend/tests/test_decision_engine.py`

**Interfaces:**
- Produces: `evaluate_decision(context: DecisionContext) -> DecisionResult`.
- `DecisionContext` includes ticker status, spot price, predicted return, CP lower/upper, volatility, anomaly scores, regime, ATR, horizons, liquidity, stale_minutes, drift, and active event.
- `DecisionResult` includes decision, gate, score 0-100, size multiplier, entry zone, stop loss, take profit, invalidation, valid_until, and rationale.

- [ ] **Step 1: Write failing tests for stale data, drift, anomaly, conflicting horizons, liquidity, sideway/trend regimes, and NO-TRADE default.**
- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_decision_engine.py -v` and verify it fails.**
- [ ] **Step 3: Implement parameterized thresholds, ATR scaling, H=1/5/20 consensus, minimum RR 1.5, and confidence floor.**
- [ ] **Step 4: Replace inline signal rule evaluation in `main.py` and model output assembly with the engine.**
- [ ] **Step 5: Run decision, position-size, and API tests; expected PASS.**

## Task 6: Add Realistic Backtest and Risk Portfolio Simulations

**Files:**
- Create: `backend/app/backtest/engine.py`
- Create: `backend/app/backtest/metrics.py`
- Modify: `backend/app/models.py`
- Modify: `backend/app/db.py`
- Test: `backend/tests/test_backtest.py`

**Interfaces:**
- Produces: `BacktestConfig(buy_fee, sell_fee, slippage_bps, tick_rounding, max_avg_volume_pct, lot_size)`, `run_backtest(...) -> BacktestResult`, and `calculate_metrics(...) -> BacktestMetrics`.

- [ ] **Step 1: Write failing tests for a 150-share fill, 10-share liquidity limit, buy/sell fees, slippage, turnover, and max drawdown.**
- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_backtest.py -v` and verify it fails.**
- [ ] **Step 3: Implement fill simulation and metrics while retaining existing backtest-series endpoint shape for compatibility.**
- [ ] **Step 4: Extend ablation records and API response with cost assumptions, turnover, and drawdown per variant.**
- [ ] **Step 5: Run backtest and existing ablation tests; expected PASS.**

## Task 7: Add Events, News, Fundamental Context, and Event Gates

**Files:**
- Create: `backend/app/data/events.py`
- Create: `backend/app/data/news.py`
- Create: `backend/app/data/fundamentals.py`
- Modify: `backend/app/db.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_market_context.py`

**Interfaces:**
- Produces: `MarketEvent(ticker, event_type, event_date, source, fetched_at, license_note)`, `NewsItem(...)` and `FundamentalSnapshot(...)`.
- `evaluate_event_gate(events, as_of_date) -> NO_TRADE | CAUTION | CLEAR`.

- [ ] **Step 1: Write failing tests for ex-date, event time attribution, missing source, stale event data, and NO-TRADE gating.**
- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_market_context.py -v` and verify it fails.**
- [ ] **Step 3: Add attribution tables and ingest interfaces; only enable licensed/configured providers.**
- [ ] **Step 4: Add context fields to stock/detail/signal responses and gate affected tickers.**
- [ ] **Step 5: Run market-context and decision-engine tests; expected PASS.**

## Task 8: Add Database Migrations, Backup, Retention, and Structured Operations

**Files:**
- Create: `backend/app/db/migrations/`
- Create: `scripts/backup_db.ps1`
- Modify: `backend/app/db.py`
- Modify: `backend/app/core/logging.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_db_migrations.py`

**Interfaces:**
- Produces: `migrate_db(connection) -> int`, `backup_db(source, destination) -> Path`, `prune_runs(retention_days) -> int`.
- `/api/health` returns status, database path state, migration version, and data health.
- `/metrics` exposes job latency, job duration, data freshness, and error counts.

- [ ] **Step 1: Write failing tests for migration from v0, migration idempotency, backup integrity, and retention pruning.**
- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_db_migrations.py -v` and verify it fails.**
- [ ] **Step 3: Replace hidden schema creation with versioned migrations and add the backup/retention script.**
- [ ] **Step 4: Add structured logs, correlation IDs, metrics, error taxonomy, and health details.**
- [ ] **Step 5: Run database, security, and health tests; expected PASS.**

## Task 9: Add Monitoring, Explainability, and Robustness Evaluation

**Files:**
- Modify: `backend/app/models.py`
- Create: `backend/app/ml/drift_monitor.py`
- Create: `backend/app/ml/evaluation.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_evaluation.py`

**Interfaces:**
- Produces: `MonitoringMetrics(hit_rate, calibration_error, cp_coverage, mae, regime)`, `sensitivity_test(...) -> list[SensitivityResult]`, and `robustness_check(...) -> RobustnessResult`.

- [ ] **Step 1: Write failing tests for rolling OOS degradation alarm, missing SHAP run, threshold tuning constraints, and sensitivity to slippage.**
- [ ] **Step 2: Run `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_evaluation.py -v` and verify it fails.**
- [ ] **Step 3: Add monitoring records and walk-forward threshold tuning with drawdown constraint.**
- [ ] **Step 4: Add explainability fields and history outcome to signal responses.**
- [ ] **Step 5: Run evaluation, registry, and API tests; expected PASS.**

## Task 10: Modularize Frontend and Complete UX Safety States

**Files:**
- Create: `frontend/src/features/{desk,screener,calibration,anomalies,ablation,pipeline}/`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/api.ts`
- Create: `frontend/src/services/api.ts`
- Create: `frontend/src/lib/format.ts`
- Create: `frontend/src/components/ErrorBoundary.tsx`
- Test: `frontend/src/**/*.test.tsx`
- Test: `frontend/tests/e2e/*.spec.ts`

**Interfaces:**
- Produces feature hooks `useSignals`, `usePipeline`, `useCalibration`, `useAnomalies`, `useAblation`, each with loading/error/last-success state.
- Every decision panel consumes source, fetched-at freshness, as-of date, model/run id, disclaimer, and invalidation fields.

- [ ] **Step 1: Add failing component tests for stale data, NO-TRADE, signal invalidation, and error-boundary fallback.**
- [ ] **Step 2: Run `npm --prefix frontend test -- --run` and verify it fails because test tooling or behavior is absent.**
- [ ] **Step 3: Split `App.tsx` into feature slices and hooks, and separate API I/O from formatters.**
- [ ] **Step 4: Add feature error boundaries, source/freshness/disclaimer UI, conservative default mode, and history hit/miss display.**
- [ ] **Step 5: Add core Playwright flows and run build plus UI tests; expected PASS.**

## Task 11: Pin Dependencies and Add CI

**Files:**
- Create: `pyproject.toml`
- Modify: `backend/requirements.txt`
- Modify: `frontend/package.json`
- Create: `.github/workflows/ci.yml`
- Modify: `.env.example`
- Test: CI executes backend and frontend suites

- [ ] **Step 1: Generate lock/constraint files and add `.env.example` without secrets.**
- [ ] **Step 2: Update frontend dependencies and resolve audited vulnerabilities by controlled upgrade.**
- [ ] **Step 3: Add backend lint/test and frontend lint/build/test jobs to CI.**
- [ ] **Step 4: Run backend tests, frontend build, and a dependency audit; document unresolved findings rather than silently suppressing them.**
- [ ] **Step 5: Verify CI configuration and run the smallest local command for each check; expected PASS or explicit documented blockers.**

## Task 12: Document Architecture, Operations, and Interpretation Limits

**Files:**
- Create: `docs/architecture.md`
- Create: `docs/runbook.md`
- Create: `docs/data-contract.md`
- Create: `docs/ADR/`
- Modify: `README.md`
- Test: Documentation-only changes require no runtime test, but check internal links and `.env.example` names.

- [ ] **Step 1: Document provider contract, schema versions, job lifecycle, model registry, backup/retention, and deployment options.**
- [ ] **Step 2: Document environment variables, health/metrics interpretation, data limits, SLO targets, and operational troubleshooting.**
- [ ] **Step 3: State that results are decision support, not investment advice or accuracy/profit guarantees.**
- [ ] **Step 4: Run link/content checks and ensure no paid or unlicensed data is represented as licensed.**
- [ ] **Step 5: Commit documentation only after implementation phases it describes are verified.**
