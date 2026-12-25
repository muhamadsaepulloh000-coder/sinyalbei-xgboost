"""Schema migration 1: Initial SinyalBEI schema."""

import sqlite3
from datetime import datetime, timezone

SCHEMA_SQL = """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version      INTEGER PRIMARY KEY,
                applied_at   TEXT NOT NULL,
                description  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS issuers (
                ticker          TEXT PRIMARY KEY,
                yahoo_symbol    TEXT NOT NULL,
                company_name    TEXT NOT NULL,
                sector          TEXT NOT NULL,
                is_bank         INTEGER NOT NULL DEFAULT 0,
                is_lq45         INTEGER NOT NULL DEFAULT 0,
                board           TEXT NOT NULL DEFAULT 'Utama',
                trading_status  TEXT NOT NULL DEFAULT 'aktif',
                note            TEXT DEFAULT '',
                last_synced_at  TEXT,
                row_count       INTEGER NOT NULL DEFAULT 0,
                last_close      REAL,
                last_date       TEXT
            );

            CREATE TABLE IF NOT EXISTS daily_ohlcv (
                ticker      TEXT NOT NULL,
                trade_date  TEXT NOT NULL,
                open_price  REAL NOT NULL,
                high_price  REAL NOT NULL,
                low_price   REAL NOT NULL,
                close_price REAL NOT NULL,
                volume      REAL NOT NULL,
                PRIMARY KEY (ticker, trade_date)
            );
            CREATE INDEX IF NOT EXISTS idx_ohlcv_date ON daily_ohlcv (ticker, trade_date);

            CREATE TABLE IF NOT EXISTS model_runs (
                run_id           TEXT PRIMARY KEY,
                started_at       TEXT NOT NULL,
                finished_at      TEXT,
                status           TEXT NOT NULL,
                horizon_days     INTEGER NOT NULL,
                alpha            REAL NOT NULL,
                cp_method        TEXT NOT NULL,
                z_threshold      REAL NOT NULL,
                if_threshold     REAL NOT NULL,
                train_window     INTEGER NOT NULL,
                cp_window        INTEGER NOT NULL,
                tickers_trained  INTEGER NOT NULL DEFAULT 0,
                tickers_failed   INTEGER NOT NULL DEFAULT 0,
                total_oos_preds  INTEGER NOT NULL DEFAULT 0,
                summary_json     TEXT,
                message          TEXT
            );

            CREATE TABLE IF NOT EXISTS signals (
                run_id              TEXT NOT NULL,
                ticker              TEXT NOT NULL,
                as_of_date          TEXT NOT NULL,
                horizon_days        INTEGER NOT NULL,
                spot_price          REAL NOT NULL,
                prev_close          REAL NOT NULL,
                change_pct          REAL NOT NULL,
                pred_return_pct     REAL NOT NULL,
                pred_price          REAL NOT NULL,
                cp_lower_pct        REAL NOT NULL,
                cp_upper_pct        REAL NOT NULL,
                cp_lower_price      REAL NOT NULL,
                cp_upper_price      REAL NOT NULL,
                cp_width_pct        REAL NOT NULL,
                q_hat_pct           REAL NOT NULL,
                vol_ratio_ma20      REAL NOT NULL,
                vol_zscore_20       REAL NOT NULL,
                iforest_score       REAL NOT NULL,
                anomaly_type        TEXT NOT NULL,
                gate_status         TEXT NOT NULL,
                decision            TEXT NOT NULL,
                decision_label      TEXT NOT NULL,
                size_multiplier     REAL NOT NULL,
                reward_to_risk      REAL NOT NULL,
                rationale           TEXT NOT NULL,
                shap_json           TEXT NOT NULL,
                oos_mae_pct         REAL,
                oos_rmse_pct        REAL,
                oos_dir_acc_pct     REAL,
                oos_coverage_pct    REAL,
                adwin_drifts        INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (run_id, ticker)
            );

            CREATE TABLE IF NOT EXISTS signal_history (
                run_id          TEXT NOT NULL,
                ticker          TEXT NOT NULL,
                trade_date      TEXT NOT NULL,
                close_price     REAL NOT NULL,
                pred_return_pct REAL NOT NULL,
                actual_ret_pct  REAL,
                cp_lower_pct    REAL NOT NULL,
                cp_upper_pct    REAL NOT NULL,
                is_covered      INTEGER,
                vol_zscore_20   REAL NOT NULL,
                iforest_score   REAL NOT NULL,
                decision        TEXT NOT NULL,
                adwin_drift     INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (run_id, ticker, trade_date)
            );

            CREATE TABLE IF NOT EXISTS ablation_metrics (
                run_id              TEXT NOT NULL,
                scope               TEXT NOT NULL, -- 'PORTFOLIO' or ticker
                variant             TEXT NOT NULL, -- naive | xgb_only | xgb_cp | xgb_vol | xgb_cp_vol
                label               TEXT NOT NULL,
                mae_pct             REAL,
                rmse_pct            REAL,
                dir_acc_pct         REAL,
                precision_pct       REAL,
                recall_pct          REAL,
                f1_pct              REAL,
                picp_pct            REAL,
                mpiw_pct            REAL,
                total_return_pct    REAL,
                cagr_pct            REAL,
                sharpe_ratio        REAL,
                max_drawdown_pct    REAL,
                win_rate_pct        REAL,
                avg_trade_ret_pct   REAL,
                total_trades        INTEGER,
                blocked_trades      INTEGER,
                PRIMARY KEY (run_id, scope, variant)
            );

            CREATE TABLE IF NOT EXISTS backtest_series (
                run_id      TEXT NOT NULL,
                trade_date  TEXT NOT NULL,
                ihsg_idx    REAL,
                naive_idx   REAL,
                xgb_only    REAL,
                xgb_cp      REAL,
                xgb_vol     REAL,
                xgb_cp_vol  REAL,
                PRIMARY KEY (run_id, trade_date)
            );

            CREATE TABLE IF NOT EXISTS backtest_trades (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id          TEXT NOT NULL,
                ticker          TEXT NOT NULL,
                entry_date      TEXT NOT NULL,
                exit_date       TEXT NOT NULL,
                entry_price     REAL NOT NULL,
                exit_price      REAL NOT NULL,
                gross_ret_pct   REAL NOT NULL,
                net_ret_pct     REAL NOT NULL,
                exit_reason     TEXT NOT NULL,
                vol_zscore      REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS calibration_points (
                run_id          TEXT NOT NULL,
                alpha           REAL NOT NULL,
                target_pct      REAL NOT NULL,
                split_cp_pct    REAL NOT NULL,
                sliding_cp_pct  REAL NOT NULL,
                mean_width_pct  REAL NOT NULL,
                q_hat_pct       REAL NOT NULL,
                PRIMARY KEY (run_id, alpha)
            );

            CREATE TABLE IF NOT EXISTS adwin_events (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id      TEXT NOT NULL,
                ticker      TEXT NOT NULL,
                event_date  TEXT NOT NULL,
                old_mean    REAL NOT NULL,
                new_mean    REAL NOT NULL,
                window_len  INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS nonconformity_residuals (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id      TEXT NOT NULL,
                abs_err_pct REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS jobs (
                job_id           TEXT PRIMARY KEY,
                kind             TEXT NOT NULL,
                status           TEXT NOT NULL,
                progress         INTEGER NOT NULL DEFAULT 0,
                total            INTEGER NOT NULL DEFAULT 0,
                request_json     TEXT,
                idempotency_key  TEXT NOT NULL UNIQUE,
                result_json      TEXT,
                error            TEXT,
                started_at       TEXT,
                finished_at      TEXT,
                updated_at       TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS job_events (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id      TEXT NOT NULL,
                status      TEXT NOT NULL,
                message     TEXT NOT NULL,
                created_at  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS model_artifacts (
                ticker          TEXT NOT NULL,
                run_id          TEXT NOT NULL,
                horizon         INTEGER NOT NULL,
                artifact_path   TEXT NOT NULL,
                artifact_sha256 TEXT NOT NULL,
                metadata_json   TEXT NOT NULL,
                created_at      TEXT NOT NULL,
                PRIMARY KEY (ticker, run_id)
            );

            CREATE TABLE IF NOT EXISTS market_events (
                ticker       TEXT NOT NULL,
                event_type   TEXT NOT NULL,
                event_date   TEXT NOT NULL,
                source       TEXT NOT NULL,
                fetched_at   TEXT NOT NULL,
                license_note TEXT NOT NULL,
                PRIMARY KEY (ticker, event_type, event_date)
            );

            CREATE TABLE IF NOT EXISTS news_items (
                ticker       TEXT NOT NULL,
                headline     TEXT NOT NULL,
                url          TEXT NOT NULL,
                published_at TEXT NOT NULL,
                fetched_at   TEXT NOT NULL,
                source       TEXT NOT NULL,
                license_note TEXT NOT NULL
            );

"""


def apply(connection: sqlite3.Connection) -> None:
    connection.executescript(SCHEMA_SQL)
    connection.execute(
        """
        INSERT OR IGNORE INTO schema_migrations (version, applied_at, description)
        VALUES (1, ?, 'Initial SinyalBEI schema')
        """,
        (datetime.now(timezone.utc).isoformat(),),
    )
