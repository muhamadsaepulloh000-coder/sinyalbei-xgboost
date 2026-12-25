# Licensed Market Data and Issuer News Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show attributable issuer news and market prices for the IDX universe, and only label prices real-time after a licensed source proves the required coverage and sub-five-second delivery.

**Architecture:** Keep market-data and news sources behind provider contracts, persist source/published/fetched/license metadata, and expose freshness and coverage states through the API and UI. Provider-specific ingestion is gated on written licensing, coverage, latency, protocol, and display/redistribution terms; no feed is to be represented as real-time before that gate passes.

**Tech Stack:** Python, FastAPI, SQLite, Pytest, React, TypeScript, Vite; provider SDK/protocol to be selected only after the licensing gate.

**Spec:** User request in conversation: market prices refreshed in under five seconds and news available in the issuer view for every listed company; preceding compliance notes require source attribution, fetch time, and license limits.

## Global Constraints

- Every third-party news, fundamental, and market-data item must retain source attribution, published/source timestamp when provided, fetch timestamp, and license limitations.
- Do not use paid order-flow or Level-2 data without an explicit license.
- Do not claim real-time until the provider contract and measured source-to-UI delay meet the under-five-second requirement.
- A news view must exist for every registered issuer, but do not fabricate or guarantee an article when a provider has no coverage or no current story.
- No auto-execution or broker integration is in scope.

## Review Focus

- A market provider listing WebSocket/API access does not prove that IDX prices are streamed live; test that unverified or EOD providers remain labeled accordingly.
- A quote older than the configured freshness threshold must be marked stale and excluded from live portfolio valuation; test stale and missing timestamps.
- An issuer with no matching articles must return an empty coverage state rather than a false article; test zero-result coverage.
- Duplicate provider deliveries must not create duplicate news entries; test idempotent upsert behavior.
- Revoked, missing, or restrictive redistribution terms must prevent external display; test provider licensing configuration fail-closed.

---

### Task 1: Confirm a Licensed Provider Before Integration

**Files:**
- No code changes until the gate is satisfied.
- Create: `docs/providers/market-data-and-news.md` after the gate is satisfied.

**Interfaces:**
- Consumes: Written provider confirmation for IDX symbol coverage, source-to-client latency, streaming protocol, commercial display and redistribution rights, news coverage and attribution fields, retention limits, SLA, and price.
- Produces: A selected provider and documented permitted use. Reject any provider that cannot verify the under-five-second IDX price requirement and the app’s display rights.

- [ ] **Step 1: Request** the official IDX Data Services product/contract details for an application displaying prices to its user, including timestamp semantics, WebSocket/feed access, full listed-equity coverage, and redistribution terms.
- [ ] **Step 2: Verify** a representative all-universe symbol sample, measured update latency under five seconds during trading, outage/stale semantics, and the exact commercial license before coding the adapter.
- [ ] **Step 3: Verify** separately whether the same provider supplies licensed company-specific news. If not, select a separately licensed news source; treat IDX issuer disclosures as disclosures, not as guaranteed editorial coverage.
- [ ] **Step 4: Block** provider-specific implementation if any required term is unconfirmed; keep the existing Yahoo data explicitly labeled delayed/EOD.

### Task 2: Add Provenance-Aware News Storage and API

**Files:**
- Modify: `backend/app/db.py`
- Modify: `backend/app/data/news.py`
- Create: `backend/app/data/providers/news_provider.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_market_context.py`

**Interfaces:**
- Consumes: Task 1 selected news provider, its permitted retention/display terms, and the existing `news_items` table.
- Produces: A `NewsProvider.fetch_news(ticker: str) -> list[NewsItem]` contract. `NewsItem` includes ticker, headline, URL, published timestamp, fetched timestamp, source, license note, and a stable provider item identifier. `GET /api/stocks/{ticker}/news` returns articles plus explicit coverage status and provider metadata.

- [ ] **Step 1: Write failing tests** for provenance fields, ticker validation, empty-news coverage, stable-ID deduplication, and provider error propagation.
- [ ] **Step 2: Run** `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_market_context.py -v`; confirm expected failures.
- [ ] **Step 3: Implement** a versioned news schema and provider adapter using only Task 1’s approved API and retention rules; do not scrape or copy content absent explicit rights.
- [ ] **Step 4: Re-run** targeted tests; expected result: PASS.

### Task 3: Integrate Approved Streaming Market Data and Freshness

**Files:**
- Modify: `backend/app/data/providers/base.py`
- Create: One provider adapter in `backend/app/data/providers/` only after Task 1 selects and approves its exact name and protocol.
- Modify: `backend/app/data_fetcher.py`
- Modify: `backend/app/config.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_data_quality.py`

**Interfaces:**
- Consumes: Task 1 approved provider contract and credentials supplied only through environment configuration.
- Produces: A typed quote result containing ticker, price, provider timestamp, fetched timestamp, source, license note, and freshness status; stream updates must be checked against the configured under-five-second threshold.

- [ ] **Step 1: Write failing tests** for correct timestamp/fetch metadata, sub-five-second freshness classification, stale provider updates, missing timestamps, and provider outage errors.
- [ ] **Step 2: Run** `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_data_quality.py -v`; confirm expected failures.
- [ ] **Step 3: Implement** only the provider protocol and symbols approved in Task 1; keep secrets in environment configuration and fail closed on missing credentials.
- [ ] **Step 4: Re-run** targeted tests; expected result: PASS.

### Task 4: Display Issuer News and Market Data With Clear Status

**Files:**
- Modify: `frontend/src/api.ts`
- Modify: `frontend/src/types.ts`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: Tasks 2 and 3 API contracts.
- Produces: An issuer news panel available for any registered ticker, with source, publication/fetch times, license note, and no-news state; quote UI shows source time, fetch time, and fresh/stale status.

- [ ] **Step 1: Add** typed API calls and response interfaces for issuer news and quote freshness.
- [ ] **Step 2: Add** the issuer news panel and quote freshness labels to the existing stock detail view.
- [ ] **Step 3: Ensure** delayed, EOD, stale, unavailable, and empty-news states are distinct and never labeled live.
- [ ] **Step 4: Run** `npm run build` from `frontend`; expected result: TypeScript and Vite build pass.
- [ ] **Step 5: Run** `backend/.venv/Scripts/python.exe -m pytest backend/tests -q`; expected result: all backend tests pass.
