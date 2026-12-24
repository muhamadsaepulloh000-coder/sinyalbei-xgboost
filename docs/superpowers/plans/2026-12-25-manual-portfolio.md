# Manual Portfolio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a local manual portfolio that records IDX stock entries and displays their cost basis and value without connecting to a broker or placing orders.

**Architecture:** Store user-entered portfolio entries in SQLite and expose validated CRUD/read endpoints through FastAPI. Add a dedicated React view that aggregates entries by ticker and uses the existing quote path only with its current delayed/EOD source and freshness limitations clearly disclosed.

**Tech Stack:** Python, FastAPI, Pydantic, SQLite, Pytest, React, TypeScript, Vite.

**Spec:** User request in conversation: manual portfolio entries by ticker, shares/lots, purchase price, and transaction date; no broker connection or auto-execution.

## Global Constraints

- The application remains research and decision-support software; do not promise returns or accuracy.
- One IDX lot equals 100 shares.
- Portfolio data is manual and local to this application; do not connect to a broker or transmit orders.
- Display source, quote timestamp, fetch timestamp, and license/freshness limits with valuation data.
- Existing Yahoo Finance quotes are delayed/EOD and must not be presented as real-time.

## Review Focus

- Invalid tickers, non-positive share counts/prices, and malformed dates must be rejected; test request validation.
- Shares entered as lots must convert using 100 shares per lot; test both entry units.
- An unknown ticker must return a clear 404 without creating a row; test create behavior.
- Missing or stale quotes must not create a success-shaped current valuation; test absent and stale quote cases.
- Multiple entries for one ticker must aggregate shares and weighted average cost correctly; test aggregate math.

---

### Task 1: Persist Manual Portfolio Entries

**Files:**
- Modify: `backend/app/db.py`
- Create: `backend/app/portfolio.py`
- Test: `backend/tests/test_portfolio.py`
- Modify: `backend/tests/test_db_migrations.py`

**Interfaces:**
- Consumes: `get_conn()` and the `issuers` registry in `backend/app/db.py`.
- Produces: `PortfolioEntry` data with `id`, `ticker`, `shares`, `entry_price`, `transaction_date`, and `created_at`; repository functions `list_entries()`, `create_entry()`, `update_entry()`, and `delete_entry()`.

- [x] **Step 1: Write failing tests** for the entry table migration, valid create/update/delete, invalid ticker rejection, and persisted share quantities. Lot-to-share conversion belongs to Task 2 at the API boundary.
- [x] **Step 2: Run** `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_portfolio.py backend/tests/test_db_migrations.py -v`; confirm failures are due to missing portfolio behavior.
- [x] **Step 3: Add** a versioned SQLite migration for `portfolio_entries` and typed repository functions. Persist quantities as shares; convert lot inputs at the API boundary.
- [x] **Step 4: Re-run** the targeted tests; expected result: PASS.

### Task 2: Expose Portfolio API

**Files:**
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_portfolio.py`

**Interfaces:**
- Consumes: Task 1 repository functions.
- Produces: `GET /api/portfolio`, `POST /api/portfolio/entries`, `PUT /api/portfolio/entries/{entry_id}`, and `DELETE /api/portfolio/entries/{entry_id}`. Create/update accept either `shares` or `lots`, plus `ticker`, `entry_price`, and `transaction_date`; responses report normalized shares and aggregated weighted average cost per ticker.

- [x] **Step 1: Add failing API tests** for valid share and lot input, weighted-average aggregation, unknown ticker, invalid quantity/price/date, and missing entry update/delete.
- [x] **Step 2: Run** `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_portfolio.py -v`; confirm expected failures.
- [x] **Step 3: Implement** validated endpoints and explicit 404/422 errors; do not silently substitute quote or entry values.
- [x] **Step 4: Re-run** the targeted tests; expected result: PASS.

### Task 3: Add Portfolio View

**Files:**
- Modify: `frontend/src/api.ts`
- Modify: `frontend/src/types.ts`
- Create: `frontend/src/components/Portfolio.tsx`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: Task 2 API contracts.
- Produces: A `portfolio` navigation view with add/edit/delete entry actions, aggregated shares and cost basis, and current value/P&L only when a valid quote is available.

- [x] **Step 1: Add** typed API functions and payload/response interfaces for portfolio endpoints.
- [x] **Step 2: Implement** the focused portfolio view and connect it to navigation without changing existing views.
- [x] **Step 3: Show** quote source, source timestamp, fetch timestamp, and delayed/EOD limitation; render an explicit unavailable/stale state instead of claiming real-time valuation.
- [x] **Step 4: Run** `npm run build` from `frontend`; expected result: TypeScript and Vite build pass.
- [x] **Step 5: Run** `backend/.venv/Scripts/python.exe -m pytest backend/tests -q`; expected result: all backend tests pass.
