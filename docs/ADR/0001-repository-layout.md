# ADR 0001: Keep the Existing Application Boundaries

- **Status:** Accepted
- **Decision:** Organize the current FastAPI/SQLite backend, React/Vite frontend, tests,
  documentation, and local tooling by responsibility without changing runtime behavior.
- **Context:** The repository has working API, data, model, UI, and manual portfolio
  behavior but several responsibilities and commands are difficult to locate.
- **Consequences:** Existing entry points, database/model/build paths, API contracts, and
  local job behavior remain compatible. The refactor does not add a queue service, broker,
  live market-data feed, paid provider, new authentication behavior, or deployment stack.
