# Architecture

SinyalBEI is a research and decision-support application. It records market data and
model results locally, serves an HTTP API with FastAPI, and delivers a React single-page
application built by Vite.

```text
Yahoo Finance (.JK; delayed quote or EOD history)
        |
        v
backend/app/data_fetcher.py -----> backend/data/sinyalbei.db
        |                                  |
        v                                  v
backend/app/features.py ------> backend/app/models.py
                                           |
                                           v
                                 backend/app/main.py (FastAPI)
                                           |
                         API + frontend/dist static assets
                                           |
                                           v
                                   Browser (React/Vite)
```

The backend entry point is `backend/app/main.py`; it initializes SQLite, exposes the API,
and serves the built frontend from `frontend/dist`. The frontend development server runs
separately and proxies API requests to the backend. Model artifacts are stored under
`backend/models/`; the local database remains at `backend/data/sinyalbei.db`.

The data provider supplies historical daily OHLCV and quotes that may be delayed by about
15 minutes during market hours or available only as end-of-day data. This is not a
sub-five-second live feed. Display and redistribution rights have not been verified.
Paid Level-2/order-flow data, company news feeds, and automatic order execution are not
part of the application.

Signals and portfolio valuations are informational outputs, not investment advice or a
guarantee of accuracy or profit. The application does not connect to a broker or submit
orders.
