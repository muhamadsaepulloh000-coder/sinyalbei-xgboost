# SinyalBEI v2 — Full-Stack Riset Trading Saham BEI

Sistem Pendukung Keputusan Trading Saham dan Perbankan Bursa Efek Indonesia (**BEI / IDX**) berbasis **data riil Yahoo Finance (`.JK`)**, **Python (FastAPI + SQLite + XGBoost + Conformal Prediction + Isolation Forest + ADWIN)**, dan **React + TypeScript (`.tsx`)**.

> **Catatan Data & Etika:** Sumber data gratis `yfinance` menyediakan histori OHLCV harian lengkap dan kuotasi *near-real-time* (delay ~15 menit saat jam bursa). Feed *orderbook* Level-2 resmi BEI berbayar tidak digunakan. Seluruh output bersifat **riset akademis / pendukung keputusan (non-otomatis)**, bukan saran investasi.

## Arsitektur

- `backend/` — **Python FastAPI + ML Pipeline**
  - `app/db.py` — Penyimpanan SQLite (`backend/data/sinyalbei.db`, mode WAL).
  - `app/idx_universe.py` — Indeks **IHSG (`^JKSE`)**, **45 bank terdaftar di BEI**, konstituen **LQ45 / blue-chip IDX**, serta catatan *survivorship bias* (`SRIL`, `WSKT`, `WIKA`).
  - `app/data_fetcher.py` — Pengunduh batch `yfinance` (default 5 tahun harian) + refresh kuotasi terbaru per emiten.
  - `app/features.py` — Rekayasa 20 fitur kausal (*zero look-ahead*: return, MA gap, RSI-14, MACD, ATR%, Bollinger Width, Z-score volume *lagged MA20*, OBV slope, beta/kekuatan relatif IHSG).
  - `app/models.py` — **XGBoost Regressor** + native **TreeSHAP** (`pred_contribs=True`), **Inductive Split CP & Sliding-Window Adaptive CP**, **Rolling Z-Score + Isolation Forest**, **ADWIN** *concept drift detector*, dan **5-Variant Walk-Forward Ablation Study** (`Naïve`, `XGBoost Only`, `XGBoost + CP`, `XGBoost + Volume Filter`, `XGBoost + CP + Volume Filter`).
  - `app/main.py` — REST API & penyaji build React SPA.
- `frontend/` — **React 18 + TypeScript (`.tsx`) + Vite**
  - 5 layar analitik: **Meja Keputusan**, **Screener Bank & BEI**, **Kalibrasi CP & ADWIN**, **Filter Anomali**, **Ablation & Backtest** + panel **Data & Training**.
- `docs/` — [VRD.md](docs/VRD.md), [ERD.md](docs/ERD.md), [USE_CASE.md](docs/USE_CASE.md).
- `backend/tests/test_pipeline.py` — Pengujian unit `pytest` (validasi *zero look-ahead leakage*, tick/lot BEI, deteksi drift ADWIN).

## Cara Menjalankan

```powershell
# 1. Jalankan backend Python (melayani API + build React di port 8000)
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Buka `http://127.0.0.1:8000` di browser.

Untuk pengembangan frontend dengan *hot-reload*:
```powershell
npm --prefix frontend run dev
```

Untuk menjalankan pengujian unit backend:
```powershell
backend\.venv\Scripts\python.exe -m pytest backend/tests/test_pipeline.py -v
```
