"""Schema migration 6: Provenance description for market events."""

import sqlite3
from datetime import datetime, timezone


def _has_column(connection: sqlite3.Connection, table: str, column: str) -> bool:
    rows = connection.execute(f"PRAGMA table_info({table})").fetchall()
    return any(r[1] == column for r in rows)


def apply(connection: sqlite3.Connection) -> None:
    if not _has_column(connection, "market_events", "description"):
        connection.execute("ALTER TABLE market_events ADD COLUMN description TEXT")
    connection.execute(
        """
        INSERT OR IGNORE INTO schema_migrations (version, applied_at, description)
        VALUES (6, ?, 'Market event provenance description column')
        """,
        (datetime.now(timezone.utc).isoformat(),),
    )
