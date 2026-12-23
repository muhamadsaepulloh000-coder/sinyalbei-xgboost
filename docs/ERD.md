# ERD — Entity-Relationship Diagram & Skema Basis Data

**Sistem:** SinyalBEI (Sistem Pendukung Keputusan Trading Saham BEI — XGBoost, Conformal Prediction, Deteksi Anomali Volume)  
**Target DBMS:** PostgreSQL 16+ (opsional ekstensi `TimescaleDB` untuk partisi hypertable pada `daily_ohlcv` dan `feature_snapshots`)  
**Versi Skema:** 1.0

---

## 1. Diagram Relasi Entitas (Mermaid)

```mermaid
erDiagram
    USERS ||--o{ WATCHLIST_ITEMS : "menyimpan"
    USERS ||--o{ BACKTEST_RUNS : "menjalankan"
    USERS ||--o{ PIPELINE_RUNS : "memicu"
    USERS ||--o{ POSITION_SIMULATIONS : "menghitung"

    ISSUERS ||--o{ WATCHLIST_ITEMS : "terdaftar_di"
    ISSUERS ||--o{ DAILY_OHLCV : "memiliki_histori"
    ISSUERS ||--o{ CORPORATE_ACTIONS : "mengalami"
    ISSUERS ||--o{ FEATURE_SNAPSHOTS : "menghasilkan"
    ISSUERS ||--o{ VOLUME_ANOMALY_LOGS : "dideteksi"
    ISSUERS ||--o{ MODEL_PREDICTIONS : "diprediksi"
    ISSUERS ||--o{ DECISION_SIGNALS : "mendapat"
    ISSUERS ||--o{ BACKTEST_TRADES : "ditransaksikan"
    ISSUERS ||--o{ POSITION_SIMULATIONS : "disimulasikan"

    PIPELINE_RUNS ||--o{ DAILY_OHLCV : "memuat"
    PIPELINE_RUNS ||--o{ FEATURE_SNAPSHOTS : "membangun"
    PIPELINE_RUNS ||--o{ VOLUME_ANOMALY_LOGS : "menilai"
    PIPELINE_RUNS ||--o{ MODEL_PREDICTIONS : "memproduksi"

    MODEL_VERSIONS ||--o{ CONFORMAL_CALIBRATIONS : "dikalibrasi_menjadi"
    MODEL_VERSIONS ||--o{ MODEL_PREDICTIONS : "menghasilkan"
    MODEL_VERSIONS ||--o{ EVALUATION_METRICS : "diukur"
    MODEL_VERSIONS ||--o{ BACKTEST_RUNS : "diuji_pada"

    CONFORMAL_CALIBRATIONS ||--o{ CONFORMAL_INTERVALS : "membentuk"
    MODEL_PREDICTIONS ||--|| CONFORMAL_INTERVALS : "dibungkus_oleh"
    MODEL_PREDICTIONS ||--o{ FEATURE_ATTRIBUTIONS : "dijelaskan_oleh"
    MODEL_PREDICTIONS ||--o| DECISION_SIGNALS : "dievaluasi_menjadi"

    RISK_RULES ||--o{ VOLUME_ANOMALY_LOGS : "ambang_deteksi"
    RISK_RULES ||--o{ DECISION_SIGNALS : "aturan_keputusan"
    RISK_RULES ||--o{ BACKTEST_RUNS : "diterapkan_di"

    VOLUME_ANOMALY_LOGS ||--o{ DECISION_SIGNALS : "memfilter"
    BACKTEST_RUNS ||--o{ BACKTEST_TRADES : "mencatat"
    DECISION_SIGNALS ||--o{ POSITION_SIMULATIONS : "dasar_sizing"

    USERS {
        uuid user_id PK
        varchar email UK
        varchar full_name
        varchar password_hash
        varchar role "trader | researcher | admin"
        numeric default_capital_idr
        numeric default_risk_pct
        timestamptz created_at
    }

    ISSUERS {
        varchar ticker PK "cth: BBCA, BBRI"
        varchar company_name
        varchar sector
        varchar sub_sector
        varchar board "utama | pengembangan | akselerasi"
        boolean is_lq45
        boolean is_idx80
        varchar trading_status "aktif | suspensi | uma | delisted"
        integer lot_size "default 100"
        timestamptz updated_at
    }

    WATCHLIST_ITEMS {
        uuid watchlist_id PK
        uuid user_id FK
        varchar ticker FK
        text note
        timestamptz added_at
    }

    PIPELINE_RUNS {
        uuid run_id PK
        uuid triggered_by FK "nullable utk jadwal otomatis"
        varchar run_type "ingest_eod | feature_build | anomaly_scan | predict_daily | calibrate"
        date market_date
        varchar status "queued | running | completed | failed"
        integer records_processed
        text error_message
        timestamptz started_at
        timestamptz finished_at
    }

    DAILY_OHLCV {
        bigint ohlcv_id PK
        varchar ticker FK
        uuid run_id FK
        date trade_date
        numeric open_price
        numeric high_price
        numeric low_price
        numeric close_price
        numeric adj_close_price
        bigint volume_shares
        bigint volume_lot
        numeric value_idr
        integer frequency_count
        numeric foreign_net_buy_idr
    }

    CORPORATE_ACTIONS {
        uuid action_id PK
        varchar ticker FK
        date ex_date
        varchar action_type "stock_split | reverse_split | dividend | right_issue | bonus"
        numeric factor_ratio
        numeric cash_amount_idr
    }

    FEATURE_SNAPSHOTS {
        bigint snapshot_id PK
        varchar ticker FK
        uuid run_id FK
        date trade_date
        numeric ret_1d
        numeric ret_5d
        numeric ret_20d
        numeric rsi_14
        numeric macd_hist
        numeric atr_14_pct
        numeric bb_width_20
        numeric vol_ratio_ma20
        numeric vol_zscore_20
        numeric ihsg_beta_60
        numeric ihsg_ret_5d
        numeric obv_slope_10
        jsonb extra_features
    }

    RISK_RULES {
        uuid rule_id PK
        varchar rule_name UK
        numeric alpha_default "cth: 0.10"
        numeric vol_z_warn_threshold "cth: 1.80"
        numeric vol_z_block_threshold "cth: 2.50"
        numeric iforest_warn_threshold "cth: 0.50"
        numeric iforest_block_threshold "cth: 0.65"
        numeric max_cp_width_pct "cth: 12.0"
        numeric min_expected_return_pct "cth: 1.50"
        numeric max_downside_cp_pct "cth: -1.50"
        numeric fee_buy_pct "default 0.15"
        numeric fee_sell_pct "default 0.25"
        boolean is_active
        timestamptz created_at
    }

    VOLUME_ANOMALY_LOGS {
        bigint anomaly_id PK
        varchar ticker FK
        uuid run_id FK
        uuid rule_id FK
        date trade_date
        bigint volume_lot
        numeric ma20_volume_lot
        numeric vol_ratio_ma20
        numeric vol_zscore_20
        numeric iforest_score
        numeric price_change_pct
        varchar anomaly_type "normal | spike_markup | panic_distribution | divergence | thin_book | uma_event"
        varchar severity "normal | waspada | diblokir"
        text explanation
    }

    MODEL_VERSIONS {
        uuid model_version_id PK
        varchar model_name
        varchar algorithm "xgboost | random_forest | arima | naive"
        varchar version_tag UK
        integer horizon_days "1 | 3 | 5 | 10"
        date train_start_date
        date train_end_date
        jsonb hyperparameters
        varchar artifact_uri
        boolean is_production
        timestamptz trained_at
    }

    EVALUATION_METRICS {
        uuid metric_id PK
        uuid model_version_id FK
        varchar split_label "validation | test_oos"
        numeric rmse_pct
        numeric mae_pct
        numeric directional_accuracy_pct
        numeric picp_90_pct
        numeric mpiw_90_pct
        numeric sharpe_ratio
        numeric max_drawdown_pct
    }

    CONFORMAL_CALIBRATIONS {
        uuid calibration_id PK
        uuid model_version_id FK
        varchar method "split_cp | cqr | adaptive_cp"
        numeric alpha "0.05 | 0.10 | 0.20"
        date cal_start_date
        date cal_end_date
        integer sample_count
        numeric q_hat_lower
        numeric q_hat_upper
        numeric empirical_coverage_pct
        numeric mean_width_pct
        timestamptz calibrated_at
    }

    MODEL_PREDICTIONS {
        bigint prediction_id PK
        varchar ticker FK
        uuid model_version_id FK
        uuid run_id FK
        date as_of_date
        integer horizon_days
        date target_date
        numeric spot_close_idr
        numeric predicted_return_pct
        numeric predicted_price_idr
        numeric raw_confidence_score
        numeric actual_return_pct "nullable sampai target_date"
    }

    CONFORMAL_INTERVALS {
        bigint interval_id PK
        bigint prediction_id FK, UK
        uuid calibration_id FK
        numeric alpha
        numeric lower_return_pct
        numeric upper_return_pct
        numeric lower_price_idr
        numeric upper_price_idr
        numeric interval_width_pct
        boolean is_covered "nullable sampai target_date"
    }

    FEATURE_ATTRIBUTIONS {
        bigint attribution_id PK
        bigint prediction_id FK
        varchar feature_name
        numeric feature_value
        numeric shap_value
        integer impact_rank
    }

    DECISION_SIGNALS {
        bigint signal_id PK
        varchar ticker FK
        bigint prediction_id FK, UK
        bigint anomaly_id FK
        uuid rule_id FK
        date as_of_date
        integer horizon_days
        varchar gate_status "lolos | waspada | diblokir"
        varchar decision "beli_terkendali | tahan | tunggu_anomali | hindari"
        numeric size_multiplier "1.00 | 0.50 | 0.00"
        numeric reward_to_risk_ratio
        text rationale
        timestamptz generated_at
    }

    POSITION_SIMULATIONS {
        uuid simulation_id PK
        uuid user_id FK
        varchar ticker FK
        bigint signal_id FK
        numeric capital_idr
        numeric max_risk_pct
        numeric entry_price_idr
        numeric stop_loss_price_idr
        integer recommended_lots
        numeric gross_order_idr
        numeric est_buy_fee_idr
        numeric est_sell_fee_idr
        numeric max_loss_idr
        timestamptz created_at
    }

    BACKTEST_RUNS {
        uuid backtest_id PK
        uuid user_id FK
        uuid model_version_id FK
        uuid rule_id FK
        varchar strategy_variant "ihsg | xgb_raw | xgb_cp | xgb_cp_anomaly"
        date start_date
        date end_date
        numeric initial_capital_idr
        boolean include_idx_fees
        numeric total_return_pct
        numeric cagr_pct
        numeric sharpe_ratio
        numeric max_drawdown_pct
        numeric win_rate_pct
        integer total_trades
        integer blocked_signals_count
        timestamptz run_at
    }

    BACKTEST_TRADES {
        bigint trade_id PK
        uuid backtest_id FK
        varchar ticker FK
        date entry_date
        date exit_date
        numeric entry_price_idr
        numeric exit_price_idr
        integer lots
        numeric fees_paid_idr
        numeric net_pnl_idr
        numeric net_return_pct
        varchar exit_reason "target_tercapai | stop_loss_cp | time_stop | batal_anomali"
    }
```

---

## 2. Keputusan Desain Skema & Aturan Integritas

1. **Pemisahan `MODEL_PREDICTIONS` dan `CONFORMAL_INTERVALS`:**  
   Satu prediksi titik XGBoost pada tanggal `t` dan horizon `H` disimpan terpisah dari interval Conformal Prediction agar sistem dapat menyimpan atau mengevaluasi beberapa tingkat `α` (mis. 5%, 10%, 20%) atau metode (`split_cp` vs `cqr`) tanpa melatih ulang model XGBoost. Pada skema v1 default relasi `prediction_id` di `CONFORMAL_INTERVALS` dibuat unik per konfigurasi `(prediction_id, calibration_id)` — bila di produksi Anda ingin multi-`α` tersimpan bersamaan untuk satu `prediction_id`, ganti constraint `UNIQUE (prediction_id)` menjadi `UNIQUE (prediction_id, calibration_id)` (lihat DDL di bawah).
2. **Auditabilitas Keputusan (`DECISION_SIGNALS`):**  
   Setiap sinyal trading menyimpan foreign key ke `prediction_id`, `anomaly_id`, dan `rule_id`. Artinya, saat pengguna atau dosen penguji bertanya *"mengapa BBCA direkomendasikan `tunggu_anomali` pada 14 Nov 2026?"*, sistem dapat menelusuri tepat prediksi, ambang Z-score/IF, dan aturan biaya yang aktif pada hari itu.
3. **Pencegahan *Data Leakage*:**  
   Tabel `MODEL_VERSIONS` mewajibkan `train_end_date < cal_start_date` (pada `CONFORMAL_CALIBRATIONS`) dan `as_of_date > cal_end_date` saat inferensi OOS. Validasi ini dijaga di level aplikasi/pipeline dan `CHECK` constraint saat registrasi model.
4. **Kesesuaian Mekanika BEI:**  
   Seluruh harga acuan disimpan sebagai `NUMERIC(12, 2)` (tidak memakai `FLOAT` agar terhindar dari galat pembulatan fraksi tick Rp 1/2/5/10/25). `volume_lot = volume_shares / 100` dan `CHECK (lots >= 0)`.
5. **Kinerja Kueri Time-Series:**  
   Gunakan indeks komposit `(ticker, trade_date DESC)` pada `daily_ohlcv`, `feature_snapshots`, dan `volume_anomaly_logs`, serta `(as_of_date DESC, horizon_days, decision)` pada `decision_signals` untuk mempercepat layar **Screener Harian**.

---

## 3. Cuplikan DDL Inti (PostgreSQL 16+)

```sql
CREATE TABLE issuers (
    ticker          VARCHAR(10) PRIMARY KEY,
    company_name    VARCHAR(120) NOT NULL,
    sector          VARCHAR(60) NOT NULL,
    sub_sector      VARCHAR(80),
    board           VARCHAR(20) NOT NULL CHECK (board IN ('utama', 'pengembangan', 'akselerasi')),
    is_lq45         BOOLEAN NOT NULL DEFAULT FALSE,
    is_idx80        BOOLEAN NOT NULL DEFAULT FALSE,
    trading_status  VARCHAR(20) NOT NULL DEFAULT 'aktif'
                    CHECK (trading_status IN ('aktif', 'suspensi', 'uma', 'delisted')),
    lot_size        INTEGER NOT NULL DEFAULT 100 CHECK (lot_size = 100),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE daily_ohlcv (
    ohlcv_id            BIGSERIAL PRIMARY KEY,
    ticker              VARCHAR(10) NOT NULL REFERENCES issuers(ticker),
    run_id              UUID REFERENCES pipeline_runs(run_id),
    trade_date          DATE NOT NULL,
    open_price          NUMERIC(12,2) NOT NULL CHECK (open_price > 0),
    high_price          NUMERIC(12,2) NOT NULL CHECK (high_price >= open_price AND high_price >= close_price),
    low_price           NUMERIC(12,2) NOT NULL CHECK (low_price > 0 AND low_price <= open_price AND low_price <= close_price),
    close_price         NUMERIC(12,2) NOT NULL CHECK (close_price > 0),
    adj_close_price     NUMERIC(12,2) NOT NULL CHECK (adj_close_price > 0),
    volume_shares       BIGINT NOT NULL CHECK (volume_shares >= 0),
    volume_lot          BIGINT GENERATED ALWAYS AS (volume_shares / 100) STORED,
    value_idr           NUMERIC(18,2) NOT NULL CHECK (value_idr >= 0),
    frequency_count     INTEGER NOT NULL DEFAULT 0 CHECK (frequency_count >= 0),
    foreign_net_buy_idr NUMERIC(18,2),
    CONSTRAINT uq_ohlcv_ticker_date UNIQUE (ticker, trade_date)
);
CREATE INDEX idx_ohlcv_ticker_date ON daily_ohlcv (ticker, trade_date DESC);

CREATE TABLE volume_anomaly_logs (
    anomaly_id      BIGSERIAL PRIMARY KEY,
    ticker          VARCHAR(10) NOT NULL REFERENCES issuers(ticker),
    run_id          UUID REFERENCES pipeline_runs(run_id),
    rule_id         UUID NOT NULL REFERENCES risk_rules(rule_id),
    trade_date      DATE NOT NULL,
    volume_lot      BIGINT NOT NULL CHECK (volume_lot >= 0),
    ma20_volume_lot NUMERIC(16,2) NOT NULL,
    vol_ratio_ma20  NUMERIC(8,3) NOT NULL,
    vol_zscore_20   NUMERIC(8,3) NOT NULL,
    iforest_score   NUMERIC(6,4) NOT NULL CHECK (iforest_score BETWEEN 0 AND 1),
    price_change_pct NUMERIC(8,4) NOT NULL,
    anomaly_type    VARCHAR(32) NOT NULL CHECK (anomaly_type IN (
                        'normal', 'spike_markup', 'panic_distribution',
                        'divergence', 'thin_book', 'uma_event'
                    )),
    severity        VARCHAR(16) NOT NULL CHECK (severity IN ('normal', 'waspada', 'diblokir')),
    explanation     TEXT NOT NULL,
    CONSTRAINT uq_anomaly_ticker_date_rule UNIQUE (ticker, trade_date, rule_id)
);
CREATE INDEX idx_anomaly_date_severity ON volume_anomaly_logs (trade_date DESC, severity);

CREATE TABLE conformal_intervals (
    interval_id         BIGSERIAL PRIMARY KEY,
    prediction_id       BIGINT NOT NULL REFERENCES model_predictions(prediction_id) ON DELETE CASCADE,
    calibration_id      UUID NOT NULL REFERENCES conformal_calibrations(calibration_id),
    alpha               NUMERIC(4,3) NOT NULL CHECK (alpha IN (0.050, 0.100, 0.200)),
    lower_return_pct    NUMERIC(8,4) NOT NULL,
    upper_return_pct    NUMERIC(8,4) NOT NULL,
    lower_price_idr     NUMERIC(12,2) NOT NULL CHECK (lower_price_idr > 0),
    upper_price_idr     NUMERIC(12,2) NOT NULL CHECK (upper_price_idr >= lower_price_idr),
    interval_width_pct  NUMERIC(8,4) GENERATED ALWAYS AS (upper_return_pct - lower_return_pct) STORED,
    is_covered          BOOLEAN,
    CONSTRAINT uq_interval_pred_cal UNIQUE (prediction_id, calibration_id)
);

CREATE TABLE decision_signals (
    signal_id             BIGSERIAL PRIMARY KEY,
    ticker                VARCHAR(10) NOT NULL REFERENCES issuers(ticker),
    prediction_id         BIGINT NOT NULL UNIQUE REFERENCES model_predictions(prediction_id),
    anomaly_id            BIGINT NOT NULL REFERENCES volume_anomaly_logs(anomaly_id),
    rule_id               UUID NOT NULL REFERENCES risk_rules(rule_id),
    as_of_date            DATE NOT NULL,
    horizon_days          INTEGER NOT NULL CHECK (horizon_days IN (1, 3, 5, 10)),
    gate_status           VARCHAR(16) NOT NULL CHECK (gate_status IN ('lolos', 'waspada', 'diblokir')),
    decision              VARCHAR(24) NOT NULL CHECK (decision IN (
                              'beli_terkendali', 'tahan', 'tunggu_anomali', 'hindari'
                          )),
    size_multiplier       NUMERIC(3,2) NOT NULL CHECK (size_multiplier IN (0.00, 0.50, 1.00)),
    reward_to_risk_ratio  NUMERIC(6,2),
    rationale             TEXT NOT NULL,
    generated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_signals_screener ON decision_signals (as_of_date DESC, horizon_days, decision);
```
