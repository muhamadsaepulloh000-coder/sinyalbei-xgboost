# SinyalBEI v2 — Riset dan Decision-Support BEI

SinyalBEI adalah aplikasi riset dan pendukung keputusan untuk saham Bursa Efek Indonesia
(BEI/IDX), menggunakan Python (FastAPI, SQLite, XGBoost, Conformal Prediction, Isolation
Forest, ADWIN) dan React + TypeScript.

> **Data dan batasan:** Data Yahoo Finance (`.JK`) dapat tertunda sekitar 15 menit saat jam
> bursa atau hanya tersedia sebagai data akhir hari (EOD). Feed live di bawah lima detik,
> berita perusahaan, dan Level-2/order-flow berbayar tidak terintegrasi. Hak display dan
> redistribusi data publik belum diverifikasi. Output adalah riset/decision-support, bukan
> saran investasi, jaminan akurasi/profit, atau eksekusi order.

## Struktur

- `backend/app/` — API, market-data ingestion, domain rules, model pipeline, SQLite, and job status.
- `backend/data/sinyalbei.db` — Local SQLite database; keep this path unchanged.
- `backend/models/` — Local model artifacts; not committed.
- `frontend/src/` — React 18 + TypeScript application and Vite entry point.
- `frontend/dist/` — Production build served by FastAPI.
- `backend/tests/` — pytest suite.
- `docs/` — [architecture](docs/architecture.md), [runbook](docs/runbook.md),
  [data contract](docs/data-contract.md), [ERD](docs/ERD.md), and [use cases](docs/USE_CASE.md).

## Menjalankan

```powershell
.\scripts.ps1 dev
```

Buka `http://127.0.0.1:8000`. Untuk frontend hot-reload, jalankan perintah berikut di
terminal terpisah setelah backend aktif:

```powershell
npm --prefix frontend run dev
```

## Test dan build

```powershell
.\scripts.ps1 test
.\scripts.ps1 build
```

Konfigurasi tool Python dan dependency dikelola di `pyproject.toml`; dependency runtime
tetap bersumber dari `backend/requirements.txt`. Lihat [runbook](docs/runbook.md) untuk
instalasi, backup database, dan troubleshooting.
