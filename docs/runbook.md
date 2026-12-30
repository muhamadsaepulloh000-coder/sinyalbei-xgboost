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
# atau: .\scripts.ps1 backup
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

## Evaluasi dan Promosi Model
- Job training yang berhasil tidak otomatis berarti model dipromosikan. Run baru berstatus `candidate` dan tidak menggantikan run incumbent yang dipakai endpoint latest, kecuali promotion gate lulus.
- Gate wajib memiliki incumbent yang dapat dibandingkan pada tanggal OOS dan jumlah sampel yang sama (minimal 30); MAE OOS kandidat harus lebih baik, coverage tidak boleh turun lebih dari 2,5 poin persentase, dan hasil backtest setelah biaya tidak boleh menurunkan return atau memperburuk max drawdown.
- Kandidat juga harus mengungguli baseline Naive Zero pada MAE. Jika baseline, incumbent, tanggal OOS, kalibrasi, atau bukti fee-aware tidak tersedia, keputusan fail-closed: simpan sebagai kandidat, jangan promosikan.
- Status `candidate` bukan kegagalan job training. Periksa `summary_json.promotion` untuk alasan keputusan; jangan ubah status menjadi `completed` secara manual tanpa evaluasi OOS yang sebanding.

## Batasan Data & SLO Target
- **Sumber data default:** Yahoo Finance (`.JK`, histori harian & delay ~15 menit). Tanpa Level-2/orderbook resmi BEI.
- `/api/health`, `/api/meta`, dan `/api/market/overview` melaporkan provider terakhir yang benar-benar tercatat beserta freshness dan status sync. Jika belum ada observasi tersimpan, sumber ditampilkan sebagai belum tercatat dan status menjadi degraded; konfigurasi saja bukan bukti provider sehat.
- Memilih `MARKET_DATA_PROVIDER=licensed` tanpa kedua credential resmi akan jatuh kembali ke Yahoo dan tersimpan sebagai `provider_fallback`. Credential yang ada belum mengaktifkan transport vendor: adapter licensed tetap menolak request sampai integrasi sesuai spesifikasi vendor tersedia.
- **SLO lokal:** `/api/health` < 200 ms p95; `/api/signals` < 500 ms p95; data dianggap **STALE** jika usia bar terakhir > 4 hari kalender.
- **Interpretasi sinyal:** Output `BUY / SELL / HOLD / NO TRADE` bersifat riset akademis pendukung keputusan, bukan saran investasi dan bukan eksekusi order otomatis.

## Smoke Test Provider Tanpa Menulis Database
Jalankan hanya jika host memiliki akses internet. Permintaan Yahoo dibatasi timeout 10 detik per request dan hanya menampilkan kode sumber/tanggal bar, bukan credential:
```powershell
Push-Location backend
try {
    .\.venv\Scripts\python.exe -c "from datetime import datetime, timedelta, timezone; from app.data.providers.yahoo_provider import YahooProvider; end=datetime.now(timezone.utc)+timedelta(days=1); start=end-timedelta(days=7); p=YahooProvider(); [(lambda d,t: print(t, d.index[-1].strftime('%Y-%m-%d') if not d.empty else 'EMPTY'))(p.fetch_history(t,start,end),t) for t in ('^JKSE','BBCA')]"
} finally {
    Pop-Location
}
```
- Hasil `EMPTY`, exception, atau timeout adalah kegagalan smoke test; jangan isi harga/bar secara manual atau mengubah guard kualitas agar terlihat hijau.
- Jangan mencoba melewati proteksi IDX. Uji provider berlisensi hanya setelah kontrak/API vendor resmi tersedia dan kredensial disetel oleh operator; jangan mencetak nilai credential ke terminal/log.
