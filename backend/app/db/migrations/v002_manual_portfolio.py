"""Schema migration 2: Manual portfolio entries."""

import sqlite3
from datetime import datetime, timezone

SCHEMA_SQL = """            CREATE TABLE IF NOT EXISTS portfolio_entries (
                id               INTEGER PRIMARY KEY AUTOINCREMENT,
                ticker           TEXT NOT NULL REFERENCES issuers(ticker),
                shares           INTEGER NOT NULL CHECK (shares > 0),
                entry_price      REAL NOT NULL CHECK (entry_price > 0),
                transaction_date TEXT NOT NULL,
                created_at       TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_portfolio_entries_ticker
                ON portfolio_entries (ticker, id);
            """


def apply(connection: sqlite3.Connection) -> None:
    connection.executescript(SCHEMA_SQL)
    connection.execute(
        """
        INSERT OR IGNORE INTO schema_migrations (version, applied_at, description)
        VALUES (2, ?, 'Manual portfolio entries')
        """,
        (datetime.now(timezone.utc).isoformat(),),
    )
