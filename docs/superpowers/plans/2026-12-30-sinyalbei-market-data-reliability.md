# SinyalBEI Market Data Reliability Implementation Plan

> **For agentic workers:** Use the executing-plans skill to implement this plan task-by-task. Each task is independently testable.

**Goal:** Make Yahoo Finance and any explicitly configured licensed IDX provider integrations observable, quality-gated, and honest about unavailable or stale market data.

**Architecture:** Keep `MarketDataProvider` as the provider boundary and the existing repository as the persistence boundary. Strengthen provider response normalization, per-symbol failure reporting, data-quality persistence, and API health/freshness reporting without scraping around IDX access controls or changing endpoint contracts.

**Tech Stack:** Python, FastAPI, pandas, yfinance, SQLite, pytest.

**Spec:** `docs/PRD.md` sections 1.3, 3.2, 4 NFR, and 5.5; existing code in `backend/app/data_fetcher.py`, `backend/app/data/providers/`, `backend/app/data/quality.py`, and `backend/app/api/routes/meta.py`.

## Global Constraints

- Yahoo Finance data is delayed/free and must be disclosed as such.
- Official/licensed data is used only when valid authorized credentials and endpoint configuration are supplied.
- Preserve API response contracts unless an additive, backward-compatible field is necessary and explicitly tested.
- Never silently replace failed provider data with cached/empty values while presenting the result as current.
- Do not bypass IDX access controls or fabricate missing bars/prices.
- Do not modify existing user changes or production database contents as part of tests.

## Review Focus

- Provider timeout, rate limit, malformed payload, or empty history must produce an observable failure state.
- A per-symbol failure must not be recorded as a successful batch or silently duplicate the failed ticker in counts.
- Invalid OHLCV and stale EOD data must not be treated as current tradable data.
- Licensed provider selection without credentials must be visibly identified as a fallback/degraded mode.
- Quality-check persistence failure must not disappear behind a bare exception handler.

---

### Task 1: Provider behavior and contract tests

**Files:**
- Modify: `backend/app/data/providers/yahoo_provider.py`
- Modify: `backend/app/data/providers/licensed_adapter.py` only where current contract evidence requires
- Test: `backend/tests/unit/test_market_data_providers.py` (create)

**Interfaces:**
- Preserve `MarketDataProvider.fetch_history(ticker, start, end) -> pd.DataFrame` and `fetch_quote(ticker) -> Dict`.

- [x] Add deterministic mocked tests for valid, empty, malformed, and provider-exception responses, including `^JKSE` and `.JK` symbol handling.
- [x] Run focused tests and verify new contract cases fail where normalization/validation is missing.
- [x] Normalize supported Yahoo response shapes at the provider boundary and raise a specific provider error for unusable payloads; do not return synthetic bars.
- [x] Run focused provider tests; expected: all response-shape and failure cases pass without network access.

### Task 2: Sync accounting and visible degraded state

**Files:**
- Modify: `backend/app/data_fetcher.py`
- Modify: `backend/app/data/quality.py`
- Test: `backend/tests/unit/test_market_data_sync.py` (create)

**Interfaces:**
- Preserve public sync result keys already consumed by jobs/API; if new keys are added, make them additive and typed by tests.

- [x] Add tests for IHSG failure, individual ticker failure, rejected-quality data, successful partial sync, and quality-log persistence failure.
- [x] Run the focused suite and verify it detects current unreported failure conditions.
- [x] Ensure each failed item is logged with provider and ticker context, counters are internally consistent, and returned sync status reports partial/degraded outcomes.
- [x] Replace the bare quality-persistence exception suppression with an observable failure path that does not claim the check was recorded.
- [x] Run focused tests and existing data-quality integration tests; expected: no network calls and no silent failures.

### Task 3: Health and freshness contract verification

**Files:**
- Modify: `backend/app/api/routes/meta.py`
- Modify: `backend/app/api/routes/market.py` only if tests prove existing responses hide required freshness/source information
- Test: `backend/tests/integration/test_api_routes.py`

**Interfaces:**
- Preserve current endpoint paths and existing response fields; any additive fields need compatibility tests.

- [x] Add API tests asserting provider/source, last successful trade date, freshness, and degraded status reflect stored quality/sync outcomes.
- [x] Run focused API tests and observe failures for unrepresented provider/degraded states.
- [x] Expose only persisted/observed provider state; do not infer that an integration is healthy from configuration alone.
- [x] Run all backend integration tests that cover market, meta, data quality, and jobs.

### Task 4: Authorized live smoke test

**Files:**
- No secrets or credentials added to source control.
- Test: documented operator smoke-test procedure in `docs/runbook.md` if missing.

- [x] Verify Yahoo availability using a bounded real request only if the environment permits; record source and returned trade date, not credential material.
- [ ] Verify licensed-provider behavior only when the operator has configured authorized credentials.
- [ ] If IDX remains blocked or provider credentials are absent, report that limitation as unverified rather than weakening access controls.

**Verification note:** Yahoo smoke test returned `^JKSE` and `BBCA` bars dated `2026-12-30`. Licensed-provider behavior remains unverified; the repository adapter is intentionally a vendor-contract stub and no authorized vendor configuration was available.

