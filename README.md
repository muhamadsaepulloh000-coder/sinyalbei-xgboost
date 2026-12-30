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

```text
XGBoost/
├── backend/                    # FastAPI + Python pipeline
│   ├── app/                    # api/, core/, data/, db/migrations/, domain/, jobs/, ml/, backtest/
│   ├── data/sinyalbei.db       # Local SQLite database (path tetap)
│   ├── models/                 # Model artifacts (tidak di-commit)
│   ├── backups/                # Database backups
│   └── tests/                  # pytest: unit/ & integration/
├── frontend/                   # React 18 + TypeScript (Vite)
│   ├── src/                    # App.tsx, api.ts, types.ts, components/, features/
│   ├── dist/                   # Production build yang disajikan FastAPI (path tetap)
│   └── tests/e2e/              # Playwright smoke & screenshot scripts
├── docs/                       # architecture, runbook, data-contract, ERD, PRD, USE_CASE, ADR/
├── legacy/vanilla-web/         # Arsip prototipe UI v1 (tidak dipakai runtime)
├── scripts/backup_db.ps1       # Backup SQLite online (retensi 10)
├── scripts.ps1                 # dev | test | build | backup
├── pyproject.toml              # Konfigurasi pytest, Ruff, dan packaging
└── .env.example                # Template variabel lingkungan (tanpa secret)
```

Lihat [architecture](docs/architecture.md), [runbook](docs/runbook.md),
[data contract](docs/data-contract.md), [ERD](docs/ERD.md), dan [use cases](docs/USE_CASE.md).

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
