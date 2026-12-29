# Repository Structure Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reorganize the existing SinyalBEI codebase into clear backend, frontend, test, documentation, and tooling areas without changing application behavior.

**Architecture:** Keep the existing FastAPI, SQLite, React, and Vite runtime contracts while moving modules behind focused packages and route routers. Separate the existing large application files by responsibility in small verified steps; retain compatibility for the current launch and test workflows.

**Tech Stack:** Python, FastAPI, SQLite, pytest, Ruff, React, TypeScript, Vite, Playwright.

**Spec:** User-provided target tree in the conversation. Confirmed scope: refactor existing code only; preserve existing local changes and runtime data.

## Global Constraints

- Preserve existing HTTP routes, payloads, response shapes, trading rules, background-job behavior, and UI behavior.
- Do not add a queue service, broker integration, real-time feed, new authentication behavior, or paid data provider.
- Do not add new application logging semantics or a second frontend test framework; retain existing logging and Playwright smoke tests.
- Preserve `backend/data/sinyalbei.db`, model artifacts, virtual environments, caches, and local environment files in their current locations.
- Preserve the current local deletion of `docs/VRD.md` and untracked `docs/PRD.md`; do not stage them as part of this refactor.
- Preserve and integrate the current unstaged decision-engine changes in `backend/app/domain/decision_engine.py` and `backend/tests/test_decision_engine.py`.
- Keep existing backend and frontend launch behavior documented and available through the current ports and entry points.
- Keep `backend/requirements.txt` as the runtime dependency source; do not add application dependencies.
- Archive the unused root `app/` prototype rather than deleting it; verify that no tracked runtime imports or routes use it.
- Docker Compose is optional and excluded from this behavior-preserving refactor.

## Review Focus

- Module moves must preserve the configured database, model, and built-frontend paths; test the resolved paths.
- API extraction must preserve every existing method/path, auth dependency, request validation, and response contract; compare the registered route table and run API tests.
- Worker extraction must preserve idempotency, job status transitions, and error reporting; run existing job and pipeline tests.
- Frontend extraction must preserve every view, keyboard shortcut, loading/error state, and API call; run the production build and existing Playwright verification.
- Test relocation must preserve collection and isolation; run the complete backend suite from the repository root.

---

### Task 1: Add Repository Tooling and Operations Documentation

**Files:**
- Create: `pyproject.toml`
- Create: `.env.example`
- Create: `scripts.ps1`
- Create: `docs/architecture.md`
- Create: `docs/runbook.md`
- Create: `docs/data-contract.md`
- Create: `docs/ADR/0001-repository-layout.md`
- Modify: `backend/requirements.txt`
- Create: `backend/requirements-dev.txt`
- Modify: `.gitignore`
- Modify: `README.md`
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: Current dependencies in `backend/requirements.txt`, current environment variables `INTERNAL_API_TOKEN` and `ALLOWED_ORIGINS`, and existing commands in `README.md`.
- Produces: Root Python project/tool configuration, a non-secret environment template, repeatable PowerShell `dev`, `test`, `build`, and `backup` commands, and documentation for the current architecture and data provenance.

- [ ] Record baseline output for `backend\.venv\Scripts\python.exe -m pytest backend\tests -q` and `Set-Location frontend; npm run build`.
- [ ] Add Python project metadata whose dynamic runtime dependencies read `backend/requirements.txt`, whose `dev` extra reads `backend/requirements-dev.txt`, and whose package discovery includes `app*` from `backend/`; move only `pytest`, `httpx`, and `ruff` to the dev requirements, with no runtime version changes.
- [ ] Configure pytest to collect `backend/tests` and add Ruff settings without reformatting unrelated files.
- [ ] Add `.env.example` with blank `INTERNAL_API_TOKEN` and the existing loopback `ALLOWED_ORIGINS` defaults; include no credentials.
- [ ] Add `scripts.ps1` commands that preserve the existing Uvicorn, pytest, Vite build, and DB-backup operations.
- [ ] Add the architecture, runbook, data-contract, and layout ADR docs; describe the actual Yahoo delayed/EOD limitation and decision-support scope.
- [ ] Update README commands and folder overview; retain the existing HTTP/backend/frontend entry points.
- [ ] Ignore generated `artifacts/`, backend model outputs, and Ruff caches without ignoring the tracked SQLite database.
- [ ] Add CI for Python tests, frontend build, and Ruff using the new manifests; do not add Docker or deployment jobs.
- [ ] Run the baseline tests and build again; expected result: same existing behavior and all checks pass.

### Task 2: Consolidate Backend Core, Domain, and Data Modules

**Files:**
- Move: `backend/app/config.py` to `backend/app/core/config.py`
- Move: `backend/app/idx_rules.py` to `backend/app/domain/idx_rules.py`
- Move: `backend/app/idx_universe.py` to `backend/app/domain/universe.py`
- Move: `backend/app/db.py` to `backend/app/data/repository.py`
- Move: `backend/app/features.py` to `backend/app/ml/features.py`
- Create: `backend/app/db/__init__.py`
- Create: `backend/app/db/migrations/`
- Modify: backend imports and `backend/tests/` imports

**Interfaces:**
- Consumes: Existing module APIs `get_conn`, `init_db`, `backup_db`, `upsert_issuers`, `save_ohlcv_rows`, `get_latest_completed_run`, `get_ohlcv_df_rows`, IDX rule functions, universe functions, and feature functions.
- Produces: The same functions at the new package paths; the SQLite file remains `backend/data/sinyalbei.db`, models remain under `backend/models`, and frontend build output remains `frontend/dist`.

- [ ] Add path assertions for `DB_PATH`, `MODEL_DIR`, and `FRONTEND_DIST` before moving configuration.
- [ ] Move configuration and IDX modules, update all internal imports, and confirm the path assertions pass.
- [ ] Move database access into `data/repository.py`; extract the existing schema/version SQL into ordered `db/migrations` modules without changing schema versions or touching the live DB file.
- [ ] Move causal feature code into `ml/features.py` and update trainer/test imports.
- [ ] Run DB migration, portfolio, IDX, feature, and data-quality tests; expected result: unchanged API and DB behavior.

### Task 3: Split Existing ML Responsibilities

**Files:**
- Move: `backend/app/models.py` responsibilities into `backend/app/ml/trainer.py`, `conformal.py`, `anomaly.py`, and `drift.py`
- Modify: `backend/app/backtest/engine.py`
- Modify: `backend/app/backtest/metrics.py`
- Modify: model and test imports

**Interfaces:**
- Consumes: `ml/features.py`, `domain/idx_rules.py`, `domain/universe.py`, and `data/repository.py`.
- Produces: `run_walk_forward_pipeline` in `ml/trainer.py`, `ADWINDetector` in `ml/drift.py`, `_conformal_quantile` in `ml/conformal.py`, and existing backtest helpers in the backtest package. Existing algorithm inputs and outputs remain unchanged.

- [ ] Move `ADWINDetector`, conformal quantile, and anomaly classification into their named modules without changing their implementations.
- [ ] Keep signal decision logic in the trainer unless an existing shared domain function has identical behavior; do not merge or tune risk thresholds during the move.
- [ ] Move portfolio-curve and metric helpers into the existing backtest modules; preserve calculation ordering and rounding.
- [ ] Move the walk-forward pipeline and training-only helpers into `ml/trainer.py`; update all callers.
- [ ] Remove `models.py` after repository-wide search confirms no internal imports remain.
- [ ] Run pipeline, drift, model-registry, backtest, and decision-engine tests; compare existing deterministic outputs where fixtures provide them.

### Task 4: Extract API Routers and Existing Job Worker

**Files:**
- Create: `backend/app/api/__init__.py`
- Create: `backend/app/api/deps.py`
- Create: `backend/app/api/routes/{meta,signals,stocks,pipeline,calibration,anomalies,portfolio,sizing}.py`
- Create: `backend/app/api/schemas/{pipeline,portfolio,sizing}.py`
- Create: `backend/app/jobs/worker.py`
- Modify: `backend/app/main.py`
- Modify: existing API tests

**Interfaces:**
- Consumes: Task 2 and Task 3 modules, current `jobs/status_store.py`, and existing security dependencies.
- Produces: `main.py` as the FastAPI app bootstrap with the existing startup hook, middleware, static frontend mount, and included routers. Existing request schema fields and API endpoints retain their current paths and behavior.

- [ ] Capture the existing method/path table from OpenAPI and assert it in a focused test.
- [ ] Move request models into `api/schemas/` without changing validation or error responses.
- [ ] Extract endpoint groups into routers, preserving endpoint names, dependencies, query bounds, status codes, and response shapes.
- [ ] Move the current in-process sync/train thread functions and task-state updates into `jobs/worker.py`; do not add a broker or external queue.
- [ ] Reduce `main.py` to app creation, middleware, startup, router inclusion, and static SPA serving.
- [ ] Run security, job, portfolio, data-quality, model-registry, and route-contract tests; expected result: OpenAPI method/path table is unchanged.

### Task 5: Organize Backend Tests

**Files:**
- Move: pure logic tests to `backend/tests/unit/`
- Move: database/API tests to `backend/tests/integration/`
- Create: `backend/tests/fixtures/` only for deterministic sample data reused by multiple tests
- Modify: pytest configuration and test imports

**Interfaces:**
- Consumes: Existing test cases and fixtures.
- Produces: `unit`, `integration`, and optional shared `fixtures` paths with the same test collection and assertions; no tests are dropped or weakened.

- [ ] Move backtest, decision, market-context, and feature/pipeline unit tests into `unit/`.
- [ ] Move DB migration, jobs, portfolio, security, and API-backed tests into `integration/`.
- [ ] Extract only genuinely shared deterministic OHLCV fixtures; leave one-off inline fixtures local to their tests.
- [ ] Remove test-only `sys.path` setup when root pytest configuration provides `backend` as the import path.
- [ ] Run `backend\.venv\Scripts\python.exe -m pytest -q`; expected result: the complete pre-refactor test set is collected and passes.

### Task 6: Reorganize the React Application by Feature

**Files:**
- Move: `frontend/src/App.tsx` to `frontend/src/app/App.tsx`
- Move: `frontend/src/api.ts` to `frontend/src/services/api.ts`
- Move: `frontend/src/types.ts` to `frontend/src/domain/types.ts`
- Move: formatting helpers to `frontend/src/lib/format.ts`
- Move: `frontend/src/index.css` to `frontend/src/styles/index.css`
- Move: `Portfolio.tsx` into `frontend/src/features/portfolio/`
- Create: existing-view components under `frontend/src/features/{desk,screener,calibration,anomalies,ablation,data-training}/`
- Move: `Badge.tsx` and chart components under `frontend/src/components/`
- Modify: `frontend/src/main.tsx`, `frontend/vite.config.ts`, and `frontend/package.json`

**Interfaces:**
- Consumes: Existing `App` state, typed API contracts, chart and badge components, and current CSS.
- Produces: An app shell in `src/app`, feature-owned view components, shared UI components, API services, domain types, formatting helpers, and styles. Existing navigation, shortcuts, view contents, and requests remain unchanged.

- [ ] Move API/types/format/style files and update imports; run the production build.
- [ ] Extract the portfolio, calibration, anomaly, ablation, screener, desk, and data-training UI sections into typed feature components with only the state and callbacks each section uses.
- [ ] Move charts and badge UI under shared components; keep chart input types and rendered behavior unchanged.
- [ ] Update `main.tsx` and Vite CSS/build references.
- [ ] Run `npm run build` and the existing full-stack/UI Playwright verification at desktop and mobile widths; expected result: no page errors or new overflow.

### Task 7: Group Verification Scripts and Archive the Unused Prototype

**Files:**
- Move: `tests/verify-fullstack.js` and `tests/verify-ui.js` to `frontend/tests/e2e/`
- Move: root `app/` to `legacy/vanilla-web/`
- Modify: `scripts.ps1`, README, and Playwright script path comments

**Interfaces:**
- Consumes: Existing Node Playwright smoke scripts and the unreferenced root JavaScript UI prototype.
- Produces: `frontend/tests/e2e` smoke scripts and a preserved, non-runtime archive of the legacy UI; backend serves only `frontend/dist`.

- [ ] Verify `app/` has no runtime imports, server routes, or documented launch references.
- [ ] Move the two verification scripts and update command/path comments without changing assertions.
- [ ] Move the unused root prototype to `legacy/vanilla-web/` without deleting or rewriting its files.
- [ ] Run the smoke scripts against the built application; expected result: existing desktop/mobile and API checks pass.

### Task 8: Final Structure and Compatibility Review

**Files:**
- Modify: `README.md` and architecture/runbook docs only for verified final paths

**Interfaces:**
- Consumes: All completed structure tasks.
- Produces: A documented tree matching the implemented repository, with all current run/test/build commands working.

- [ ] Search for imports and references to every old module path; expected result: none except deliberate compatibility notes.
- [ ] Run the full backend suite, frontend production build, Ruff checks, and Playwright verification.
- [ ] Confirm the API route table and the SQLite/model/frontend path assertions match their baselines.
- [ ] Confirm `backend/data/sinyalbei.db`, the dirty decision-engine files, deleted `docs/VRD.md`, and untracked `docs/PRD.md` remain untouched and unstaged.
- [ ] Review `git status` and `git diff --check`; stage only approved structure-refactor files.
