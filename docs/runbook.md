# Runbook Operasional SinyalBEI

## Prasyarat
- Windows PowerShell
- Python 3.11+ dengan virtual environment `backend\.venv`
- Node.js 20+ dan npm untuk build frontend React/TypeScript

## Menjalankan Aplikasi (Mode Lokal / Embedded Queue)
```powershell
.\scripts.ps1 dev
```
API dan build React disajikan di `http://127.0.0.1:8000`.

## Menjalankan Worker Antrean Terpisah (Direkomendasikan untuk Produksi)
Set environment variable `PIPELINE_WORKER_MODE=external` pada proses API, lalu jalankan worker di terminal terpisah:
```powershell
$env:PIPELINE_WORKER_MODE = "external"
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```
```powershell
# Terminal 2 — Worker antrean SQLite persisten
backend\.venv\Scripts\python.exe -m app.jobs.worker
```

## Autentikasi & RBAC
- `ADMIN_API_TOKEN` / `INTERNAL_API_TOKEN`: akses penuh (`sync`, `train`, `infer`, `portfolio`).
- `RESEARCHER_API_TOKEN`: akses `infer` model dan eksperimen.
- Saat `ENVIRONMENT=development` dan tidak ada token dikonfigurasi, loopback lokal (`127.0.0.1`, `localhost`) tetap diizinkan untuk pengujian lokal. Di `ENVIRONMENT=production`, seluruh endpoint sensitif menolak akses tanpa token.
- Kirim token lewat header `Authorization: Bearer <token>` atau `X-Internal-Token: <token>`.

## Backup & Restore Database SQLite
Backup aman (menggunakan SQLite online `.backup` API agar konsisten walau mode WAL aktif, default retensi 10 file terbaru):
```powershell
.\scripts\backup_db.ps1
```
Restore dari file backup:
```powershell
# 1. Hentikan proses API dan worker
# 2. Simpan salinan file aktif untuk jaga-jaga
Copy-Item backend\data\sinyalbei.db backend\data\sinyalbei.before-restore.db
# 3. Pulihkan snapshot backup
Copy-Item backend\backups\sinyalbei-YYYYMMDDTHHMMSSZ.db backend\data\sinyalbei.db -Force
Remove-Item backend\data\sinyalbei.db-wal, backend\data\sinyalbei.db-shm -ErrorAction SilentlyContinue
# 4. Jalankan ulang API dan periksa GET /api/health
```

## Pengujian & Build
```powershell
backend\.venv\Scripts\python.exe -m ruff check backend/app backend/tests
backend\.venv\Scripts\python.exe -m pytest backend/tests -v
npm --prefix frontend run build
```

## Batasan Data & SLO Target
- **Sumber data default:** Yahoo Finance (`.JK`, histori harian & delay ~15 menit). Tanpa Level-2/orderbook resmi BEI.
- **SLO lokal:** `/api/health` < 200 ms p95; `/api/signals` < 500 ms p95; data dianggap **STALE** jika usia bar terakhir > 4 hari kalender.
- **Interpretasi sinyal:** Output `BUY / SELL / HOLD / NO TRADE` bersifat riset akademis pendukung keputusan, bukan saran investasi dan bukan eksekusi order otomatis.
