"""Schema migration 5: Performance indexes for frequently queried columns.

Adds indexes on:
- signals(run_id, gate_status, decision) — signal list filtering
- daily_ohlcv(trade_date) — date-range queries across tickers
- model_artifacts(ticker, run_id) — artifact lookup (already PK, covered)
- audit_logs(created_at, action, actor) — audit trail queries
- data_quality_checks(ticker, checked_at) — quality trend queries
- signal_history(run_id, ticker, trade_date) — history queries (already PK, covered)
- ablation_metrics(run_id, variant) — ablation comparison queries
- backtest_series(run_id, trade_date) — backtest curve queries (already PK, covered)
- backtest_trades(run_id, entry_date) — trade list queries
- adwin_events(run_id, ticker, event_date) — drift event queries
- nonconformity_residuals(run_id) — calibration residual queries
- market_events(ticker, event_date) — event calendar queries
- news_items(ticker, published_at) — news feed queries
- portfolio_entries(ticker) — portfolio position queries (already indexed)
- jobs(idempotency_key) — idempotency (already unique, covered)
- jobs(status, kind) — active job queries
"""

import sqlite3
from datetime import datetime, timezone

INDEXES = [
    "CREATE INDEX IF NOT EXISTS idx_signals_run_gate ON signals (run_id, gate_status);",
    "CREATE INDEX IF NOT EXISTS idx_signals_run_decision ON signals (run_id, decision);",
    "CREATE INDEX IF NOT EXISTS idx_ohlcv_trade_date ON daily_ohlcv (trade_date);",
    "CREATE INDEX IF NOT EXISTS idx_audit_logs_created_action ON audit_logs (created_at DESC, action, actor);",
    "CREATE INDEX IF NOT EXISTS idx_dq_ticker_checked ON data_quality_checks (ticker, checked_at DESC);",
    "CREATE INDEX IF NOT EXISTS idx_ablation_run_variant ON ablation_metrics (run_id, variant);",
    "CREATE INDEX IF NOT EXISTS idx_backtest_trades_run_entry ON backtest_trades (run_id, entry_date);",
    "CREATE INDEX IF NOT EXISTS idx_adwin_events_run_ticker_date ON adwin_events (run_id, ticker, event_date);",
    "CREATE INDEX IF NOT EXISTS idx_nonconformity_residuals_run ON nonconformity_residuals (run_id);",
    "CREATE INDEX IF NOT EXISTS idx_market_events_ticker_date ON market_events (ticker, event_date DESC);",
    "CREATE INDEX IF NOT EXISTS idx_news_items_ticker_published ON news_items (ticker, published_at DESC);",
    "CREATE INDEX IF NOT EXISTS idx_jobs_status_kind ON jobs (status, kind);",
]


def apply(connection: sqlite3.Connection) -> None:
    for sql in INDEXES:
        connection.execute(sql)
    connection.execute(
        """
        INSERT OR IGNORE INTO schema_migrations (version, applied_at, description)
        VALUES (5, ?, 'Performance indexes for frequently queried columns')
        """,
        (datetime.now(timezone.utc).isoformat(),),
    )
