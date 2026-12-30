# SinyalBEI UI Professionalization Implementation Plan

> **For agentic workers:** Use the executing-plans skill to implement this plan task-by-task. Each task is independently testable.

**Goal:** Make SinyalBEI's existing research workflows clearer, more accessible, and more dependable across supported screen sizes without changing financial logic or inventing data.

**Architecture:** Keep the existing React/Vite app shell, page registry, API client, and design tokens. Improve shared loading/error/freshness presentation first, then polish high-value market and model pages against the existing API contracts. Preserve a text/table equivalent for charts and test the built app at mobile, tablet, desktop, and zoomed layouts.

**Tech Stack:** React 18, TypeScript, Vite, existing CSS design tokens, FastAPI response contracts.

**Spec:** `docs/PRD.md` (especially sections 1, 3, 4, 5.3–5.5); existing implementation evidence in `frontend/src/App.tsx`, `frontend/src/app-context.ts`, and `frontend/src/pages/`.

## Global Constraints

- Do not fabricate market values, predictions, freshness, or provider status.
- Preserve existing API contracts and IDX/risk decision logic.
- Keep Indonesian interface copy and the institutional research-ledger visual direction in `docs/PRD.md`.
- Maintain keyboard operation, semantic status announcements, chart data alternatives, and WCAG AA contrast.
- Do not remove or overwrite the repository's existing uncommitted work.

## Review Focus

- Initial API failure must be distinguishable from an empty result and recoverable by retry.
- Background refresh/sync state must not imply success before the backend confirms it.
- Long ticker/company names and large numeric values must not clip at 375px or 150% zoom.
- Chart-only information must remain available without hover and without color perception.
- Stale, missing, delayed, and valid data states must not be collapsed into one “healthy” state.

---

### Task 1: Shared application data states

**Files:**
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/app-context.ts`
- Modify: `frontend/src/components/Shell/` (existing shell/header components)
- Test: `frontend/tests/` (existing test conventions; add focused tests for shared state)

**Interfaces:**
- Preserve current API client methods and response types.
- Context must expose actual loading/error state for metadata and signals instead of hard-coded `false`/`null`.

- [ ] Add failing tests for initial load, API failure, retry, and successful recovery.
- [ ] Run the focused tests and confirm the failure is caused by missing state behavior.
- [ ] Track loading and typed user-facing error state in the shared app context; avoid treating errors as empty data.
- [ ] Render loading, error/retry, and loaded states in the shell without obscuring stale/freshness metadata.
- [ ] Run focused tests and `npm run build` from `frontend/`; expected: tests and TypeScript/Vite build pass.

### Task 2: Market overview and dashboard hierarchy

**Files:**
- Modify: `frontend/src/pages/Dashboard.tsx`
- Modify: `frontend/src/pages/MarketOverview.tsx`
- Modify: `frontend/src/components/Charts.tsx`
- Modify: `frontend/src/index.css`
- Test: `frontend/tests/`

**Interfaces:**
- Consume existing `api` response types; do not alter endpoint payloads.
- Keep existing chart/table data and risk labels as source of truth.

- [ ] Add tests for empty, partial, stale, and populated page data, including accessible chart fallback.
- [ ] Run focused tests and confirm failures for states not currently represented.
- [ ] Improve visual hierarchy, numeric alignment, status explanations, responsive tables, and chart labels while retaining supplied real data only.
- [ ] Run frontend tests and build; verify no horizontal overflow at 375, 768, 1024, and 1440 CSS px and at 150% zoom.

### Task 3: Remaining workflow consistency

**Files:**
- Modify: pages in `frontend/src/pages/` that fail the shared-state or responsive checks (including screener, model performance, data management, and settings as evidence requires)
- Modify: `frontend/src/design-tokens.css` only if a demonstrated token inconsistency needs correction
- Test: `frontend/tests/`

**Interfaces:**
- Existing page registry and API types remain unchanged unless a separate API plan is approved.

- [ ] Add focused tests for actionable empty/error states and keyboard access on affected screens.
- [ ] Align affected screens with shared state, typography, spacing, and status semantics; do not introduce new workflow features.
- [ ] Run all frontend tests and `npm run build`; repeat viewport/zoom checks on each changed page.

### Task 4: Rendered application verification

**Files:**
- No production code changes unless a verified regression is found.
- Test: browser-based verification record or existing test harness.

- [ ] Run the app against the local backend and verify actual rendered dashboard, market overview, screener, data management, and model performance screens.
- [ ] Capture console/network failures and verify that API errors are visible and recoverable.
- [ ] Record viewport sizes, zoom level, keyboard checks, and any blocked checks; do not call the UI verified if no real browser run was available.

