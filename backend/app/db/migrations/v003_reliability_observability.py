"""Schema migration 3: Data quality, audit logs, job locks, decision configs, and fundamentals."""

import sqlite3
from datetime import datetime, timezone

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS data_quality_checks (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    ticker          TEXT NOT NULL,
    source          TEXT NOT NULL,
    valid           INTEGER NOT NULL,
    reasons_json    TEXT NOT NULL,
    missing_bars    INTEGER NOT NULL DEFAULT 0,
    outliers        INTEGER NOT NULL DEFAULT 0,
    duplicate_dates INTEGER NOT NULL DEFAULT 0,
    latest_date     TEXT,
    stale_minutes   INTEGER,
    license_note    TEXT NOT NULL,
    checked_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dq_ticker_checked
    ON data_quality_checks (ticker, checked_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    correlation_id  TEXT NOT NULL,
    action          TEXT NOT NULL,
    actor           TEXT NOT NULL,
    role            TEXT NOT NULL,
    resource        TEXT NOT NULL,
    outcome         TEXT NOT NULL,
    details_json    TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created
    ON audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS job_locks (
    kind            TEXT PRIMARY KEY,
    job_id          TEXT NOT NULL,
    locked_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS decision_configs (
    config_name             TEXT PRIMARY KEY,
    is_active               INTEGER NOT NULL DEFAULT 0,
    min_return_base_pct     REAL NOT NULL,
    atr_return_multiplier   REAL NOT NULL,
    max_cp_width_base_pct   REAL NOT NULL,
    atr_width_multiplier    REAL NOT NULL,
    max_downside_cp_pct     REAL NOT NULL,
    min_reward_to_risk      REAL NOT NULL,
    min_confidence_floor    REAL NOT NULL,
    z_warn_threshold        REAL NOT NULL,
    z_block_threshold       REAL NOT NULL,
    iforest_warn_threshold  REAL NOT NULL,
    iforest_block_threshold REAL NOT NULL,
    max_stale_minutes       INTEGER NOT NULL,
    stop_atr_multiplier     REAL NOT NULL,
    take_profit_rr_target   REAL NOT NULL,
    updated_at              TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fundamental_snapshots (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    ticker          TEXT NOT NULL REFERENCES issuers(ticker),
    pe              REAL,
    pbv             REAL,
    roe             REAL,
    nim             REAL,
    npl             REAL,
    source          TEXT NOT NULL,
    license_note    TEXT NOT NULL,
    fetched_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fundamentals_ticker
    ON fundamental_snapshots (ticker, fetched_at DESC);

CREATE TABLE IF NOT EXISTS news_sentiment_scores (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    news_id         INTEGER NOT NULL,
    ticker          TEXT NOT NULL,
    score           REAL NOT NULL,
    label           TEXT NOT NULL,
    event_risk      INTEGER NOT NULL DEFAULT 0,
    model_name      TEXT NOT NULL,
    scored_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_news_sent_ticker
    ON news_sentiment_scores (ticker, scored_at DESC);
"""


def apply(connection: sqlite3.Connection) -> None:
    connection.executescript(SCHEMA_SQL)
    now = datetime.now(timezone.utc).isoformat()
    connection.execute(
        """
        INSERT OR IGNORE INTO decision_configs (
            config_name, is_active, min_return_base_pct, atr_return_multiplier,
            max_cp_width_base_pct, atr_width_multiplier, max_downside_cp_pct,
            min_reward_to_risk, min_confidence_floor, z_warn_threshold,
            z_block_threshold, iforest_warn_threshold, iforest_block_threshold,
            max_stale_minutes, stop_atr_multiplier, take_profit_rr_target, updated_at
        ) VALUES ('default', 1, 1.0, 0.55, 12.0, 2.2, -3.5, 0.8, 0.45, 1.5, 2.0, 0.50, 0.65, 2880, 1.5, 2.0, ?)
        """,
        (now,),
    )
    connection.execute(
        """
        INSERT OR IGNORE INTO schema_migrations (version, applied_at, description)
        VALUES (3, ?, 'Data quality, audit logs, job locks, decision configs, fundamentals, sentiment')
        """,
        (now,),
    )
