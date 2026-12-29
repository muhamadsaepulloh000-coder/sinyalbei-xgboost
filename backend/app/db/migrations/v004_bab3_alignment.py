"""Schema migration 4: Align SQLite schema with Proposal Bab 3 (drift_recent, full_sys, profit_factor, bootstrap_results)."""

import sqlite3
from datetime import datetime, timezone


def _has_column(connection: sqlite3.Connection, table: str, column: str) -> bool:
    rows = connection.execute(f"PRAGMA table_info({table})").fetchall()
    return any(r[1] == column for r in rows)


def apply(connection: sqlite3.Connection) -> None:
    if not _has_column(connection, "signals", "drift_recent"):
        connection.execute(
            "ALTER TABLE signals ADD COLUMN drift_recent INTEGER NOT NULL DEFAULT 0"
        )
    if not _has_column(connection, "backtest_series", "full_sys"):
        connection.execute("ALTER TABLE backtest_series ADD COLUMN full_sys REAL")
    if not _has_column(connection, "ablation_metrics", "profit_factor"):
        connection.execute("ALTER TABLE ablation_metrics ADD COLUMN profit_factor REAL")
    if not _has_column(connection, "ablation_metrics", "capacity_rejected"):
        connection.execute(
            "ALTER TABLE ablation_metrics ADD COLUMN capacity_rejected INTEGER NOT NULL DEFAULT 0"
        )

    connection.executescript(
        """
        CREATE TABLE IF NOT EXISTS bootstrap_comparisons (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            run_id          TEXT NOT NULL,
            comparison      TEXT NOT NULL,
            is_primary      INTEGER NOT NULL DEFAULT 0,
            mean_diff_pct   REAL NOT NULL,
            ci_low_pct      REAL NOT NULL,
            ci_high_pct     REAL NOT NULL,
            p_value         REAL NOT NULL,
            p_value_holm    REAL NOT NULL,
            significant_95  INTEGER NOT NULL DEFAULT 0,
            n_days          INTEGER NOT NULL,
            n_reps          INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bootstrap_run
            ON bootstrap_comparisons (run_id);
        """
    )

    connection.execute(
        """
        INSERT OR IGNORE INTO schema_migrations (version, applied_at, description)
        VALUES (4, ?, 'Bab 3 alignment: drift_recent, full_sys (V5), profit_factor, bootstrap_comparisons')
        """,
        (datetime.now(timezone.utc).isoformat(),),
    )
