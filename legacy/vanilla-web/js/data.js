// Deterministic synthetic IDX dataset (LQ45 / IDX80) for SinyalBEI v1 prototype.
// Period: Juli 2026 – 23 Desember 2026 (90 hari bursa historis per emiten).
// Aligned with docs/ERD.md entity shapes.

import { roundToTick, getTickSize } from "./idx-rules.js";

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateBusinessDates(endIso, count) {
  const dates = [];
  const d = new Date(`${endIso}T00:00:00Z`);
  while (dates.length < count) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.push(d.toISOString().slice(0, 10));
    }
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return dates.reverse();
}

export const AS_OF_DATE = "2026-12-23";
export const HISTORICAL_DATES = generateBusinessDates(AS_OF_DATE, 90);
export const FORECAST_DATES = [
  "2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30", "2027-01-04",
  "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-11",
];

function buildOhlcvSeries(spec, dates) {
  const rand = mulberry32(spec.seed);
  const closes = [];
  let price = spec.startPrice;

  // Build path toward target close so final spot price matches realistic IDX level
  for (let i = 0; i < dates.length; i++) {
    const drift = spec.drift;
    const shock = (rand() - 0.5) * 2 * spec.vol;
    price = price * (1 + drift + shock);
    closes.push(price);
  }
  const scale = spec.finalClose / closes[closes.length - 1];

  const series = [];
  let prevClose = roundToTick(closes[0] * scale * 0.995);

  for (let i = 0; i < dates.length; i++) {
    const close = i === dates.length - 1
      ? spec.finalClose
      : i === dates.length - 2 && spec.prevClose
      ? spec.prevClose
      : roundToTick(closes[i] * scale);
    const tick = getTickSize(close);

    const openDrift = (rand() - 0.5) * spec.vol * 0.55;
    let open = roundToTick(prevClose * (1 + openDrift));
    if (i === dates.length - 1 && spec.lastOpen) {
      open = spec.lastOpen;
    }

    const hiExtra = Math.max(tick, roundToTick(Math.max(open, close) * (rand() * spec.vol * 0.65), "ceil") - Math.max(open, close));
    const loExtra = Math.max(tick, Math.min(open, close) - roundToTick(Math.min(open, close) * (1 - rand() * spec.vol * 0.65), "floor"));

    const high = Math.max(open, close) + hiExtra;
    const low = Math.max(50, Math.min(open, close) - loExtra);

    // Base volume with occasional organic spikes
    let volMult = 0.68 + rand() * 0.68;
    const isHistAnomaly = spec.histSpikeIndices && spec.histSpikeIndices.includes(i);
    if (isHistAnomaly) volMult = 2.6 + rand() * 1.1;
    if (i === dates.length - 1) volMult = spec.lastVolMult;

    const volumeLot = Math.round(spec.avgVolLot * volMult);
    const changePct = prevClose > 0 ? Number((((close - prevClose) / prevClose) * 100).toFixed(2)) : 0;

    series.push({
      date: dates[i],
      open,
      high,
      low,
      close,
      volumeLot,
      changePct,
      foreignNetBuyB: Number((((rand() - 0.48) * spec.foreignSwing)).toFixed(1)),
    });
    prevClose = close;
  }

  // Compute rolling MA20 volume and Z-score per day
  for (let i = 0; i < series.length; i++) {
    const start = Math.max(0, i - 19);
    const window = series.slice(start, i + 1).map((b) => b.volumeLot);
    const mean = window.reduce((a, b) => a + b, 0) / window.length;
    const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, window.length - 1);
    const std = Math.sqrt(variance) || 1;
    const zScore = Number(((series[i].volumeLot - mean) / std).toFixed(2));
    series[i].ma20Vol = Math.round(mean);
    series[i].volRatio = Number((series[i].volumeLot / mean).toFixed(2));
    series[i].zScore = i === series.length - 1 ? spec.anomaly.zScore : zScore;
  }

  return series;
}

const RAW_SPECS = [
  {
    ticker: "BBCA",
    companyName: "Bank Central Asia Tbk.",
    sector: "Perbankan",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 101,
    startPrice: 9200,
    finalClose: 9875,
    lastOpen: 9750,
    drift: 0.001,
    vol: 0.013,
    avgVolLot: 640000,
    lastVolMult: 1.08,
    foreignSwing: 260,
    histSpikeIndices: [28, 63],
    basePred5dPct: 2.75,
    baseQLower5dPct: 2.95,
    baseQUpper5dPct: 3.10,
    rawConfidence: 0.74,
    anomaly: { zScore: 0.42, iforestScore: 0.24, type: "normal", label: "Normal", note: "Volume transaksi sejajar rata-rata 20 hari tanpa divergensi harga ekstrem." },
    shap: [
      { feature: "Momentum return 5 hari", value: "+2,1%", shap: 1.12 },
      { feature: "Arus beli asing bersih", value: "+Rp 184 M", shap: 0.86 },
      { feature: "MACD histogram (12,26,9)", value: "+18,4", shap: 0.64 },
      { feature: "Beta relatif IHSG 60H", value: "0,84", shap: 0.35 },
      { feature: "RSI 14 hari", value: "61,8", shap: -0.22 },
      { feature: "ATR 14% volatilitas", value: "1,48%", shap: 0.08 },
    ],
  },
  {
    ticker: "BMRI",
    companyName: "Bank Mandiri (Persero) Tbk.",
    sector: "Perbankan",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 202,
    startPrice: 5950,
    finalClose: 6450,
    lastOpen: 6375,
    drift: 0.0012,
    vol: 0.016,
    avgVolLot: 880000,
    lastVolMult: 1.19,
    foreignSwing: 220,
    histSpikeIndices: [41],
    basePred5dPct: 3.20,
    baseQLower5dPct: 3.45,
    baseQUpper5dPct: 3.60,
    rawConfidence: 0.71,
    anomaly: { zScore: 0.94, iforestScore: 0.31, type: "normal", label: "Normal", note: "Akumulasi bertahap terpantau wajar dengan rasio volume 1,19× MA20." },
    shap: [
      { feature: "Arus beli asing bersih", value: "+Rp 142 M", shap: 1.24 },
      { feature: "Slope OBV 10 hari", value: "+1,42", shap: 0.92 },
      { feature: "Return IHSG 5 hari", value: "+1,3%", shap: 0.58 },
      { feature: "RSI 14 hari", value: "58,4", shap: 0.44 },
      { feature: "Lebar Bollinger Band", value: "6,2%", shap: -0.18 },
      { feature: "Rasio volume / MA20", value: "1,19×", shap: 0.20 },
    ],
  },
  {
    ticker: "BBRI",
    companyName: "Bank Rakyat Indonesia (Persero) Tbk.",
    sector: "Perbankan",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 303,
    startPrice: 4820,
    prevClose: 4580,
    finalClose: 4620,
    lastOpen: 4580,
    drift: -0.0005,
    vol: 0.019,
    avgVolLot: 1620000,
    lastVolMult: 1.72,
    foreignSwing: 310,
    histSpikeIndices: [19, 52],
    basePred5dPct: 2.15,
    baseQLower5dPct: 4.10,
    baseQUpper5dPct: 4.35,
    rawConfidence: 0.63,
    anomaly: { zScore: 2.14, iforestScore: 0.54, type: "divergence", label: "Divergensi moderat", note: "Volume meningkat di atas rata-rata 20 hari sementara kenaikan harga terbatas; porsi posisi dipangkas 50%." },
    shap: [
      { feature: "Rebound dari support MA60", value: "−0,4%", shap: 0.95 },
      { feature: "RSI 14 hari (jenuh jual)", value: "36,2", shap: 0.88 },
      { feature: "Arus jual asing 3 hari", value: "−Rp 216 M", shap: -0.94 },
      { feature: "ATR 14% volatilitas", value: "2,24%", shap: -0.31 },
      { feature: "Z-score volume 20 hari", value: "+2,14σ", shap: -0.22 },
      { feature: "MACD histogram (12,26,9)", value: "−8,6", shap: 0.14 },
    ],
  },
  {
    ticker: "TLKM",
    companyName: "Telkom Indonesia (Persero) Tbk.",
    sector: "Telekomunikasi",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 404,
    startPrice: 3190,
    prevClose: 3110,
    finalClose: 2980,
    lastOpen: 3100,
    drift: -0.0008,
    vol: 0.017,
    avgVolLot: 1180000,
    lastVolMult: 2.95,
    foreignSwing: 240,
    histSpikeIndices: [34, 71],
    basePred5dPct: 3.10,
    baseQLower5dPct: 4.05,
    baseQUpper5dPct: 4.10,
    rawConfidence: 0.69,
    anomaly: { zScore: 3.48, iforestScore: 0.81, type: "panic_distribution", label: "Distribusi panik", note: "Volume melonjak signifikan disertai tekanan jual intraday tajam. Model rebound XGBoost ditahan oleh filter risiko." },
    shap: [
      { feature: "RSI 14 hari (ekstrem bawah)", value: "27,4", shap: 1.54 },
      { feature: "Deviasi dari MA20", value: "−6,8%", shap: 1.18 },
      { feature: "MACD histogram (12,26,9)", value: "−21,2", shap: -0.78 },
      { feature: "Arus jual asing bersih", value: "−Rp 348 M", shap: -0.62 },
      { feature: "Return 1 hari", value: "−4,18%", shap: 0.48 },
      { feature: "Z-score volume 20 hari", value: "+3,48σ", shap: -0.35 },
    ],
  },
  {
    ticker: "ASII",
    companyName: "Astra International Tbk.",
    sector: "Otomotif & Konglomerasi",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 505,
    startPrice: 4980,
    finalClose: 5125,
    lastOpen: 5100,
    drift: 0.0003,
    vol: 0.014,
    avgVolLot: 470000,
    lastVolMult: 0.91,
    foreignSwing: 110,
    histSpikeIndices: [46],
    basePred5dPct: 0.85,
    baseQLower5dPct: 3.15,
    baseQUpper5dPct: 3.25,
    rawConfidence: 0.56,
    anomaly: { zScore: -0.36, iforestScore: 0.18, type: "normal", label: "Normal", note: "Perdagangan relatif sepi dalam rentang konsolidasi sempit." },
    shap: [
      { feature: "Momentum return 20 hari", value: "+1,9%", shap: 0.42 },
      { feature: "Slope OBV 10 hari", value: "+0,31", shap: 0.28 },
      { feature: "Return IHSG 5 hari", value: "+1,3%", shap: 0.24 },
      { feature: "Lebar Bollinger Band", value: "3,9%", shap: -0.19 },
      { feature: "Arus jual asing bersih", value: "−Rp 28 M", shap: -0.15 },
      { feature: "RSI 14 hari", value: "51,2", shap: 0.06 },
    ],
  },
  {
    ticker: "ICBP",
    companyName: "Indofood CBP Sukses Makmur Tbk.",
    sector: "Barang Konsumen Primer",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Menengah",
    seed: 606,
    startPrice: 10900,
    finalClose: 11425,
    lastOpen: 11300,
    drift: 0.0007,
    vol: 0.012,
    avgVolLot: 92000,
    lastVolMult: 1.12,
    foreignSwing: 48,
    histSpikeIndices: [67],
    basePred5dPct: 2.35,
    baseQLower5dPct: 2.65,
    baseQUpper5dPct: 2.90,
    rawConfidence: 0.72,
    anomaly: { zScore: 0.58, iforestScore: 0.22, type: "normal", label: "Normal", note: "Tren defensif stabil dengan ketidakpastian conformal tergolong sempit." },
    shap: [
      { feature: "ATR 14% volatilitas rendah", value: "1,18%", shap: 0.78 },
      { feature: "Momentum return 20 hari", value: "+4,2%", shap: 0.69 },
      { feature: "MACD histogram (12,26,9)", value: "+32,0", shap: 0.52 },
      { feature: "Arus beli asing bersih", value: "+Rp 34 M", shap: 0.44 },
      { feature: "RSI 14 hari", value: "63,1", shap: -0.26 },
      { feature: "Beta relatif IHSG 60H", value: "0,52", shap: 0.18 },
    ],
  },
  {
    ticker: "AMRT",
    companyName: "Sumber Alfaria Trijaya Tbk.",
    sector: "Ritel Konsumen",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Menengah",
    seed: 707,
    startPrice: 2910,
    finalClose: 2840,
    lastOpen: 2860,
    drift: -0.0002,
    vol: 0.016,
    avgVolLot: 320000,
    lastVolMult: 0.96,
    foreignSwing: 62,
    histSpikeIndices: [22],
    basePred5dPct: 1.05,
    baseQLower5dPct: 3.40,
    baseQUpper5dPct: 3.60,
    rawConfidence: 0.58,
    anomaly: { zScore: -0.18, iforestScore: 0.20, type: "normal", label: "Normal", note: "Volume normal; sinyal belum melewati ambang imbal hasil bersih." },
    shap: [
      { feature: "Momentum return 5 hari", value: "+0,7%", shap: 0.46 },
      { feature: "Beta relatif IHSG 60H", value: "0,61", shap: 0.29 },
      { feature: "Arus asing 5 hari", value: "+Rp 11 M", shap: 0.22 },
      { feature: "Deviasi dari MA20", value: "−1,6%", shap: 0.16 },
      { feature: "Slope OBV 10 hari", value: "−0,44", shap: -0.34 },
      { feature: "RSI 14 hari", value: "44,9", shap: -0.12 },
    ],
  },
  {
    ticker: "UNTR",
    companyName: "United Tractors Tbk.",
    sector: "Alat Berat & Energi",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Menengah",
    seed: 808,
    startPrice: 25400,
    finalClose: 26750,
    lastOpen: 26350,
    drift: 0.0008,
    vol: 0.020,
    avgVolLot: 61000,
    lastVolMult: 1.81,
    foreignSwing: 90,
    histSpikeIndices: [39, 77],
    basePred5dPct: 2.65,
    baseQLower5dPct: 5.10,
    baseQUpper5dPct: 5.45,
    rawConfidence: 0.64,
    anomaly: { zScore: 1.96, iforestScore: 0.57, type: "divergence", label: "Volume meningkat", note: "Kenaikan harga komoditas memicu lonjakan volume moderat (Z +1,96) dan pita CP lebar." },
    shap: [
      { feature: "Momentum return 5 hari", value: "+3,8%", shap: 1.15 },
      { feature: "MACD histogram (12,26,9)", value: "+145,0", shap: 0.84 },
      { feature: "Arus beli asing bersih", value: "+Rp 62 M", shap: 0.61 },
      { feature: "ATR 14% volatilitas", value: "2,48%", shap: -0.44 },
      { feature: "Lebar Bollinger Band", value: "9,1%", shap: -0.32 },
      { feature: "RSI 14 hari", value: "66,2", shap: -0.21 },
    ],
  },
  {
    ticker: "ADRO",
    companyName: "Alamtri Resources Indonesia Tbk.",
    sector: "Energi & Pertambangan",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 909,
    startPrice: 2150,
    prevClose: 2210,
    finalClose: 2410,
    lastOpen: 2220,
    drift: 0.0014,
    vol: 0.024,
    avgVolLot: 920000,
    lastVolMult: 3.42,
    foreignSwing: 175,
    histSpikeIndices: [15, 58],
    basePred5dPct: 3.85,
    baseQLower5dPct: 4.95,
    baseQUpper5dPct: 5.30,
    rawConfidence: 0.76,
    anomaly: { zScore: 4.12, iforestScore: 0.86, type: "spike_markup", label: "Lonjakan markup", note: "Lonjakan volume ekstrem disertai reli tajam pasca-berita; risiko mean-reversion jangka pendek tinggi." },
    shap: [
      { feature: "Momentum return 1 hari", value: "+9,05%", shap: 1.72 },
      { feature: "Rasio volume / MA20", value: "3,42×", shap: 1.14 },
      { feature: "Slope OBV 10 hari", value: "+2,68", shap: 0.96 },
      { feature: "RSI 14 hari (jenuh beli)", value: "74,8", shap: -0.58 },
      { feature: "ATR 14% volatilitas", value: "3,65%", shap: -0.49 },
      { feature: "Z-score volume 20 hari", value: "+4,12σ", shap: -0.42 },
    ],
  },
  {
    ticker: "MDKA",
    companyName: "Merdeka Copper Gold Tbk.",
    sector: "Barang Baku",
    board: "Utama",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 1010,
    startPrice: 2240,
    finalClose: 1945,
    lastOpen: 1990,
    drift: -0.0015,
    vol: 0.023,
    avgVolLot: 740000,
    lastVolMult: 1.24,
    foreignSwing: 95,
    histSpikeIndices: [49],
    basePred5dPct: -2.85,
    baseQLower5dPct: 3.85,
    baseQUpper5dPct: 3.40,
    rawConfidence: 0.70,
    anomaly: { zScore: 0.78, iforestScore: 0.34, type: "normal", label: "Normal", note: "Tekanan turun berlanjut tanpa lonjakan volume abnormal." },
    shap: [
      { feature: "Momentum return 20 hari", value: "−11,4%", shap: -1.32 },
      { feature: "MACD histogram (12,26,9)", value: "−16,5", shap: -0.94 },
      { feature: "Slope OBV 10 hari", value: "−1,62", shap: -0.78 },
      { feature: "Arus jual asing bersih", value: "−Rp 84 M", shap: -0.56 },
      { feature: "RSI 14 hari", value: "34,1", shap: 0.42 },
      { feature: "Beta relatif IHSG 60H", value: "1,48", shap: -0.18 },
    ],
  },
  {
    ticker: "BRPT",
    companyName: "Barito Pacific Tbk.",
    sector: "Barang Baku",
    board: "Utama",
    isLq45: false,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 1111,
    startPrice: 1040,
    prevClose: 990,
    finalClose: 965,
    lastOpen: 990,
    drift: -0.0007,
    vol: 0.027,
    avgVolLot: 1100000,
    lastVolMult: 2.54,
    foreignSwing: 85,
    histSpikeIndices: [12, 31, 69],
    basePred5dPct: 1.95,
    baseQLower5dPct: 5.20,
    baseQUpper5dPct: 5.60,
    rawConfidence: 0.59,
    anomaly: { zScore: 2.94, iforestScore: 0.74, type: "divergence", label: "Divergensi harga-volume", note: "Lonjakan volume disertai pelemahan harga dan ekor atas panjang; indikasi distribusi." },
    shap: [
      { feature: "Deviasi dari MA20", value: "−4,9%", shap: 0.88 },
      { feature: "Momentum return 5 hari", value: "−3,5%", shap: 0.61 },
      { feature: "ATR 14% volatilitas", value: "3,42%", shap: -0.55 },
      { feature: "Z-score volume 20 hari", value: "+2,94σ", shap: -0.46 },
      { feature: "Arus jual asing bersih", value: "−Rp 72 M", shap: -0.41 },
      { feature: "MACD histogram (12,26,9)", value: "−6,2", shap: -0.19 },
    ],
  },
  {
    ticker: "GOTO",
    companyName: "GoTo Gojek Tokopedia Tbk.",
    sector: "Teknologi",
    board: "Pengembangan",
    isLq45: true,
    tradingStatus: "aktif",
    liquidityTier: "Tinggi",
    seed: 1212,
    startPrice: 71,
    finalClose: 78,
    lastOpen: 77,
    drift: 0.001,
    vol: 0.032,
    avgVolLot: 24500000,
    lastVolMult: 1.48,
    foreignSwing: 140,
    histSpikeIndices: [25, 61],
    basePred5dPct: 2.60,
    baseQLower5dPct: 6.45,
    baseQUpper5dPct: 6.80,
    rawConfidence: 0.55,
    anomaly: { zScore: 1.88, iforestScore: 0.52, type: "thin_book", label: "Volatilitas tinggi", note: "Saham berharga di bawah Rp 200 (tick Rp 1) memiliki lebar interval conformal sangat besar; posisi dibatasi 50%." },
    shap: [
      { feature: "Momentum return 5 hari", value: "+5,4%", shap: 1.04 },
      { feature: "Rasio volume / MA20", value: "1,48×", shap: 0.58 },
      { feature: "ATR 14% volatilitas", value: "4,85%", shap: -0.82 },
      { feature: "Lebar Bollinger Band", value: "14,2%", shap: -0.64 },
      { feature: "Arus beli asing bersih", value: "+Rp 42 M", shap: 0.36 },
      { feature: "RSI 14 hari", value: "57,9", shap: 0.12 },
    ],
  },
];

// Generate historical signal ledger for each ticker (last 8 trading days)
function buildRecentSignals(ohlcv, spec) {
  const rows = [];
  for (let i = ohlcv.length - 8; i < ohlcv.length; i++) {
    const bar = ohlcv[i];
    const isLast = i === ohlcv.length - 1;
    const predPct = isLast ? spec.basePred5dPct : Number((spec.basePred5dPct * 0.4 + bar.changePct * 0.42).toFixed(2));
    const lowerPct = Number((predPct - spec.baseQLower5dPct).toFixed(2));
    const upperPct = Number((predPct + spec.baseQUpper5dPct).toFixed(2));
    const z = bar.zScore;
    let gate = "Lolos";
    let decision = "Tahan";
    if (Math.abs(z) >= 2.5) {
      gate = "Diblokir";
      decision = "Tunggu (anomali)";
    } else if (Math.abs(z) >= 1.8) {
      gate = "Waspada";
      decision = predPct >= 1.5 ? "Beli terbatas" : "Tahan";
    } else if (predPct >= 1.5) {
      decision = "Beli terkendali";
    } else if (predPct <= -1.5) {
      decision = "Hindari";
    }
    const actualReturn = i + 5 < ohlcv.length
      ? Number((((ohlcv[i + 5].close - bar.close) / bar.close) * 100).toFixed(2))
      : null;
    const covered = actualReturn === null ? null : (actualReturn >= lowerPct && actualReturn <= upperPct);

    rows.push({
      date: bar.date,
      close: bar.close,
      predPct,
      lowerPct,
      upperPct,
      zScore: z,
      gate,
      decision,
      actualReturn,
      covered,
    });
  }
  return rows.reverse();
}

export const STOCKS = RAW_SPECS.map((spec) => {
  const ohlcv = buildOhlcvSeries(spec, HISTORICAL_DATES);
  return {
    ...spec,
    ohlcv,
    recentSignals: buildRecentSignals(ohlcv, spec),
  };
});

// Scatter plot historical anomaly sample points across universe (96 days/events)
export const ANOMALY_EVENTS = (() => {
  const rand = mulberry32(4242);
  const items = [];
  // Include latest day of all 12 stocks first so sliders directly show them
  STOCKS.forEach((s) => {
    const last = s.ohlcv[s.ohlcv.length - 1];
    items.push({
      date: last.date,
      ticker: s.ticker,
      volumeLot: last.volumeLot,
      ma20Vol: last.ma20Vol,
      volRatio: last.volRatio,
      zScore: s.anomaly.zScore,
      iforestScore: s.anomaly.iforestScore,
      priceChangePct: last.changePct,
      anomalyType: s.anomaly.label,
      explanation: s.anomaly.note,
      isLatest: true,
    });
  });

  // Historical notable events
  const historical = [
    { date: "2026-12-18", ticker: "BRPT", zScore: 3.12, iforestScore: 0.77, priceChangePct: -5.12, volRatio: 2.74, anomalyType: "Distribusi panik", explanation: "Tekanan jual berat di sesi kedua dengan volume 2,74× rata-rata." },
    { date: "2026-12-15", ticker: "TLKM", zScore: 2.78, iforestScore: 0.69, priceChangePct: -2.90, volRatio: 2.38, anomalyType: "Divergensi harga-volume", explanation: "Tutup melemah meski frekuensi transaksi tertinggi dalam 1 bulan." },
    { date: "2026-12-11", ticker: "ADRO", zScore: 3.66, iforestScore: 0.83, priceChangePct: 7.45, volRatio: 3.18, anomalyType: "Lonjakan markup", explanation: "Reaksi rilis berita harga komoditas energi; rentan profit taking." },
    { date: "2026-12-08", ticker: "BBRI", zScore: 2.26, iforestScore: 0.58, priceChangePct: -2.14, volRatio: 1.94, anomalyType: "Divergensi moderat", explanation: "Arus keluar asing meningkat saat indeks perbankan melemah." },
    { date: "2026-12-04", ticker: "UNTR", zScore: 2.61, iforestScore: 0.66, priceChangePct: 4.10, volRatio: 2.22, anomalyType: "Lonjakan markup", explanation: "Volume melewati ambang blokir akibat transaksi crossing." },
    { date: "2026-11-27", ticker: "GOTO", zScore: 3.04, iforestScore: 0.72, priceChangePct: 8.33, volRatio: 2.86, anomalyType: "Lonjakan markup", explanation: "Reli agresif dengan spread harga tipis pada fraksi Rp 1." },
    { date: "2026-11-20", ticker: "BBCA", zScore: 2.68, iforestScore: 0.61, priceChangePct: -1.85, volRatio: 2.30, anomalyType: "Rebalancing indeks", explanation: "Penyesuaian bobot akhir bulan indeks global pada sesi penutupan." },
    { date: "2026-11-14", ticker: "MDKA", zScore: 2.39, iforestScore: 0.63, priceChangePct: -4.25, volRatio: 2.08, anomalyType: "Distribusi moderat", explanation: "Pelemahan harga logam dasar disertai peningkatan volume jual." },
  ];

  historical.forEach((h) => {
    const stock = STOCKS.find((s) => s.ticker === h.ticker);
    items.push({
      ...h,
      volumeLot: Math.round(stock.avgVolLot * h.volRatio),
      ma20Vol: stock.avgVolLot,
      isLatest: false,
    });
  });

  // Add background normal scatter points
  for (let i = 0; i < 64; i++) {
    const s = STOCKS[i % STOCKS.length];
    const z = Number((-0.9 + rand() * 2.4).toFixed(2));
    const ret = Number(((rand() - 0.48) * 3.8).toFixed(2));
    const ifS = Number(Math.min(0.62, Math.max(0.08, 0.14 + Math.max(0, z) * 0.16 + Math.abs(ret) * 0.03 + rand() * 0.08)).toFixed(2));
    items.push({
      date: HISTORICAL_DATES[20 + (i % 65)],
      ticker: s.ticker,
      volumeLot: Math.round(s.avgVolLot * (0.7 + Math.max(0, z) * 0.45)),
      ma20Vol: s.avgVolLot,
      volRatio: Number((0.7 + Math.max(0, z) * 0.45).toFixed(2)),
      zScore: z,
      iforestScore: ifS,
      priceChangePct: ret,
      anomalyType: "Normal",
      explanation: "Aktivitas berada dalam rentang historis wajar.",
      isLatest: false,
      backgroundOnly: true,
    });
  }
  return items;
})();

// Calibration diagnostics matching docs/ERD.md conformal_calibrations & evaluation_metrics
export const CALIBRATION_DATA = {
  targetCoverages: [80, 85, 90, 95],
  splitCpEmpirical: [78.4, 83.6, 89.1, 94.3],
  cqrEmpirical: [80.6, 85.4, 90.8, 95.2],
  horizonCoverage90: [
    { horizon: "H+1", splitCp: 89.4, cqr: 90.5, meanWidth: 3.12 },
    { horizon: "H+3", splitCp: 89.0, cqr: 90.9, meanWidth: 5.48 },
    { horizon: "H+5", splitCp: 88.6, cqr: 90.4, meanWidth: 7.26 },
    { horizon: "H+10", splitCp: 87.9, cqr: 89.8, meanWidth: 10.64 },
  ],
  // Nonconformity residual scores |y - y_hat| (%) for histogram (calibrated 5H sample n=1.240)
  nonconformityScores: (() => {
    const rand = mulberry32(9901);
    const vals = [];
    for (let i = 0; i < 600; i++) {
      // Heavy-tailed abs normal approximation
      const u1 = Math.max(1e-6, rand());
      const u2 = rand();
      const z = Math.abs(Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2));
      const tail = rand() > 0.90 ? 1.85 : 1.0;
      vals.push(Number((z * 2.15 * tail).toFixed(2)));
    }
    return vals;
  })(),
  rollingCoverage60d: (() => {
    const rand = mulberry32(7711);
    const pts = [];
    let c = 91.2;
    for (let i = 0; i < 30; i++) {
      c = Math.min(95.5, Math.max(85.8, c + (rand() - 0.5) * 2.1));
      pts.push({ idx: i + 1, cov: Number(c.toFixed(1)), label: HISTORICAL_DATES[60 + i] });
    }
    return pts;
  })(),
  modelComparison: [
    { model: "Naive (random walk)", rmse: 3.94, mae: 2.91, dirAcc: 49.8, picp90: null, mpiw90: null, sharpe: 0.21, mdd: -24.6 },
    { model: "ARIMA (roll 252H)", rmse: 3.68, mae: 2.68, dirAcc: 52.1, picp90: null, mpiw90: null, sharpe: 0.38, mdd: -21.2 },
    { model: "Random Forest Regressor", rmse: 3.31, mae: 2.41, dirAcc: 55.4, picp90: null, mpiw90: null, sharpe: 0.72, mdd: -17.8 },
    { model: "XGBoost tanpa CP", rmse: 3.04, mae: 2.19, dirAcc: 58.6, picp90: null, mpiw90: null, sharpe: 0.94, mdd: -16.4 },
    { model: "XGBoost + Split CP", rmse: 3.04, mae: 2.19, dirAcc: 58.6, picp90: 88.6, mpiw90: 7.42, sharpe: 1.18, mdd: -11.9 },
    { model: "XGBoost + CQR + Filter Volume", rmse: 3.04, mae: 2.19, dirAcc: 61.3, picp90: 90.4, mpiw90: 7.26, sharpe: 1.46, mdd: -8.3, highlight: true },
  ],
};

// Walk-forward backtest equity curve (monthly checkpoints 2024–2026)
export const BACKTEST_DATA = (() => {
  const rand = mulberry32(31415);
  const dates = [];
  const start = new Date("2024-01-01T00:00:00Z");
  for (let i = 0; i < 36; i++) {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 28));
    dates.push(d.toISOString().slice(0, 10));
  }

  // Realistic regime shocks: mid-2024 rate jitter (idx 5-6), early-2025 pullback (idx 13-15), mid-2026 spike (idx 28)
  const shocks = { 5: -0.042, 6: -0.025, 13: -0.055, 14: -0.032, 15: 0.012, 21: -0.028, 28: -0.048 };
  const rows = [];
  let ihsg = 100;
  let xgbRaw = 100;
  let xgbCp = 100;
  let xgbFull = 100;

  for (let i = 0; i < dates.length; i++) {
    const base = shocks[i] ?? (0.008 + (rand() - 0.44) * 0.045);
    const feeDragRaw = 0.0045;
    const feeDragCp = 0.0028;
    const feeDragFull = 0.0021;

    const rIhsg = base;
    const rRaw = base * 1.15 + 0.0055 + (rand() - 0.5) * 0.036 - (shocks[i] ? 0.025 : 0);
    const rCp = base * 0.88 + 0.0068 + (rand() - 0.5) * 0.028 - (shocks[i] ? 0.014 : 0);
    const rFull = base * 0.68 + 0.0086 + (rand() - 0.5) * 0.024 - (shocks[i] ? 0.004 : 0);

    ihsg *= (1 + rIhsg);
    xgbRaw *= (1 + rRaw);
    xgbCp *= (1 + rCp);
    xgbFull *= (1 + rFull);

    rows.push({
      date: dates[i],
      year: Number(dates[i].slice(0, 4)),
      ihsg: Number(ihsg.toFixed(2)),
      xgbRawGross: Number((xgbRaw * Math.pow(1 + feeDragRaw, i + 1)).toFixed(2)),
      xgbRawNet: Number(xgbRaw.toFixed(2)),
      xgbCpGross: Number((xgbCp * Math.pow(1 + feeDragCp, i + 1)).toFixed(2)),
      xgbCpNet: Number(xgbCp.toFixed(2)),
      xgbFullGross: Number((xgbFull * Math.pow(1 + feeDragFull, i + 1)).toFixed(2)),
      xgbFullNet: Number(xgbFull.toFixed(2)),
    });
  }

  const trades = [
    { entryDate: "2026-12-10", exitDate: "2026-12-17", ticker: "BBCA", lots: 14, entry: 9550, exit: 9850, grossRet: 3.14, netRet: 2.74, netPnl: 366240, reason: "Target tercapai" },
    { entryDate: "2026-12-08", exitDate: "2026-12-15", ticker: "BMRI", lots: 20, entry: 6250, exit: 6425, grossRet: 2.80, netRet: 2.40, netPnl: 299125, reason: "Target tercapai" },
    { entryDate: "2026-12-03", exitDate: "2026-12-04", ticker: "UNTR", lots: 0, entry: 25600, exit: 25600, grossRet: 0.0, netRet: 0.0, netPnl: 0, reason: "Batal anomali" },
    { entryDate: "2026-11-26", exitDate: "2026-12-02", ticker: "ICBP", lots: 10, entry: 11225, exit: 11400, grossRet: 1.56, netRet: 1.16, netPnl: 129663, reason: "Time-stop H+5" },
    { entryDate: "2026-11-18", exitDate: "2026-11-24", ticker: "BBRI", lots: 16, entry: 4780, exit: 4650, grossRet: -2.72, netRet: -3.12, netPnl: -238192, reason: "Stop loss CP" },
    { entryDate: "2026-11-10", exitDate: "2026-11-17", ticker: "ASII", lots: 24, entry: 5000, exit: 5125, grossRet: 2.50, netRet: 2.10, netPnl: 251175, reason: "Time-stop H+5" },
    { entryDate: "2026-10-28", exitDate: "2026-10-29", ticker: "TLKM", lots: 0, entry: 3120, exit: 3120, grossRet: 0.0, netRet: 0.0, netPnl: 0, reason: "Batal anomali" },
    { entryDate: "2026-10-14", exitDate: "2026-10-21", ticker: "ADRO", lots: 42, entry: 2220, exit: 2350, grossRet: 5.86, netRet: 5.45, netPnl: 507414, reason: "Target tercapai" },
    { entryDate: "2026-09-25", exitDate: "2026-10-02", ticker: "AMRT", lots: 35, entry: 2910, exit: 2860, grossRet: -1.72, netRet: -2.12, netPnl: -215308, reason: "Stop loss CP" },
    { entryDate: "2026-09-12", exitDate: "2026-09-19", ticker: "BBCA", lots: 15, entry: 9325, exit: 9600, grossRet: 2.95, netRet: 2.55, netPnl: 355519, reason: "Target tercapai" },
  ];

  return { rows, trades };
})();

export const MODEL_REGISTRY = {
  versionTag: "xgb-idx-v2.4.1",
  algorithm: "XGBoost Regressor + CQR Conformal",
  trainWindow: "2021-01-04 s.d. 2024-12-30",
  calWindow: "2025-01-02 s.d. 2025-12-30",
  oosWindow: "2026-01-02 s.d. 2026-12-23",
  hyperparams: [
    ["n_estimators", "420"],
    ["max_depth", "4"],
    ["learning_rate", "0,035"],
    ["subsample", "0,82"],
    ["colsample_bytree", "0,75"],
    ["reg_lambda (L2)", "3,5"],
    ["min_child_weight", "18"],
    ["iforest_contamination", "0,06"],
  ],
  recentRuns: [
    { id: "run-261223", type: "predict_daily", date: "2026-12-23 17:14 WIB", records: "12 emiten / 1.080 baris", status: "Selesai" },
    { id: "run-261222", type: "predict_daily", date: "2026-12-22 17:12 WIB", records: "12 emiten / 1.080 baris", status: "Selesai" },
    { id: "run-261219", type: "calibrate_cp", date: "2026-12-19 08:40 WIB", records: "1.240 residu kalibrasi", status: "Selesai" },
    { id: "run-261218", type: "anomaly_scan", date: "2026-12-18 17:16 WIB", records: "3 peringatan terdeteksi", status: "Selesai" },
  ],
};
