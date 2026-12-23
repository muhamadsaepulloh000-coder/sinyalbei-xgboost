# Use Case Specification — SinyalBEI

**Sistem:** Sistem Pendukung Keputusan Trading Saham Berbasis XGBoost dan Conformal Prediction dengan Deteksi Anomali Volume sebagai Filter Risiko di Bursa Efek Indonesia  
**Versi:** 1.0

---

## 1. Daftar Aktor

| Aktor | Tipe | Deskripsi |
|---|---|---|
| **Trader / Analis Saham** | Primer (Manusia) | Menggunakan meja keputusan, screener harian, monitor anomali volume, dan kalkulator lot BEI untuk mendukung keputusan manual. |
| **Peneliti Kuantitatif** | Primer (Manusia) | Memvalidasi kalibrasi Conformal Prediction, membandingkan metrik XGBoost vs model baseline, menguji sensitivitas ambang risiko, dan menjalankan *walk-forward backtest*. |
| **Administrator / Operator** | Primer (Manusia) | Mengelola status data emiten, memantau jalannya pipeline EOD, mengelola versi model produksi, dan mengaudit aturan risiko. |
| **Penjadwal & Feed Data BEI** | Sekunder (Sistem) | Layanan eksternal/scheduler harian (mis. pukul 17.00 WIB setelah penutupan pasar) yang memasok data OHLCV EOD dan memicu inferensi otomatis. |

---

## 2. Diagram Use Case (Mermaid)

> Mermaid belum memiliki sintaks UML Use Case murni, sehingga diagram berikut menggunakan `flowchart LR` terstruktur yang memetakan batas sistem, aktor, relasi `<<include>>`, dan `<<extend>>`.

```mermaid
flowchart LR
    T(["Trader / Analis"])
    R(["Peneliti Kuantitatif"])
    A(["Admin / Operator"])
    F(["Feed Data BEI & Scheduler"])

    subgraph SYS["Batas Sistem SinyalBEI"]
        UC01["UC-01: Pantau Daftar Pantau & Filter Risiko"]
        UC02["UC-02: Analisis Prediksi XGBoost & Pita Conformal"]
        UC03["UC-03: Tinjau Atribusi Fitur SHAP"]
        UC04["UC-04: Hitung Ukuran Posisi & Lot BEI"]
        UC05["UC-05: Saring & Ekspor Screener Harian"]
        UC06["UC-06: Atur Tingkat Signifikansi α (CP)"]
        UC07["UC-07: Evaluasi Log Anomali Volume"]
        UC08["UC-08: Simulasi Ambang Risiko (Z / IF)"]
        UC09["UC-09: Audit Diagnostik Kalibrasi CP"]
        UC10["UC-10: Jalankan & Bandingkan Walk-Forward Backtest"]
        UC11["UC-11: Ingest Data OHLCV & Ekstraksi Fitur EOD"]
        UC12["UC-12: Latih, Kalibrasi & Aktifkan Versi Model"]
        UC13["UC-13: Pantau & Picu Pipeline Inferensi Harian"]
    end

    T --> UC01
    T --> UC02
    T --> UC04
    T --> UC05
    T --> UC06
    T --> UC07

    R --> UC02
    R --> UC03
    R --> UC06
    R --> UC08
    R --> UC09
    R --> UC10
    R --> UC12

    A --> UC11
    A --> UC12
    A --> UC13
    F --> UC11
    F --> UC13

    UC02 -.->|"<<include>>"| UC03
    UC02 -.->|"<<include>>"| UC07
    UC06 -.->|"<<extend>>"| UC02
    UC08 -.->|"<<extend>>"| UC07
    UC13 -.->|"<<include>>"| UC11
```

---

## 3. Matriks Hak Akses (RBAC)

| Use Case | Trader / Analis | Peneliti Kuantitatif | Admin / Operator | Feed / Scheduler |
|---|:-:|:-:|:-:|:-:|
| UC-01 s.d. UC-07 (Analisis, Screener, Kalkulator, Log Anomali) | Ya | Ya | Ya | — |
| UC-08 (Simulasi Ambang Risiko lokal/sesi) | Baca / Simulasi | Ya (Simpan Skenario) | Ya (Ubah Aturan Aktif) | — |
| UC-09 & UC-10 (Kalibrasi CP & Backtest) | Baca | Ya | Ya | — |
| UC-11 & UC-13 (Ingest EOD & Pipeline Inferensi) | — | Baca Log | Ya | Ya (Otomatis) |
| UC-12 (Registrasi & Promosi Versi Model) | — | Usulkan | Ya (Aktivasi Produksi) | — |

---

## 4. Spesifikasi Detail Use Case Utama

### UC-02: Analisis Prediksi XGBoost & Pita Conformal
- **Aktor:** Trader / Analis, Peneliti Kuantitatif.
- **Prakondisi:** Data OHLCV emiten sampai hari bursa terakhir tersedia; prediksi XGBoost dan kuantil kalibrasi `q̂(α)` sudah terhitung.
- **Alur Utama:**
  1. Pengguna memilih kode emiten dari daftar pantau atau screener (mis. `BBCA`).
  2. Sistem memuat grafik candlestick OHLC historis, garis putus-putus proyeksi XGBoost untuk horizon terpilih (`H+1`, `H+3`, `H+5`, `H+10`), serta pita interval Conformal Prediction `[L_t, U_t]`.
  3. Sistem menyinkronkan sub-grafik volume harian (lot) beserta garis rata-rata MA20 dan ambang batas anomali Z-score.
  4. Sistem menampilkan ringkasan keputusan (`Beli terkendali`, `Tahan`, `Tunggu (anomali)`, atau `Hindari`), alasan tertulis, nilai SHAP fitur dominan (`UC-03`), dan tabel angka proyeksi fallback yang ramah keyboard/screen reader.
  5. Pengguna menyorot candle atau memakai tombol panah keyboard `←/→` untuk memeriksa rincian OHLC, volume, dan skor anomali di tanggal tertentu.
- **Alur Alternatif:**
  - *A1 — Ganti Horizon Proyeksi:* Pengguna menekan `H+1 / H+3 / H+5 / H+10`; sistem memperbarui pita conformal, rasio imbal hasil/risiko, dan keputusan tanpa memuat ulang halaman.
  - *A2 — Ganti Mode Candle:* Pengguna mengaktifkan `Berongga` agar candle naik/turun dibedakan oleh bentuk (selain warna).
- **Eksepsi:**
  - *E1 — Data Tidak Lengkap / Suspensi:* Jika `trading_status ≠ aktif`, grafik menampilkan catatan status dan keputusan otomatis dikunci ke `Diblokir`.
- **Pascakondisi:** Pengguna memahami ekspektasi arah, rentang ketidakpastian terkalibrasi, serta status filter risiko sebelum melakukan simulasi lot.

### UC-04: Hitung Ukuran Posisi & Lot BEI
- **Aktor:** Trader / Analis.
- **Prakondisi:** Pengguna membuka emiten aktif di Meja Keputusan.
- **Alur Utama:**
  1. Pengguna memasukkan total modal portofolio (Rp) dan toleransi risiko maksimal per transaksi (%).
  2. Sistem mengusulkan harga masuk (penutupan terakhir yang dibulatkan ke tick BEI) dan *stop loss* otomatis berbasis batas bawah Conformal Prediction `L_t` (juga dibulatkan ke tick BEI).
  3. Jika status filter anomali adalah `Waspada`, sistem memangkas batas risiko efektif sebesar 50% secara transparan (`size_multiplier = 0,50`). Jika `Diblokir`, jumlah lot rekomendasi dikunci menjadi `0`.
  4. Sistem menghitung jumlah lot maksimal (`Math.floor(risiko_rp / (jarak_rugi_per_lembar * 100))`), nilai bruto, estimasi biaya beli `0,15%`, estimasi biaya jual `0,25%`, serta potensi rugi bersih maksimal.
- **Eksepsi:**
  - *E1 — Stop Loss ≥ Harga Masuk:* Sistem menolak kalkulasi, menampilkan pesan koreksi spesifik, dan mengunci rekomendasi lot ke `0`.
  - *E2 — Modal Tidak Cukup untuk 1 Lot:* Sistem menampilkan keterangan bahwa nilai 1 lot melebihi batas anggaran atau batas risiko transaksi.

### UC-05: Saring & Ekspor Screener Harian
- **Aktor:** Trader / Analis.
- **Prakondisi:** Sinyal harian untuk seluruh emiten dalam universe (LQ45/IDX80) sudah tersedia.
- **Alur Utama:**
  1. Pengguna membuka tab `Screener Harian`.
  2. Pengguna memfilter berdasarkan sektor, keputusan (`Beli terkendali`, `Tahan`, `Tunggu (anomali)`, `Hindari`), status anomali, atau batas lebar interval CP.
  3. Pengguna mengurutkan kolom (mis. rasio reward-to-risk tertinggi atau prediksi H+5 tertinggi).
  4. Pengguna mengklik satu baris emiten untuk berpindah langsung ke `UC-02` (`Meja Keputusan`), atau menekan `Ekspor CSV` untuk mengunduh hasil terfilter beserta cap waktu `as_of_date` dan nilai `α`.

### UC-06: Atur Tingkat Signifikansi α (Conformal Prediction)
- **Aktor:** Trader / Analis, Peneliti Kuantitatif.
- **Alur Utama:**
  1. Pengguna memilih tingkat signifikansi global `α = 0,05` (kepercayaan 95%), `α = 0,10` (90%), atau `α = 0,20` (80%) pada topbar.
  2. Sistem mengambil kuantil `q̂(α)` hasil kalibrasi, lalu menghitung ulang seluruh batas `[L_t, U_t]`, lebar interval, keputusan gerbang risiko, visual pita grafik, histogram *nonconformity score*, dan ukuran lot.
  3. Sistem menampilkan dampak langsung perubahan `α` (mis. `α = 0,05` memperlebar rentang risiko sehingga beberapa sinyal beralih dari `Beli terkendali` ke `Waspada`/`Tahan`).

### UC-08: Simulasi Ambang Risiko Anomali Volume (Z-Score & Isolation Forest)
- **Aktor:** Peneliti Kuantitatif, Admin / Operator.
- **Alur Utama:**
  1. Pengguna membuka tab `Filter Anomali Volume`.
  2. Pengguna menggeser ambang batas `Z-score blokir` (mis. dari `2,5` ke `2,0` atau `3,0`) dan `Skor Isolation Forest blokir` (mis. `0,65`).
  3. Sistem secara langsung mengklasifikasikan ulang seluruh emiten dan titik pada scatter plot (`|Return Harian|` vs `Z-Score Volume`), serta menampilkan ringkasan berapa sinyal yang tertahan versus lolos.
- **Pascakondisi:** Pada prototipe UI, perubahan berlaku pada sesi aktif dengan tombol `Kembalikan default` untuk reset aturan. Pada produksi, perubahan permanen hanya dapat disimpan oleh peran `Admin` ke tabel `risk_rules`.

### UC-09: Audit Diagnostik Kalibrasi Conformal Prediction
- **Aktor:** Peneliti Kuantitatif.
- **Alur Utama:**
  1. Pengguna membuka tab `Kalibrasi CP`.
  2. Sistem menampilkan grafik *Empirical Coverage vs Target Coverage* (`1 - α`) untuk metode `Split CP` dan `CQR` lintas horizon.
  3. Sistem menampilkan histogram *nonconformity score* beserta garis potong kuantil `q̂(α)`.
  4. Pengguna memeriksa tabel perbandingan performa antar-model (`Naive`, `ARIMA`, `Random Forest`, `XGBoost murni`, `XGBoost + Split CP`, `XGBoost + CQR + Filter Volume`) dan indikator *coverage drift* 60 hari terakhir.

### UC-10: Jalankan & Bandingkan Walk-Forward Backtest
- **Aktor:** Peneliti Kuantitatif.
- **Alur Utama:**
  1. Pengguna membuka tab `Simulasi & Backtest`.
  2. Pengguna memilih jendela periode (`2024`, `2025`, `2026`, `Semua`) dan opsi `Termasuk biaya transaksi BEI (0,15% / 0,25%)`.
  3. Sistem membandingkan kurva ekuitas kumulatif dan *underwater drawdown* antara `IHSG`, `XGBoost tanpa filter`, `XGBoost + Sizing CP`, dan `XGBoost + CP + Filter Anomali Volume`.
  4. Pengguna meninjau metrik return total, Sharpe ratio, max drawdown, win rate, serta jurnal transaksi beserta alasan keluar (`Target tercapai`, `Stop loss CP`, `Time-stop H+5`, `Batal anomali`).

### UC-13: Pantau & Picu Pipeline Inferensi Harian
- **Aktor:** Admin / Operator, Scheduler.
- **Prakondisi:** Data EOD bursa untuk tanggal transaksi `t` telah tersedia dari penyedia feed.
- **Alur Utama:**
  1. Operator membuka panel `Pipeline & Model` di topbar untuk memeriksa status `model_version` aktif, tanggal kalibrasi terakhir, dan riwayat `pipeline_runs`.
  2. Operator menekan `Jalankan inferensi harian` (simulasi di prototipe UI).
  3. Sistem menampilkan tahapan berurutan: `Ingest OHLCV` → `Ekstraksi fitur` → `Deteksi anomali volume` → `Prediksi XGBoost` → `Kalibrasi pita CP` → `Pembangkitan sinyal`.
  4. Jika seluruh tahapan berhasil, status berubah menjadi `Selesai` dengan cap waktu terbaru; jika terdapat anomali kualitas data (harga nol atau tanggal kosong), pipeline berhenti dengan pesan galat eksplisit dan tidak menimpa sinyal hari sebelumnya.
