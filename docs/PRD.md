# VRD — Visual & Product Requirements Document

**Judul Sistem:** Pengembangan Sistem Pendukung Keputusan Trading Saham Berbasis XGBoost dan Conformal Prediction dengan Deteksi Anomali Volume sebagai Filter Risiko di Bursa Efek Indonesia  
**Nama Produk / Modul UI:** SinyalBEI  
**Versi Dokumen:** 1.0  
**Bahasa Antarmuka:** Bahasa Indonesia (dengan istilah teknis baku pasar modal & statistik bila diperlukan)  
**Target Pembaca:** Peneliti/pengembang sistem (skripsi atau riset kuantitatif), analis saham ritel-institusional, serta desainer/engineer frontend-backend.

> **Catatan Cakupan "VRD":** Dokumen ini disusun sebagai **Visual Requirements Document** sekaligus memuat ringkasan kebutuhan bisnis dan produk (setara cakupan inti **BRD/PRD**) agar kebutuhan fungsional, aturan pasar modal Bursa Efek Indonesia (BEI), dan spesifikasi visual antarmuka terhubung langsung tanpa dokumen terpisah yang saling bertabrakan.

---

## 1. Tujuan, Latar Belakang & Batasan

### 1.1 Tujuan Utama
Model prediksi return berbasis *point estimate* (misalnya XGBoost murni) kerap memberi sinyal terlalu percaya diri saat rezim pasar berubah atau ketika saham di BEI mengalami lonjakan volume abnormal (akibat berita mendadak, *crossing*, *panic selling*, atau aktivitas spekulatif jangka pendek). **SinyalBEI** menggabungkan tiga lapisan untuk menghasilkan rekomendasi yang terukur dan dapat diaudit:

1. **XGBoost Regressor (Prediksi Arah & Besaran Return):** Memprediksi return log/persentase untuk horizon \(H \in \{1, 3, 5, 10\}\) hari bursa berdasarkan fitur teknikal, momentum, volatilitas, dan konteks indeks (IHSG/sektor).
2. **Conformal Prediction (Kuantifikasi Ketidakpastian Bebas Distribusi):** Membungkus prediksi titik XGBoost ke dalam interval prediksi \([L_t, U_t]\) dengan jaminan cakupan marginal teoretis \(\ge 1 - \alpha\) (default \(\alpha = 0{,}10\) atau tingkat kepercayaan 90%), sehingga pengguna melihat rentang risiko bawah dan atas secara eksplisit.
3. **Deteksi Anomali Volume (Filter Risiko Pra-Keputusan):** Mengombinasikan *Rolling Volume Z-Score* (20 hari bursa), rasio volume terhadap MA20, dan skor *Isolation Forest* (berbasis volume, rentang intraday, dan *price-volume divergence*). Anomali ekstrem menahan atau menurunkan tingkat sinyal agar keputusan tidak diambil saat likuiditas/aliran order tidak wajar.

### 1.2 Target Pengguna
| Persona | Konteks Penggunaan | Kebutuhan Utama |
|---|---|---|
| Trader Aktif / Analis Ritel BEI | Evaluasi harian pasca-penutupan bursa (*End-of-Day*, 16.30–22.00 WIB) | Mengetahui dalam < 5 detik saham mana yang lolos filter, lebar risiko `[L_t, U_t]`, dan ukuran lot sesuai batas kerugian |
| Peneliti Kuantitatif / Mahasiswa | Kalibrasi model, eksperimen ambang `α` dan `Z-score`, pengujian hipotesis | Melihat diagostik cakupan *empirical coverage*, distribusi *nonconformity score*, atribusi SHAP, dan perbandingan *walk-forward backtest* |
| Administrator / Operator Pipeline | Memantau kesehatan data OHLCV, jadwal inferensi harian, dan versi model | Audit status sinkronisasi data, pencatatan galat, serta aktivasi versi model produksi |

### 1.3 Goals, Non-Goals, dan Anti-Goals
- **Goals:**
  - Memberikan rekomendasi berbasis aturan transparan (`Beli terkendali`, `Tahan`, `Tunggu (anomali)`, `Hindari`) beserta alasan yang dapat ditelusuri ke skor XGBoost, lebar interval conformal, dan skor anomali.
  - Mematuhi mekanika perdagangan BEI (satuan 1 lot = 100 lembar, fraksi harga/tick size, batas ARA/ARB sebagai penanda peringatan, asumsi biaya transaksi beli/jual, dan tanggal penyelesaian T+2 sebagai konteks).
  - Menyajikan bukti empiris mengapa filter anomali volume menurunkan *maximum drawdown* melalui perbandingan langsung pada modul Backtest.
- **Non-Goals (Di luar cakupan v1):**
  - Tidak melakukan eksekusi order otomatis ke sekuritas/broker (*auto-trading*).
  - Tidak memproses *tick-by-tick orderbook* real-time Level 2 (fokus v1 adalah data harian EOD terkurasi).
  - Tidak berfungsi sebagai penasihat investasi resmi (seluruh layar wajib memuat penafian riset/simulasi).
- **Anti-Goals (Kegagalan produk walau secara teknis berjalan):**
  - Menampilkan "angka keyakinan 94%" palsu tanpa interval ketidakpastian conformal yang terkalibrasi.
  - Memakai visual gelap neon bergaya *crypto casino* atau hiasan *gradient* yang mengalihkan perhatian dari angka dan risiko.
  - Menghitung rekomendasi lot pecahan atau harga di luar fraksi tick BEI.

---

## 2. Pilihan Pendekatan Arsitektur UI & Prototipe

| Pendekatan | Kelebihan | Kekurangan | Keputusan |
|---|---|---|---|
| **A. React + Vite + Tailwind + Chart Library (Recharts/Lightweight Charts)** | Ekosistem komponen luas untuk aplikasi produksi penuh | Memerlukan instalasi dependensi besar (`node_modules`), build step, dan kustomisasi berat agar pita conformal + anomali hatch tidak tampak generik | Direkomendasikan untuk tahap implementasi produksi dengan backend FastAPI |
| **B. Modular HTML5 + CSS Design Tokens + ES Modules + HiDPI Canvas Engine** | Nol dependensi eksternal, 100% bisa dibuka luring, kontrol piksel penuh untuk grafik Candlestick + pita conformal + marker anomali + SHAP, serta sangat cepat diuji lewat Playwright | Routing & state dikelola manual tanpa framework reaktif | **Dipilih untuk prototipe UI v1** karena presisi visual finansial, keterbacaan kode, dan kesiapan verifikasi langsung |
| **C. Streamlit / Gradio Python** | Integrasi cepat ke notebook XGBoost | Sulit membangun layout *research ledger* padat dengan aksesibilitas keyboard, responsivitas mobile, dan kontrol visual bebas *template feel* | Tidak dipilih untuk antarmuka pengguna akhir |

---

## 3. Aturan Domain Bursa Efek Indonesia (BEI)

Aturan berikut dienkode langsung pada modul `legacy/vanilla-web/js/idx-rules.js` dan konsisten dengan struktur basis data pada `docs/ERD.md`:

### 3.1 Fraksi Harga (Tick Size BEI)
| Rentang Harga Saham | Fraksi Harga (Tick) |
|---|---|
| `< Rp 200` | Rp 1 |
| `Rp 200 – Rp 499` | Rp 2 |
| `Rp 500 – Rp 1.999` | Rp 5 |
| `Rp 2.000 – Rp 4.999` | Rp 10 |
| `≥ Rp 5.000` | Rp 25 |

Seluruh level harga yang dihitung sistem (prediksi titik, batas bawah `L_t`, batas atas `U_t`, *stop loss*) wajib dibulatkan ke tick valid BEI sebelum ditampilkan sebagai acuan eksekusi.

### 3.2 Satuan Perdagangan & Biaya Transaksi (Asumsi Default)
- **Satuan lot:** 1 lot = 100 lembar saham. Perhitungan jumlah lot selalu dibulatkan ke bawah (`Math.floor`) agar tidak melampaui batas risiko modal.
- **Biaya beli default:** `0,15%` (brokerage + levy IDX/KPEI/KSEI).
- **Biaya jual default:** `0,25%` (termasuk PPh final 0,10%).
- **Settlement:** T+2 (ditampilkan sebagai catatan konteks modal tersedia).
- **Status papan/filter suspensi:** Emiten berstatus `suspensi` atau *data stale* otomatis diblokir dari rekomendasi beli.

### 3.3 Logika Keputusan Terpadu (Risk-Gated Decision Engine)
Evaluasi dilakukan berurutan:
1. **Gerbang Data & Anomali Volume (Hard Risk Filter):**
   - Jika `status_emiten ≠ aktif` → **`Diblokir`** (alasan: suspensi / data tidak mutakhir).
   - Jika `|z_volume| ≥ threshold_z_block` (default `2,5`) **ATAU** `iforest_score ≥ threshold_if` (default `0,65`) → **`Diblokir`** (`Tunggu (anomali)`), terlepas dari seberapa tinggi prediksi return XGBoost.
   - Jika `1,8 ≤ |z_volume| < threshold_z_block` **ATAU** `0,50 ≤ iforest_score < threshold_if` → **`Waspada`** (ukuran posisi dipangkas 50%).
2. **Gerbang Prediksi XGBoost + Conformal Prediction:**
   - Prediksi return \(\hat{r}_t\) menghasilkan rentang \([L_t, U_t] = [\hat{r}_t - \hat{q}(\alpha), \hat{r}_t + \hat{q}(\alpha)]\) (atau interval asimetris CQR bila mode CQR aktif).
   - Lebar interval \(\text{width}_t = U_t - L_t\). Jika \(\text{width}_t > 12\%\) untuk horizon 5H, status diturunkan minimal ke **`Waspada`** karena ketidakpastian terlalu lebar.
   - Jika **Lolos filter anomali**, `L_t > -1,5%`, `ŷ > +1,5%` (melampaui biaya round-trip `0,40%` + margin aman), dan `rasio ekspektasi/risiko ≥ 1,0` → **`Beli terkendali`**.
   - Jika `ŷ < -1,5%` dan `U_t < +1,0%` → **`Hindari`** (atau pertimbangkan *defensive exit*).
   - Kondisi di luar kedua batas di atas → **`Tahan`**.

---

## 4. Kebutuhan Fungsional & Traceability ke Layar UI

| ID | Kebutuhan Fungsional | Prioritas | Layar UI | Entitas ERD Terkait |
|---|---|---|---|---|
| FR-01 | Menampilkan watchlist emiten LQ45/IDX80 dengan pencarian ticker/sektor dan filter status gerbang risiko | Wajib | Meja Keputusan | `issuers`, `daily_ohlcv`, `decision_signals` |
| FR-02 | Menampilkan grafik Candlestick OHLC historis dengan overlay prediksi XGBoost dan pita interval Conformal Prediction (`H+1..H+10`) | Wajib | Meja Keputusan | `daily_ohlcv`, `model_predictions`, `conformal_intervals` |
| FR-03 | Mengubah tingkat signifikansi `α` (`0,05 / 0,10 / 0,20`) secara global sehingga lebar pita CP, kuantil `q̂(α)`, keputusan sinyal, dan ukuran lot ikut terhitung ulang | Wajib | Topbar Global, Meja Keputusan, Kalibrasi CP | `conformal_calibrations`, `conformal_intervals`, `decision_signals` |
| FR-04 | Menampilkan sub-grafik volume harian (lot) beserta ambang batas anomali Z-score dan penanda visual lonjakan tidak wajar | Wajib | Meja Keputusan, Filter Anomali | `volume_anomaly_logs`, `daily_ohlcv` |
| FR-05 | Menampilkan atribusi fitur utama (nilai SHAP) yang mendorong prediksi XGBoost positif/negatif per emiten | Wajib | Meja Keputusan | `feature_attributions`, `feature_snapshots` |
| FR-06 | Menyediakan kalkulator ukuran posisi BEI (modal, risiko %, harga masuk, stop loss berbasis batas bawah CP atau kuantil risiko bawah `q̂⁻` jika `L_t` terlalu dekat dengan spot, jumlah lot, dan biaya transaksi) | Wajib | Meja Keputusan | `decision_signals`, `issuers`, `risk_rules` |
| FR-07 | Menyediakan screener tabel harian yang dapat diurutkan, difilter multi-kriteria, dan diekspor ke CSV | Wajib | Screener Harian | `decision_signals`, `model_predictions`, `volume_anomaly_logs` |
| FR-08 | Menampilkan kurva kalibrasi (*empirical coverage* vs target `1 - α`), histogram *nonconformity score*, dan tabel komparasi model baseline vs XGBoost + CP | Wajib | Kalibrasi Conformal | `conformal_calibrations`, `model_versions`, `evaluation_metrics` |
| FR-09 | Mengatur ulang ambang `Z-score` dan `Isolation Forest` untuk simulasi dampak sensitivitas filter anomali secara interaktif | Wajib | Filter Anomali Volume | `risk_rules`, `volume_anomaly_logs` |
| FR-10 | Menampilkan hasil *walk-forward backtest* (kurva ekuitas vs IHSG, drawdown, biaya transaksi on/off, dan jurnal transaksi) | Wajib | Simulasi & Backtest | `backtest_runs`, `backtest_trades` |
| FR-11 | Menampilkan status versi model, konfigurasi hyperparameter XGBoost, dan simulasi pemicu inferensi harian | Penting | Panel Pipeline & Model | `model_versions`, `pipeline_runs`, `risk_rules` |

### Kebutuhan Non-Fungsional (NFR)
- **Kinerja:** Render awal UI < 1 detik lokal; perpindahan ticker dan penggantian `α` < 50 ms tanpa *layout shift* (CLS = 0).
- **Keterlacakan & Audit:** Setiap sinyal menyimpan referensi `model_version_id`, `calibration_id`, dan `rule_id` yang menghasilkannya.
- **Keandalan Data (Produksi):** Deteksi data OHLCV hilang, harga nol/negatif, atau *corporate action* belum disesuaikan (*split/right issue*).
- **Aksesibilitas:** Kontras teks minimal WCAG AA `4,5:1`; informasi arah harga & anomali **tidak hanya mengandalkan warna** (mendukung candle berongga vs penuh, garis putus-putus vs solid, segitiga penanda anomali, dan label teks); navigasi keyboard penuh (`↑/↓`, `←/→`, `+/-`, `1–5`, `Esc`).
- **Responsivitas:** Layout tervalidasi tanpa *horizontal overflow* di viewport `375px`, `768px`, `1024px`, dan `1440px`.

---

## 5. Spesifikasi Visual & Sistem Desain (Anti-AI-Slop)

### 5.1 Hasil Riset Desain (`ui-ux-pro-max`) & Review Kritis
Query basis data `ui-ux-pro-max` merekomendasikan:
- Gaya **Data-Dense Dashboard** (grid 12 kolom, ruang padat terstruktur, header tabel lengket, angka tabular).
- Referensi palet **Research Lab / Institutional** (latar putih/abu dingin, navy institusional `#1E3A5F`, aksen peringatan hangat).
- Tipografi **IBM Plex Sans** (`Financial Trust`).
- Aturan grafik **Time-Series Forecast** (aktual solid, prediksi putus-putus, pita tipis + tabel fallback), **Anomaly Detection** (penanda bentuk berbeda + label teks), dan **Stock OHLC** (opsi filled vs hollow candle).

**Evaluasi Kritis (Two-Pass Self-Review):**
Hasil default `--design-system` awalnya menawarkan *Dark Mode OLED* (`#020617`) dengan aksen hijau neon (`#22C55E`). Desain tersebut **ditolak** karena menjadi klise aplikasi trading/AI yang umum dan melelahkan saat membaca tabel angka & narasi riset berjam-jam. Sebagai gantinya, SinyalBEI menggunakan estetika **Swiss Institutional Research Ledger** bernuansa terang dingin seperti laporan riset institusional pasar modal (Refinitiv Workspace Light / laporan evaluasi BEI), tanpa efek *glassmorphism*, tanpa *gradient wash*, tanpa bayangan seragam di bawah setiap kartu, tanpa label huruf kapital penuh yang direnggangkan (*all-caps eyebrow*), tanpa meta string bertitik tengah (`A · B · C`), dan tanpa tanda panah `→` dekoratif pada tombol.

### 5.2 Token Warna Semantik
| Token CSS | Nilai Hex | Peran Visual | Rasio Kontras di `#FFFFFF` |
|---|---|---|---|
| `--paper` | `#F2F4F7` | Latar kanvas aplikasi dan rel daftar pantau | — |
| `--surface` | `#FFFFFF` | Bidang kerja utama, tabel, dan grafik | — |
| `--surface-subtle` | `#F8FAFC` | Latar header tabel, baris terpilih ringan, dan panel input | — |
| `--border` | `#D3DBE4` | Garis pemisah struktural 1px antar-bidang | — |
| `--border-strong` | `#AEBAC9` | Garis batas tombol, input aktif, dan header tabel | — |
| `--ink` | `#121923` | Teks utama, ticker, dan nilai harga | `17,4:1` |
| `--ink-muted` | `#4E5D70` | Teks sekunder, keterangan sumbu, dan sub-judul | `6,6:1` |
| `--navy` | `#1B365D` | Identitas utama, tab aktif, garis prediksi XGBoost, dan focus ring | `11,9:1` |
| `--navy-soft` | `#E9EEF5` | Latar halus pita Conformal Prediction dan baris aktif | — |
| `--bull` | `#0D6B58` | Return positif, status lolos filter, candle bullish | `6,3:1` |
| `--bull-bg` | `#E6F4F0` | Latar badge status positif | — |
| `--bear` | `#A62626` | Return negatif, status diblokir, candle bearish | `6,7:1` |
| `--bear-bg` | `#FCECEB` | Latar badge status blokir | — |
| `--warn` | `#965A06` | Status waspada, anomali sedang, batas ambang Z-score | `5,3:1` |
| `--warn-bg` | `#FDF3E3` | Latar badge status waspada | — |

### 5.3 Tipografi & Skala
- **Keluarga utama (`--font-sans`):** `"IBM Plex Sans", "Segoe UI", system-ui, -apple-system, sans-serif` untuk seluruh judul, navigasi, header tabel, teks bantu, badge, dan tombol. Seluruh label menggunakan **sentence case** alami (kecuali singkatan baku seperti `BEI`, `IHSG`, `XGBoost`, `SHAP`, `CP`, `ARA/ARB`, dan kode saham 4 huruf).
- **Keluarga angka (`--font-mono`):** `"IBM Plex Mono", "Cascadia Mono", Consolas, monospace` **hanya** untuk kolom angka harga, lot, persentase interval, Z-score, metrik kalibrasi, dan tanggal ISO agar seluruh kolom sejajar dengan `font-variant-numeric: tabular-nums`.
- **Skala ukuran:**
  - Judul emiten aktif: `22px` / weight `600` / line-height `1,25`
  - Harga spot emiten: `28px` / weight `600` / `tabular-nums`
  - Judul panel & seksi: `14px` / weight `600`
  - Isi tabel & kontrol: `13px` / weight `400–500`
  - Metadata & sumbu grafik: `12px` / weight `400` (tidak ada teks utama di bawah `12px` demi keterbacaan)

### 5.4 Struktur Layout & Wireframe Konseptual (Desktop ≥ 1180px)
```text
┌────────────────────────────────────────────────────────────────────────────┐
│ [SinyalBEI]   Meja Keputusan | Screener | Kalibrasi CP | Anomali | Backtest│
│               [α = 10% (90% CP)]  [EOD: 23 Des 2026]  [Pipeline & Model]   │
├──────────────────────┬─────────────────────────────────────────────────────┤
│ Daftar Pantau (12)   │ BBCA   Bank Central Asia Tbk.   [Beli terkendali]   │
│ [Cari ticker/sektor] │ Rp 9.875  +1,28% (+Rp 125)  Perbankan  Likuiditas T │
│ [Semua|Lolos|Waspada │─────────────────────────────────────────────────────┤
│  |Diblokir]          │ Ringkasan Keputusan: Prediksi H+5 | Rentang CP 90%  │
│                      │ Skor Anomali Volume | Rasio Risiko/Imbal Hasil      │
│ ▸ BBCA  9.875  Lolos │─────────────────────────────────────────────────────┤
│   BBRI  4.620  Wasp. │ Grafik Harga, Prediksi XGBoost & Pita Conformal     │
│   BMRI  6.450  Lolos │ [H+1][H+3][H+5][H+10] [Mode Candle: Solid/Berongga] │
│   TLKM  2.980  Blok. │ [Zoom -][Zoom +][Reset]                             │
│   ASII  5.125  Lolos │   (Candlestick OHLC + dashed forecast + shaded CP)  │
│   ...                │─────────────────────────────────────────────────────┤
│                      │ Sub-grafik Volume Harian (Lot) & Ambang Z-Score     │
│                      ├───────────────────────────┬─────────────────────────┤
│                      │ Atribusi Fitur (SHAP)     │ Kalkulator Posisi BEI   │
│                      │ (Diverging bar chart)     │ Modal, Risiko, Lot, Fee │
│                      ├───────────────────────────┴─────────────────────────┤
│                      │ Tabel Angka Proyeksi & Sinyal 10 Hari Terakhir      │
└──────────────────────┴─────────────────────────────────────────────────────┘
```

- **Perataan (*Alignment*):** Teks dan nama emiten rata kiri; seluruh nilai numerik di tabel (harga, return, lot, Z-score, RMSE, drawdown) rata kanan dengan `tabular-nums`.
- **Kedalaman & Border:** Tanpa `box-shadow` dekoratif pada panel statis. Hirarki visual dibangun oleh perbedaan kontras warna tipis (`--paper` vs `--surface`) dan garis `1px solid --border`. Radius dibatasi tegas: `6px` panel utama, `4px` tombol/input/badge, `0px` pada pemisah baris tabel.
- **Gerak (*Motion*):** Tanpa animasi *fade-slide* otomatis pada tiap seksi. Transisi hanya merespons aksi pengguna (`150ms ease` pada hover baris, tab, dan pembukaan drawer). Menghormati `@media (prefers-reduced-motion: reduce)`.

### 5.5 Pola State Kosong, Error, & Interaksi Kritis
- **Pencarian nihil di Watchlist/Screener:** Menampilkan pesan operasional jelas ("Tidak ada emiten yang cocok dengan filter aktif") disertai tombol tunggal `Reset filter`.
- **Anomali volume memblokir sinyal beli:** Panel keputusan menampilkan alasan kuantitatif spesifik (mis. "Volume 3,42σ di atas rata-rata 20 hari dan skor Isolation Forest 0,78 melewati batas 0,65"), bukan sekadar label merah.
- **Data harga stale / emiten suspensi:** Seluruh kalkulator ukuran lot menampilkan status peringatan bahwa estimasi ditahan sampai data bursa aktif kembali.
- **Fallback aksesibel untuk grafik:** Di bawah grafik utama selalu tersedia tabel numerik horizon `H+1..H+10` dan ringkasan naratif ketidakpastian sehingga pembaca layar (*screen reader*) maupun pengguna tabel tidak bergantung pada hover mouse.
- **Aksi konsisten:** Tombol `Ekspor CSV` menghasilkan notifikasi singkat `CSV diunduh`; tombol `Jalankan simulasi inferensi` memperbarui status ke `Inferensi selesai` dengan cap waktu.

---

## 6. Catatan Asumsi Riset & Konfigurasi Prototipe
- Data OHLCV, nilai prediksi, kuantil conformal, SHAP, dan log anomali pada prototipe UI (`legacy/vanilla-web/js/data.js`) adalah **data sintetis deterministik yang realistis** meniru karakteristik harga, fraksi tick, dan volatilitas 12 saham IDX LQ45/IDX80 periode Juli–Desember 2026 untuk keperluan demonstrasi antarmuka dan validasi alur kerja.
- Seluruh rumus fraksi tick, pembulatan lot (100 lembar), fee transaksi (`0,15%` beli / `0,25%` jual), recalc pita conformal saat `α` berubah, dan logika filter risiko anomali dijalankan secara nyata di browser melalui `legacy/vanilla-web/js/idx-rules.js`.
- Untuk produksi penuh, sumber data direkomendasikan dari feed EOD resmi BEI / vendor berlisensi (bukan *scraping* melanggar ToS), disimpan pada PostgreSQL + TimescaleDB sesuai `docs/ERD.md`.
