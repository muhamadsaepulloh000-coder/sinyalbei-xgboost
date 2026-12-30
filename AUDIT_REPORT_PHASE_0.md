# SinyalBEI v3 — System Audit Report (Phase 0)

**Tanggal Audit:** 30 Desember 2026  
**Repository:** `C:\Users\Hype AMD\Documents\XGBoost`  
**Auditor:** Senior Software Architecture & ML Engineering Team

---

## 1. RINGKASAN EKSEKUTIF

SinyalBEI v2 adalah platform decision-support untuk saham BEI yang **sudah sangat matang dan arsitekturnya bagus**. Sistem terdiri dari:

- **Backend:** FastAPI + Python, arsitektur terpisah (API routes, domain layer, ML services, data layer, DB migrations, jobs queue, backtest engine)
- **Frontend:** React 18 + TypeScript (Vite), komponen modular, canvas charts custom
- **Database:** SQLite dengan 4 migrasi skema, 25+ tabel
- **ML Pipeline:** XGBoost + Conformal Prediction + Isolation Forest + ADWIN drift detection, walk-forward validation, 6-variant ablation study

**Status baseline vs aktual database:**

| Metrik | Baseline (Proposal) | Aktual (Database) | Status |
|--------|---------------------|-------------------|--------|
| Emiten | 97 | 97 | ✅ Cocok |
| OHLCV bars | 112.910 | 112.914 | ✅ Cocok |
| Model runs | 3 | 4 | ⚠️ +1 run |
| Trained tickers | 95 | 98 (artifacts) | ✅ Cocok |
| OOS predictions | 56.973 | ~380 signals × ~12 OOS = 4.560 history | ⚠️ Perlu verifikasi |
| Causal features | 20 | 20 | ✅ Cocok |
| Ablation variants | 5 | 6 (termasuk naive) | ✅ Cocok |

---

## 2. STRUKTUR DIREKTORI DAN ARSITEKTUR

```
XGBoost/
├── backend/
│   ├── app/
│   │   ├── api/           # Routes + schemas + deps
│   │   ├── core/          # Config, security, logging, metrics
│   │   ├── data/          # Repository, quality, events, news, fundamentals, providers
│   │   ├── db/migrations/ # v001-v004 SQLite schema
│   │   ├── domain/        # Decision engine, universe, market context, IDX rules
│   │   ├── jobs/          # Worker, status store (SQLite-backed queue)
│   │   ├── ml/            # Trainer, predictor, registry, features, drift, conformal, anomaly
│   │   └── backtest/      # Engine, metrics, bootstrap
│   ├── data_fetcher.py    # Data ingestion (Yahoo + licensed adapter)
│   ├── portfolio.py       # Manual portfolio CRUD
│   └── tests/             # Unit + integration tests
├── frontend/
│   ├── src/
│   │   ├── components/    # Badge, Charts, ErrorBoundary, Portfolio
│   │   ├── features/      # DataStatusBanner, DecisionIntelPanel
│   │   ├── App.tsx        # Main app (6 views)
│   │   ├── api.ts         # API client + formatters
│   │   └── types.ts       # TypeScript interfaces
│   └── tests/e2e/         # Playwright smoke tests
├── legacy/vanilla-web/    # Arsip prototipe v1
├── pyproject.toml
├── .env.example
└── README.md
```

---

## 3. TEMUAN AUDIT

### 3.1 KEAMANAN (SECURITY)

| # | Masalah | Tingkat | Detail |
|---|---------|---------|--------|
| S1 | Tidak ada `require_role` pada route baca (GET) | TINGGI | Hanya route `/api/models/{ticker}/infer` (POST) yang menggunakan `require_role("researcher")`. Semua route GET lainnya (signals, stocks, calibration, dll.) bisa diakses tanpa autentikasi saat loopback, atau tanpa token saat production. |
| S2 | Rate limiting hanya pada route pipeline | TINGGI | `enforce_trigger_rate_limit` hanya dipakai di `/api/pipeline/sync` dan `/api/pipeline/train`. Route mutasi lainnya tidak dilindungi. |
| S3 | Tidak ada CSRF protection | SEDANG | API berbasis token (bukan cookie), sehingga risiko CSRF rendah. Namun perlu ditambahkan untuk endpoints yang mutate state jika dipakai dari browser dengan session cookie di masa depan. |
| S4 | API key/credential tidak ada di source code | ✅ BAIK | `.env.example` ada, semua credential lewat environment variables. |
| S5 | Audit logging sudah terimplementasi | ✅ BAIK | Tabel `audit_logs` ada, fungsi `audit_action()` dipakai di security.py dan routes. |
| S6 | SHA-256 verifikasi model artifact | ✅ BAIK | `ModelRegistry.load()` memverifikasi checksum sebelum memuat model. |

### 3.2 ARSITEKTUR BACKEND

| # | Masalah | Tingkat | Detail |
|---|---------|---------|--------|
| B1 | Duplikasi logika keputusan | SEDANG | `evaluate_bab3_decision()` (digunakan trainer) dan `evaluate_decision()` (digunakan API routes) memiliki logika yang mirip namun tidak sama. Perlu dikonsolidasikan. |
| B2 | `data_fetcher.py` bypass provider abstraction untuk batch sync | SEDANG | `sync_ohlcv_universe()` memanggil `yf.download()` langsung dari yfinance, bukan melalui `get_active_provider()`. Provider abstraction (yahoo/licensed) tidak diterapkan konsisten untuk batch. |
| B3 | Error handling di beberapa route masih generik | SEDANG | Beberapa route menggunakan `try/except Exception` tanpa logging yang cukup. |
| B4 | Konsistensi response API | ✅ BAIK | Semua response mengikuti pola `{data, error, meta}` yang konsisten. |
| B5 | Database transaction | ✅ BAIK | `get_conn()` context manager handle commit/rollback otomatis. |

### 3.3 MACHINE LEARNING

| # | Masalah | Tingkat | Detail |
|---|---------|---------|--------|
| M1 | Tidak ada TreeSHAP untuk live inference | SEDANG | TreeSHAP hanya dihitung saat training dan disimpan di `shap_json`. Tidak ada endpoint untuk menghasilkan SHAP explanation pada saat inference. |
| M2 | Tidak ada Conformal Prediction untuk prediksi tunggal (inference) | SEDAMAN | CP quantile disimpan per run, namun tidak ada endpoint untuk menghasilkan interval prediksi pada saat `POST /api/models/{ticker}/infer`. |
| M3 | Tidak ada model pembanding (baseline) | SEDANG | Hanya XGBoost yang dilatih. Tidak ada model sederhana (naive, linear, ARIMA) untuk perbandingan. |
| M4 | Pipeline walk-forward sudah benar (tidak ada look-ahead bias) | ✅ BAIK | Residual released hanya saat `s + h <= t`, training strictly past data, target uses `open_{t+1} → close_{t+h}`. |
| M5 | 6-variant ablation study sudah lengkap | ✅ BAIK | V0 naive sampai V5 full system, dengan moving block bootstrap dan Holm-Bonferroni. |

### 3.4 DATA LAYER

| # | Masalah | Tingkat | Detail |
|---|---------|---------|--------|
| D1 | `data_quality_checks` hanya 2 baris | KRITIS | Hanya 2 quality check yang tercatat padahal seharusnya ada untuk setiap ticker yang disinkronkan. Validasi data tidak berjalan konsisten. |
| D2 | `market_events`, `news_items`, `fundamental_snapshots` = 0 baris | KRITIS | Tidak ada data enrichmen (korporasi, berita, fundamental). Semua tabel ini kosong. |
| D3 | `bootstrap_comparisons` = 0 baris | TINGGI | Hasil bootstrap comparison tidak tersimpan meski tabel sudah ada. |
| D4 | Indeks database | SEDANG | Beberapa kolom yang sering di-query tidak memiliki indeks (misalnya `signals.run_id`, `daily_ohlcv.ticker`). |
| D5 | Timestamp consistency | ✅ BAIK | Semua timestamp menggunakan UTC ISO 8601. |

### 3.5 FRONTEND

| # | Masalah | Tingkat | Detail |
|---|---------|---------|--------|
| F1 | Tidak ada theme toggle (dark/light mode) | TINGGI | CSS dark mode sudah didefinisikan (`[data-theme="dark"]`) namun tidak ada UI untuk toggle. |
| F2 | Tidak ada route protection / auth UI | SEDANG | Frontend tidak memiliki login/auth state meski backend mendukung RBAC. |
| F3 | Tidak ada loading state yang konsisten di semua view | SEDANG | Beberapa view menampilkan empty state tanpa indikator loading. |
| F4 | Design system sudah baik | ✅ BAIK | Typography, spacing, colors, badges sudah konsisten. |
| F5 | Responsive design sudah baik | ✅ BAIK | Media queries untuk mobile, tablet, desktop sudah terimplementasi. |

### 3.6 BACKTESTING & PORTFOLIO

| # | Masalah | Tingkat | Detail |
|---|---------|---------|--------|
| T1 | Tidak ada perbandingan dengan benchmark buy-and-hold | SEDANG | IHSG index sudah ada dalam backtest series, namun tidak ada perbandingan eksplisit dengan strategi buy-and-hold individual stock. |
| T2 | Biaya transaksi dan slippage sudah terakomodasi | ✅ BAIK | 0.15% beli, 0.25% jual, slippage 0.10%, spread proxy, liquidity cap 5%. |
| T3 | Tidak ada walk-forward out-of-sample di backtest UI | SEDANG | Backtest curves sudah tersedia namun tanpa indikator OOS vs in-sample. |

### 3.7 TESTING

| # | Masalah | Tingkat | Detail |
|---|---------|---------|--------|
| Q1 | Unit test coverage sudah baik | ✅ BAIK | Test untuk decision engine, anomaly, bootstrap, registry, security, pipeline, api routes. |
| Q2 | Tidak ada integration test untuk ML training pipeline | SEDANG | `test_pipeline.py` ada namun tidak mencakup full training pipeline end-to-end. |
| Q3 | Tidak ada frontend unit test | SEDANG | Hanya e2e Playwright tests. |

---

## 4. PRIORITAS PERBAIKAN

### CRITICAL (segera dilakukan)
1. **Data Quality**: Perbaiki `data_fetcher.py` sehingga `record_quality_check` dipanggil untuk setiap ticker yang disinkronkan (saat ini hanya 2 baris)
2. **Data Enrichment**: Implementasi pengisian `market_events`, `news_items`, `fundamental_snapshots` (saat ini semua 0 baris)

### TINGGI
3. **Security**: Tambahkan `require_role` pada route mutasi dan sensitif
4. **Security**: Perluas rate limiting ke lebih banyak endpoint
5. **Architecture**: Konsolidasikan `evaluate_bab3_decision` dan `evaluate_decision`
6. **Architecture**: Perbaiki `data_fetcher.py` untuk menggunakan provider abstraction konsisten
7. **Frontend**: Tambahkan theme toggle (dark/light mode)
8. **Database**: Tambahkan indeks pada kolom yang sering di-query

### SEDANG
9. **ML**: Tambahkan TreeSHAP untuk live inference endpoint
10. **ML**: Tambahkan model baseline sederhana untuk perbandingan
11. **Frontend**: Loading state yang konsisten di semua view
12. **Testing**: Tambahkan integration test untuk training pipeline

### RENDAH
13. **Database**: Indeks tambahan untuk query optimasi
14. **Monitoring**: Alert mechanism untuk data drift dan pipeline failure

---

## 5. FILE YANG AKAN DIUBAH (Daftar Awal)

| File | Fase | Perubahan |
|------|------|-----------|
| `backend/app/data_fetcher.py` | 1,2 | Perbaiki quality check, provider abstraction |
| `backend/app/core/security.py` | 1 | Perluas rate limiting, role-based access |
| `backend/app/api/deps.py` | 1 | Export dependencies baru |
| `backend/app/domain/decision_engine.py` | 2 | Konsolidasikan logika keputusan |
| `backend/app/ml/predictor.py` | 3 | Tambahkan TreeSHAP + CP untuk inference |
| `backend/app/ml/features.py` | 3 | Tambahkan model baseline features |
| `backend/app/db/migrations/v005_*.py` | 10 | Indeks tambahan |
| `frontend/src/App.tsx` | 8,9 | Theme toggle, loading state |
| `frontend/src/index.css` | 9 | Theme variables, design refinements |
| `frontend/src/api.ts` | 8 | Auth headers, request interceptor |

---

## 6. FILE YANG AKAN DIBUAT (Daftar Awal)

| File | Fase | Deskripsi |
|------|------|-----------|
| `backend/app/data/market_enrichment.py` | 5 | Pengisian market events, news, fundamentals |
| `backend/app/ml/baseline.py` | 3 | Model baseline (naive, linear) untuk perbandingan |
| `backend/app/ml/shap_explainer.py` | 3 | TreeSHAP explanation untuk live inference |
| `backend/app/db/migrations/v005_performance_indexes.py` | 10 | Indeks performa database |
| `frontend/src/components/ThemeToggle.tsx` | 9 | Komponen toggle tema gelap/terang |
| `frontend/src/hooks/useAuth.ts` | 8 | Hook untuk autentikasi frontend |

---

## 7. LANJUTAN

Berikutnya: **Phase 1 — System Hardening & Security** (perbaikan security terlebih dahulu sebelum mengubah fitur lain).
