// Pure domain rules for Bursa Efek Indonesia (BEI / IDX)
// Aligns with docs/VRD.md §3 and docs/ERD.md schema.

export const IDX_FEE_BUY = 0.0015;   // 0,15%
export const IDX_FEE_SELL = 0.0025;  // 0,25% (incl. PPh final 0,10%)
export const IDX_LOT_SIZE = 100;

export const DEFAULT_THRESHOLDS = {
  zWarn: 1.8,
  zBlock: 2.5,
  ifWarn: 0.50,
  ifBlock: 0.65,
  maxCpWidthPct: 12.0,
  minExpectedReturnPct: 1.5,
  maxDownsideCpPct: -1.5,
};

/**
 * Returns valid BEI tick size (fraksi harga) for a given share price in IDR.
 */
export function getTickSize(price) {
  if (price < 200) return 1;
  if (price < 500) return 2;
  if (price < 2000) return 5;
  if (price < 5000) return 10;
  return 25;
}

/**
 * Rounds price to nearest valid BEI tick size (supports 'nearest', 'floor', 'ceil').
 */
export function roundToTick(price, mode = "nearest") {
  const safe = Math.max(50, price);
  const tick = getTickSize(safe);
  if (mode === "floor") return Math.max(50, Math.floor(safe / tick) * tick);
  if (mode === "ceil") return Math.max(50, Math.ceil(safe / tick) * tick);
  return Math.max(50, Math.round(safe / tick) * tick);
}

/**
 * Scales conformal half-width quantile from the calibrated alpha=0.10 baseline
 * to alpha=0.05 (wider, ~95% coverage) or alpha=0.20 (tighter, ~80% coverage).
 * Ratios reflect empirical nonconformity residual quantiles (heavy-tailed t/Laplace-like IDX returns).
 */
export function getAlphaQuantileFactor(alpha) {
  if (alpha <= 0.05) return 1.28;
  if (alpha >= 0.20) return 0.76;
  return 1.0;
}

/**
 * Horizon scaling factor relative to H+5 base prediction.
 */
export function getHorizonScale(horizon) {
  switch (Number(horizon)) {
    case 1: return { ret: 0.34, q: 0.52 };
    case 3: return { ret: 0.68, q: 0.78 };
    case 10: return { ret: 1.48, q: 1.38 };
    case 5:
    default: return { ret: 1.0, q: 1.0 };
  }
}

/**
 * Evaluates conformal interval + anomaly gate + trading decision verdict for a stock.
 */
export function evaluateSignal(stock, options = {}) {
  const alpha = options.alpha ?? 0.10;
  const horizon = Number(options.horizon ?? 5);
  const thresholds = { ...DEFAULT_THRESHOLDS, ...(options.thresholds || {}) };

  const last = stock.ohlcv[stock.ohlcv.length - 1];
  const spot = last.close;
  const hScale = getHorizonScale(horizon);
  const aScale = getAlphaQuantileFactor(alpha);

  const predictedReturnPct = Number((stock.basePred5dPct * hScale.ret).toFixed(2));
  // CQR-inspired slightly asymmetric residual widths (downside tail heavier in equities)
  const qLower = stock.baseQLower5dPct * hScale.q * aScale;
  const qUpper = stock.baseQUpper5dPct * hScale.q * aScale;

  const lowerReturnPct = Number((predictedReturnPct - qLower).toFixed(2));
  const upperReturnPct = Number((predictedReturnPct + qUpper).toFixed(2));
  const widthPct = Number((upperReturnPct - lowerReturnPct).toFixed(2));

  const predictedPrice = roundToTick(spot * (1 + predictedReturnPct / 100));
  const lowerPrice = roundToTick(spot * (1 + lowerReturnPct / 100), "floor");
  const upperPrice = roundToTick(spot * (1 + upperReturnPct / 100), "ceil");
  // Practical stop-loss anchor: lower CP bound if meaningful, else spot minus calibrated downside quantile qLower
  const rawStopCandidate = lowerReturnPct <= -1.25
    ? spot * (1 + lowerReturnPct / 100)
    : spot * (1 - Math.max(1.8, qLower) / 100);
  const suggestedStopPrice = Math.min(spot - getTickSize(spot), roundToTick(rawStopCandidate, "floor"));

  // Risk & reward relative to spot price using meaningful downside cushion
  const downsideAbs = Math.max(0.8, Math.abs(Math.min(lowerReturnPct, -qLower * 0.65)));
  const rewardToRisk = Number((predictedReturnPct / downsideAbs).toFixed(2));

  const absZ = Math.abs(stock.anomaly.zScore);
  const ifScore = stock.anomaly.iforestScore;

  // Max acceptable CP width scales gently by horizon
  const widthLimit = thresholds.maxCpWidthPct * (horizon === 1 ? 0.65 : horizon === 3 ? 0.85 : horizon === 10 ? 1.35 : 1.0);

  let gateStatus = "lolos";
  let gateLabel = "Lolos filter";
  let sizeMultiplier = 1.0;
  const reasons = [];

  if (stock.tradingStatus !== "aktif") {
    gateStatus = "diblokir";
    gateLabel = "Diblokir";
    sizeMultiplier = 0.0;
    reasons.push(`Status emiten ${stock.tradingStatus}; sinyal beli dikunci sampai perdagangan normal kembali.`);
  } else if (absZ >= thresholds.zBlock || ifScore >= thresholds.ifBlock) {
    gateStatus = "diblokir";
    gateLabel = "Diblokir";
    sizeMultiplier = 0.0;
    const triggers = [];
    if (absZ >= thresholds.zBlock) {
      triggers.push(`Z-score volume ${formatSigned(stock.anomaly.zScore)} melewati ambang ${formatNumber(thresholds.zBlock, 1)}`);
    }
    if (ifScore >= thresholds.ifBlock) {
      triggers.push(`skor Isolation Forest ${formatNumber(ifScore, 2)} melewati ambang ${formatNumber(thresholds.ifBlock, 2)}`);
    }
    reasons.push(`Anomali volume tinggi (${triggers.join(" dan ")}).`);
  } else if (absZ >= thresholds.zWarn || ifScore >= thresholds.ifWarn) {
    gateStatus = "waspada";
    gateLabel = "Waspada";
    sizeMultiplier = 0.5;
    reasons.push(`Aktivitas volume meningkat (Z ${formatSigned(stock.anomaly.zScore)}, IF ${formatNumber(ifScore, 2)}); batas ukuran posisi dipangkas 50%.`);
  }

  if (gateStatus !== "diblokir" && widthPct > widthLimit) {
    if (gateStatus === "lolos") {
      gateStatus = "waspada";
      gateLabel = "Waspada";
      sizeMultiplier = 0.5;
    }
    reasons.push(`Lebar interval CP ${formatNumber(widthPct, 1)}% melebihi batas ${formatNumber(widthLimit, 1)}% pada horizon ${horizon}H.`);
  }

  let decision = "tahan";
  let decisionLabel = "Tahan";
  let decisionKey = "tahan";

  const minRet = thresholds.minExpectedReturnPct * (horizon === 1 ? 0.5 : horizon === 3 ? 0.78 : horizon === 10 ? 1.35 : 1.0);
  const maxDown = thresholds.maxDownsideCpPct * (horizon === 1 ? 0.7 : horizon === 3 ? 0.9 : horizon === 10 ? 1.5 : 1.0);

  if (gateStatus === "diblokir") {
    decision = "tunggu_anomali";
    decisionLabel = "Tunggu (anomali)";
    decisionKey = "diblokir";
    if (predictedReturnPct > minRet) {
      reasons.push(`Prediksi XGBoost sebenarnya positif (${formatSigned(predictedReturnPct)}%), namun ditahan oleh filter risiko.`);
    }
  } else if (predictedReturnPct <= -minRet && upperReturnPct < 1.2) {
    decision = "hindari";
    decisionLabel = "Hindari";
    decisionKey = "hindari";
    reasons.push(`Ekspektasi return negatif (${formatSigned(predictedReturnPct)}%) dan batas atas CP (${formatSigned(upperReturnPct)}%) terbatas.`);
  } else if (predictedReturnPct >= minRet && lowerReturnPct >= maxDown - 2.6 && rewardToRisk >= 0.55) {
    decision = "beli_terkendali";
    decisionLabel = gateStatus === "waspada" ? "Beli terbatas" : "Beli terkendali";
    decisionKey = gateStatus === "waspada" ? "waspada" : "beli";
    if (reasons.length === 0) {
      reasons.push(`Return proyeksi ${formatSigned(predictedReturnPct)}% melampaui biaya round-trip BEI (0,40%) dengan volume normal dan pita CP terukur.`);
    }
  } else {
    decision = "tahan";
    decisionLabel = "Tahan";
    decisionKey = "tahan";
    if (reasons.length === 0) {
      reasons.push(`Proyeksi ${formatSigned(predictedReturnPct)}% belum memberi margin aman terhadap batas bawah CP (${formatSigned(lowerReturnPct)}%).`);
    }
  }

  return {
    spot,
    tickSize: getTickSize(spot),
    horizon,
    alpha,
    coveragePct: Math.round((1 - alpha) * 100),
    predictedReturnPct,
    lowerReturnPct,
    upperReturnPct,
    widthPct,
    predictedPrice,
    lowerPrice,
    upperPrice,
    suggestedStopPrice,
    qLowerPct: Number(qLower.toFixed(2)),
    rewardToRisk,
    gateStatus,
    gateLabel,
    decision,
    decisionLabel,
    decisionKey,
    sizeMultiplier,
    rationale: reasons.join(" "),
  };
}

/**
 * Calculates IDX-compliant lot sizing including tick size rounding and buy/sell fees.
 */
export function calculatePositionSize({
  capitalIdr,
  maxRiskPct,
  entryPrice,
  stopLossPrice,
  targetPrice,
  sizeMultiplier,
}) {
  const safeEntry = roundToTick(Number(entryPrice) || 0);
  const safeStop = roundToTick(Number(stopLossPrice) || 0, "floor");
  const safeTarget = roundToTick(Number(targetPrice) || safeEntry);

  if (safeEntry <= 0 || safeStop <= 0) {
    return { valid: false, error: "Harga masuk dan stop loss harus bernilai positif." };
  }
  if (safeStop >= safeEntry) {
    return { valid: false, error: "Stop loss harus berada di bawah harga masuk untuk posisi beli." };
  }
  if (sizeMultiplier <= 0) {
    return {
      valid: true,
      blocked: true,
      lots: 0,
      shares: 0,
      grossOrder: 0,
      buyFee: 0,
      sellFeeEst: 0,
      totalOutlay: 0,
      maxLossNet: 0,
      expectedGainNet: 0,
      effectiveRiskPct: 0,
      entryPrice: safeEntry,
      stopLossPrice: safeStop,
      riskPerShare: safeEntry - safeStop,
      tickSize: getTickSize(safeEntry),
      note: "Filter risiko berstatus Diblokir sehingga rekomendasi lot dikunci menjadi 0.",
    };
  }

  const effectiveRiskPct = maxRiskPct * sizeMultiplier;
  const maxRiskBudget = capitalIdr * (effectiveRiskPct / 100);
  const riskPerShareGross = (safeEntry - safeStop) + (safeEntry * IDX_FEE_BUY) + (safeStop * IDX_FEE_SELL);
  const costPerLot = safeEntry * IDX_LOT_SIZE * (1 + IDX_FEE_BUY);

  const lotsByRisk = Math.floor(maxRiskBudget / (riskPerShareGross * IDX_LOT_SIZE));
  const lotsByCapital = Math.floor(capitalIdr / costPerLot);
  const lots = Math.max(0, Math.min(lotsByRisk, lotsByCapital));

  if (lots === 0) {
    return {
      valid: true,
      blocked: false,
      lots: 0,
      shares: 0,
      grossOrder: 0,
      buyFee: 0,
      sellFeeEst: 0,
      totalOutlay: 0,
      maxLossNet: 0,
      expectedGainNet: 0,
      effectiveRiskPct,
      entryPrice: safeEntry,
      stopLossPrice: safeStop,
      riskPerShare: safeEntry - safeStop,
      tickSize: getTickSize(safeEntry),
      note: `Anggaran risiko Rp ${formatIdr(Math.round(maxRiskBudget))} atau modal belum mencukupi untuk 1 lot (minimum Rp ${formatIdr(Math.round(costPerLot))}).`,
    };
  }

  const shares = lots * IDX_LOT_SIZE;
  const grossOrder = shares * safeEntry;
  const buyFee = Math.round(grossOrder * IDX_FEE_BUY);
  const totalOutlay = grossOrder + buyFee;
  const sellProceedsStop = shares * safeStop;
  const sellFeeStop = Math.round(sellProceedsStop * IDX_FEE_SELL);
  const maxLossNet = Math.max(0, totalOutlay - (sellProceedsStop - sellFeeStop));

  const sellProceedsTarget = shares * safeTarget;
  const sellFeeTarget = Math.round(sellProceedsTarget * IDX_FEE_SELL);
  const expectedGainNet = (sellProceedsTarget - sellFeeTarget) - totalOutlay;

  return {
    valid: true,
    blocked: false,
    lots,
    shares,
    grossOrder,
    buyFee,
    sellFeeEst: sellFeeStop,
    totalOutlay,
    maxLossNet,
    expectedGainNet,
    effectiveRiskPct,
    capitalUsedPct: Number(((totalOutlay / capitalIdr) * 100).toFixed(1)),
    entryPrice: safeEntry,
    stopLossPrice: safeStop,
    riskPerShare: safeEntry - safeStop,
    tickSize: getTickSize(safeEntry),
    note: sizeMultiplier < 1
      ? `Status Waspada: batas risiko dipangkas menjadi ${formatNumber(effectiveRiskPct, 2)}% (50% dari ${formatNumber(maxRiskPct, 2)}%).`
      : `Ukuran dibulatkan ke bawah sesuai satuan 1 lot = 100 lembar dan fraksi harga Rp ${getTickSize(safeEntry)}.`,
  };
}

export function formatIdr(value) {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.round(value));
}

export function formatPrice(value) {
  return `Rp ${formatIdr(value)}`;
}

export function formatNumber(value, decimals = 2) {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatSigned(value, decimals = 2, suffix = "") {
  const num = Number(value);
  const sign = num > 0 ? "+" : num < 0 ? "−" : "";
  return `${sign}${formatNumber(Math.abs(num), decimals)}${suffix}`;
}

export function formatDateId(isoDate) {
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${d} ${months[(m || 1) - 1]} ${y}`;
}

export function formatShortDateId(isoDate) {
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const [, m, d] = isoDate.split("-").map(Number);
  return `${d} ${months[(m || 1) - 1]}`;
}
