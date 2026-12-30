# Implementation Plan: StockScope Historical Data Platform

Source spec: user brief in conversation; existing API contract in `backend/app/api/routes/history.py`

## Overview

Modernize the existing React/Vite research application into a StockScope historical stock-data workspace. The implementation keeps the existing FastAPI response contract and real OHLCV data as the single source of truth, wires the unfinished historical feature into the router, and introduces a dark-first StockScope shell with a responsive chart/table workflow.

## Grounded Evidence

- `frontend/package.json:6-24` confirms React 18, TypeScript/Vite, Lightweight Charts, Lucide React, and TanStack Table 9.3.8 are already installed.
- `frontend/src/features/historical/` already contains the intended chart, table, range filter, insight, moving-average, and export modules.
- `frontend/src/pages/index.ts:5,21` imports `./HistoricalData`, but that file is absent; this is a current build blocker.
- `backend/app/api/routes/history.py:122-276` exposes real OHLCV history with daily/weekly/monthly intervals, calculated insights, quote data, and honest data-quality status.
- Baseline checks: frontend unit tests `9 passed`; backend tests `108 passed`; frontend build fails on the missing page, TanStack Table v8 imports, missing `fmtInt`, and Lightweight Charts option typing.

## Architecture Decisions

- Keep the current React/Vite app shell and hash navigation; add StockScope primary navigation without breaking existing research routes.
- Keep the backend history endpoint and response types unchanged. All chart, table, metrics, and exports derive from the same `StockHistoryResponse`.
- Use TanStack Table v9's installed API (`useTable`, `tableFeatures`, row-model factories) instead of downgrading or adding a second table library.
- Use Lightweight Charts for OHLCV rendering, with a visible historical table as the non-hover/accessibility fallback.
- Use the existing token-based CSS system as the visual foundation and add Tailwind v4 as the requested utility layer without replacing established component styles.
- Dark mode is the default resolved theme; light mode remains available through the existing theme toggle.
- Market capitalization is displayed as unavailable until an authoritative shares-outstanding/fundamental source exists; no inferred or simulated value will be shown.

## Task List

### Phase 1: Foundation and data flow

- [ ] Task 1: Restore the historical feature build path
  - Add `frontend/src/pages/HistoricalData.tsx`.
  - Migrate `HistoricalTable` to installed TanStack Table v9 APIs.
  - Fix chart formatter/type errors without changing chart behavior.
  - Acceptance: `npm run build` reaches the next real error or succeeds; no history feature uses simulated values.

- [ ] Task 2: Add the StockScope historical workspace components
  - Add typed `StockHeader`, `StockOverview`, `DataQualityPanel`, and `ExportManager` components.
  - Wire ticker, date range, interval, refresh, CSV/Excel/JSON export, loading, empty, and error states.
  - Acceptance: changing ticker/range/interval reloads one response used by chart, table, insights, quality, and exports; failed requests remain actionable.

### Checkpoint: Data flow

- [ ] `npm test` passes.
- [ ] `npm run build` passes.
- [ ] Frontend history route can load, retry, filter, paginate, sort, and export when the backend is available.

### Phase 2: StockScope product shell

- [ ] Task 3: Rebrand and modernize navigation
  - Update the sticky header to StockScope branding and primary routes: Overview, Markets, Historical Data, Screener, Analytics, Research.
  - Add keyboard-accessible ticker search, theme switcher, user/session menu, and mobile navigation behavior while retaining existing pipeline controls.
  - Keep secondary routes reachable through the existing research sidebar or settings.

- [ ] Task 4: Apply the premium dark-first visual system
  - Refine design tokens and historical page styles for high-contrast dark surfaces, restrained blue/green/red/amber semantics, tabular numerals, focus states, and compact but readable density.
  - Add Tailwind v4 to the existing Vite build and use it only where it improves new component layout; preserve CSS token ownership.
  - Acceptance: no neon gradients, no decorative chart values, no clipped numeric columns, and no horizontal overflow outside intentional mobile table scrolling.

### Checkpoint: Product shell

- [ ] Desktop 1440px, tablet 768px, and mobile 375px layouts are visually coherent.
- [ ] Keyboard focus reaches all controls and mobile navigation can be opened/closed with Escape.
- [ ] Light/dark theme changes update chart colors and surface tokens.

### Phase 3: Verification and polish

- [ ] Task 5: Verify interactive behavior
  - Exercise filter validation, chart type/indicator toggles, fullscreen, table sort/search/page size/pagination, refresh, export downloads, theme switch, and navigation.
  - Verify no console errors or failed module requests in a real browser run when the local app/backend is available.

- [ ] Task 6: Run repository checks and fix regressions
  - Run frontend unit tests, frontend build, backend pytest, and existing e2e smoke scripts where their prerequisites are available.
  - Record blocked checks explicitly; do not claim visual verification without a browser run.

### Checkpoint: Complete

- [ ] All acceptance criteria met.
- [ ] Existing uncommitted work remains intact except for files intentionally changed by this implementation.
- [ ] Final response names commands and results, plus any environment-dependent checks not run.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Existing TanStack dependency is v9 while feature code uses v8 APIs | High | Follow the installed v9 adapter documentation and type-check before styling. |
| Backend may be unavailable during frontend review | Medium | Show an explicit loading/error state and never replace failed API data with fake market values. |
| `market_cap` is absent from the history response | Medium | Render “Belum tersedia” with provenance context instead of calculating an unsupported estimate. |
| Shell changes may affect unrelated research pages | Medium | Keep existing route registry and sidebar access; verify full frontend build and tests. |
| Dark-first styling can reduce contrast or make dense tables tiring | Medium | Use semantic tokens, AA contrast, tabular numerals, visible focus, and the light theme alternative. |
| Tailwind install may change the lockfile/build graph | Low | Pin the resolved version, use the official Vite plugin, and run the complete frontend build after installation. |

## Open Questions

- The repository has no configured production stock-data API credentials; current history remains the repository's persisted provider data and is labeled by the API quality/provenance fields.
- Authentication/profile identity is not exposed by the current frontend contract; the profile menu will identify the current viewer session and link to Settings, not fabricate a user account.
