// High-DPI Canvas charting engine for SinyalBEI (zero external dependencies).
// Enforces non-color-only visual encoding (hollow candles, dashed forecast, triangle anomaly markers).

import { formatIdr, formatNumber, formatShortDateId, formatSigned, roundToTick } from "./idx-rules.js";

const COLORS = {
  ink: "#121923",
  muted: "#516072",
  grid: "#E4E9F0",
  axis: "#B8C4D2",
  surface: "#FFFFFF",
  navy: "#1B365D",
  navyFill: "rgba(27, 54, 93, 0.13)",
  navyBandEdge: "rgba(27, 54, 93, 0.42)",
  bull: "#0D6B58",
  bullSoft: "rgba(13, 107, 88, 0.42)",
  bear: "#A62626",
  bearSoft: "rgba(166, 38, 38, 0.44)",
  warn: "#965A06",
  warnSoft: "rgba(150, 90, 6, 0.18)",
  slateLine: "#64748B",
};

const FONT_SANS = '12px "IBM Plex Sans", "Segoe UI", system-ui, sans-serif';
const FONT_MONO = '11px "IBM Plex Mono", "Cascadia Mono", Consolas, monospace';

function setupCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(240, Math.floor(rect.width));
  const height = Math.max(140, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
    canvas.width = width * dpr;
    canvas.height = height * dpr;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function niceSteps(min, max, count = 5) {
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let step = mag;
  if (norm > 5) step = 10 * mag;
  else if (norm > 2) step = 5 * mag;
  else if (norm > 1) step = 2 * mag;
  const start = Math.floor(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 0.5; v += step) {
    ticks.push(v);
  }
  return { ticks, min: Math.min(min, ticks[0]), max: Math.max(max, ticks[ticks.length - 1]) };
}

/**
 * Combined Candlestick + Conformal Prediction Fan + Synchronized Volume Anomaly Sub-chart.
 * Returns geometry metadata for hover crosshair and keyboard scrubbing.
 */
export function drawPriceAndVolumeChart(canvas, {
  stock,
  signal,
  forecastDates,
  windowBars = 55,
  hollowMode = false,
  hoverIndex = null,
  zBlock = 2.5,
  zWarn = 1.8,
}) {
  const { ctx, width, height } = setupCanvas(canvas);
  const padL = width < 520 ? 52 : 68;
  const padR = 18;
  const padT = 18;
  const padB = 28;
  const splitGap = 30;

  const plotW = width - padL - padR;
  const usableH = height - padT - padB - splitGap;
  const priceH = Math.round(usableH * 0.70);
  const volTop = padT + priceH + splitGap;
  const volH = usableH - priceH;

  const history = stock.ohlcv.slice(-windowBars);
  const horizon = signal.horizon;
  const totalSlots = history.length + horizon;
  const slotW = plotW / totalSlots;
  const candleW = Math.max(2.5, Math.min(11, slotW * 0.64));

  // Build forecast curve points H+1..H+horizon
  const spot = history[history.length - 1].close;
  const forecastPoints = [];
  for (let k = 1; k <= horizon; k++) {
    const t = Math.pow(k / horizon, 0.85);
    const medPct = signal.predictedReturnPct * t;
    const bandScale = Math.pow(k / horizon, 0.58);
    const lowPct = medPct - (signal.predictedReturnPct - signal.lowerReturnPct) * bandScale;
    const highPct = medPct + (signal.upperReturnPct - signal.predictedReturnPct) * bandScale;
    forecastPoints.push({
      step: k,
      date: forecastDates[k - 1] || `H+${k}`,
      med: roundToTick(spot * (1 + medPct / 100)),
      low: roundToTick(spot * (1 + lowPct / 100), "floor"),
      high: roundToTick(spot * (1 + highPct / 100), "ceil"),
      medPct,
      lowPct,
      highPct,
    });
  }

  // Price bounds including conformal fan
  let pMin = Infinity;
  let pMax = -Infinity;
  history.forEach((b) => {
    if (b.low < pMin) pMin = b.low;
    if (b.high > pMax) pMax = b.high;
  });
  forecastPoints.forEach((p) => {
    if (p.low < pMin) pMin = p.low;
    if (p.high > pMax) pMax = p.high;
  });
  const padPrice = (pMax - pMin) * 0.14;
  const pScale = niceSteps(Math.max(50, pMin - padPrice), pMax + padPrice, 5);
  const priceY = (val) => padT + priceH - ((val - pScale.min) / (pScale.max - pScale.min)) * priceH;
  const slotX = (i) => padL + i * slotW + slotW / 2;

  // Grid & Price Y Axis
  ctx.fillStyle = COLORS.surface;
  ctx.fillRect(0, 0, width, height);

  // Subtle shaded forecast zone background
  const forecastZoneX = padL + history.length * slotW;
  ctx.fillStyle = "rgba(242, 245, 250, 0.72)";
  ctx.fillRect(forecastZoneX, padT, width - padR - forecastZoneX, priceH);

  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  ctx.font = FONT_MONO;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  pScale.ticks.forEach((tick) => {
    const y = Math.round(priceY(tick)) + 0.5;
    if (y < padT - 4 || y > padT + priceH + 4) return;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
    ctx.fillText(formatIdr(tick), padL - 8, y);
  });

  // Forecast divider line ("Hari ini")
  ctx.save();
  ctx.strokeStyle = COLORS.axis;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(Math.round(forecastZoneX) + 0.5, padT);
  ctx.lineTo(Math.round(forecastZoneX) + 0.5, volTop + volH);
  ctx.stroke();
  ctx.restore();

  // Conformal Prediction Band Polygon
  const lastHistX = slotX(history.length - 1);
  const lastHistY = priceY(spot);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(lastHistX, lastHistY);
  forecastPoints.forEach((fp, idx) => {
    ctx.lineTo(slotX(history.length + idx), priceY(fp.high));
  });
  for (let idx = forecastPoints.length - 1; idx >= 0; idx--) {
    ctx.lineTo(slotX(history.length + idx), priceY(forecastPoints[idx].low));
  }
  ctx.closePath();
  ctx.fillStyle = COLORS.navyFill;
  ctx.fill();

  // Diagonal hatch inside CP band for color-independent accessibility
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = "rgba(27, 54, 93, 0.14)";
  ctx.lineWidth = 1;
  for (let hx = forecastZoneX - priceH; hx < width; hx += 9) {
    ctx.beginPath();
    ctx.moveTo(hx, padT + priceH);
    ctx.lineTo(hx + priceH, padT);
    ctx.stroke();
  }
  ctx.restore();

  // Upper & lower CP boundary lines
  ctx.strokeStyle = COLORS.navyBandEdge;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.moveTo(lastHistX, lastHistY);
  forecastPoints.forEach((fp, idx) => ctx.lineTo(slotX(history.length + idx), priceY(fp.high)));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(lastHistX, lastHistY);
  forecastPoints.forEach((fp, idx) => ctx.lineTo(slotX(history.length + idx), priceY(fp.low)));
  ctx.stroke();

  // XGBoost dashed median forecast line
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = COLORS.navy;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(lastHistX, lastHistY);
  forecastPoints.forEach((fp, idx) => ctx.lineTo(slotX(history.length + idx), priceY(fp.med)));
  ctx.stroke();
  ctx.restore();

  // Final forecast marker dot
  const finalFp = forecastPoints[forecastPoints.length - 1];
  const finalX = slotX(history.length + horizon - 1);
  ctx.fillStyle = COLORS.navy;
  ctx.beginPath();
  ctx.arc(finalX, priceY(finalFp.med), 3.5, 0, Math.PI * 2);
  ctx.fill();

  // Compact direct label inside forecast zone (non-overlapping)
  if (width >= 520) {
    ctx.font = FONT_SANS;
    ctx.fillStyle = COLORS.navy;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(`Proyeksi H+${horizon}`, width - padR - 4, padT + 14);
  }

  // Candlesticks
  history.forEach((bar, i) => {
    const cx = Math.round(slotX(i)) + 0.5;
    const isUp = bar.close >= bar.open;
    const color = isUp ? COLORS.bull : COLORS.bear;
    const yHigh = priceY(bar.high);
    const yLow = priceY(bar.low);
    const yOpen = priceY(bar.open);
    const yClose = priceY(bar.close);
    const bodyTop = Math.min(yOpen, yClose);
    const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, yHigh);
    ctx.lineTo(cx, yLow);
    ctx.stroke();

    if (hollowMode && isUp) {
      ctx.fillStyle = COLORS.surface;
      ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);
      ctx.strokeRect(cx - candleW / 2, bodyTop, candleW, bodyH);
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);
    }
  });

  // Price panel bottom rule
  ctx.strokeStyle = COLORS.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT + priceH + 0.5);
  ctx.lineTo(width - padR, padT + priceH + 0.5);
  ctx.stroke();

  // --- Volume Anomaly Sub-chart ---
  const maxVol = Math.max(...history.map((b) => Math.max(b.volumeLot, b.ma20Vol * 1.1)));
  const volY = (v) => volTop + volH - (v / (maxVol * 1.12)) * volH;

  // Sub-chart section label
  ctx.font = FONT_SANS;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText("Volume harian (lot) dan deteksi anomali", padL, volTop - 4);

  // Volume horizontal grid + ticks
  ctx.font = FONT_MONO;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  [0, maxVol * 0.5, maxVol].forEach((val) => {
    const y = Math.round(volY(val)) + 0.5;
    ctx.strokeStyle = COLORS.grid;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
    ctx.fillStyle = COLORS.muted;
    const lbl = val >= 1e6 ? `${formatNumber(val / 1e6, 1)} jt` : val >= 1e3 ? `${Math.round(val / 1e3)} rb` : "0";
    ctx.fillText(lbl, padL - 8, y);
  });

  // Volume bars
  history.forEach((bar, i) => {
    const cx = slotX(i);
    const yTop = volY(bar.volumeLot);
    const hBar = Math.max(1, volTop + volH - yTop);
    const absZ = Math.abs(bar.zScore);
    const isBlocked = absZ >= zBlock;
    const isWarn = !isBlocked && absZ >= zWarn;

    if (isBlocked) {
      ctx.fillStyle = COLORS.bear;
    } else if (isWarn) {
      ctx.fillStyle = COLORS.warn;
    } else {
      ctx.fillStyle = bar.close >= bar.open ? COLORS.bullSoft : COLORS.bearSoft;
    }
    ctx.fillRect(cx - candleW / 2, yTop, candleW, hBar);

    // Non-color marker triangle above anomaly bars
    if (isBlocked || isWarn) {
      const ty = Math.max(volTop + 4, yTop - 6);
      ctx.fillStyle = isBlocked ? COLORS.bear : COLORS.warn;
      ctx.beginPath();
      ctx.moveTo(cx, ty - 4);
      ctx.lineTo(cx - 3.5, ty + 2);
      ctx.lineTo(cx + 3.5, ty + 2);
      ctx.closePath();
      ctx.fill();
    }
  });

  // MA20 Volume line
  ctx.strokeStyle = COLORS.navy;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  history.forEach((bar, i) => {
    const x = slotX(i);
    const y = volY(bar.ma20Vol);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Bottom axis border
  ctx.strokeStyle = COLORS.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, volTop + volH + 0.5);
  ctx.lineTo(width - padR, volTop + volH + 0.5);
  ctx.stroke();

  // X Axis date ticks
  ctx.font = FONT_MONO;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const labelStride = Math.max(6, Math.ceil(totalSlots / (width < 520 ? 4 : 7)));
  for (let i = 0; i < history.length; i += labelStride) {
    ctx.fillText(formatShortDateId(history[i].date), slotX(i), volTop + volH + 8);
  }
  ctx.fillStyle = COLORS.navy;
  ctx.fillText(`H+${horizon}`, slotX(history.length + horizon - 1), volTop + volH + 8);

  // Active crosshair / scrubber line
  if (hoverIndex !== null && hoverIndex >= 0 && hoverIndex < totalSlots) {
    const hx = Math.round(slotX(hoverIndex)) + 0.5;
    ctx.save();
    ctx.strokeStyle = "#334155";
    ctx.setLineDash([2, 2]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx, volTop + volH);
    ctx.stroke();
    ctx.restore();
  }

  return { padL, padR, plotW, slotW, history, forecastPoints, totalSlots };
}

/**
 * Calibration curve: Empirical Coverage vs Target (1 - alpha) for Split CP and CQR.
 */
export function drawCalibrationCurve(canvas, calData, activeAlpha) {
  const { ctx, width, height } = setupCanvas(canvas);
  const padL = 52;
  const padR = 24;
  const padT = 20;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minV = 75;
  const maxV = 98;
  const xPos = (v) => padL + ((v - minV) / (maxV - minV)) * plotW;
  const yPos = (v) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

  // Grid
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  ctx.font = FONT_MONO;
  ctx.fillStyle = COLORS.muted;
  [75, 80, 85, 90, 95].forEach((val) => {
    const y = Math.round(yPos(val)) + 0.5;
    const x = Math.round(xPos(val)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`${val}%`, padL - 8, y);

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(`${val}%`, x, padT + plotH + 8);
  });

  // Active target highlight line
  const activeTarget = Math.round((1 - activeAlpha) * 100);
  const ax = Math.round(xPos(activeTarget)) + 0.5;
  ctx.save();
  ctx.fillStyle = "rgba(27, 54, 93, 0.06)";
  ctx.fillRect(ax - 10, padT, 20, plotH);
  ctx.strokeStyle = COLORS.navyBandEdge;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(ax, padT);
  ctx.lineTo(ax, padT + plotH);
  ctx.stroke();
  ctx.restore();

  // Diagonal ideal line y = x
  ctx.save();
  ctx.strokeStyle = COLORS.axis;
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(xPos(minV), yPos(minV));
  ctx.lineTo(xPos(maxV), yPos(maxV));
  ctx.stroke();
  ctx.restore();

  // Split CP line (dashed ochre)
  ctx.save();
  ctx.strokeStyle = COLORS.warn;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  calData.targetCoverages.forEach((t, i) => {
    const x = xPos(t);
    const y = yPos(calData.splitCpEmpirical[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();

  // Split CP square markers
  calData.targetCoverages.forEach((t, i) => {
    const x = xPos(t);
    const y = yPos(calData.splitCpEmpirical[i]);
    ctx.fillStyle = COLORS.surface;
    ctx.strokeStyle = COLORS.warn;
    ctx.lineWidth = 2;
    ctx.fillRect(x - 4, y - 4, 8, 8);
    ctx.strokeRect(x - 4, y - 4, 8, 8);
  });

  // CQR solid navy line
  ctx.strokeStyle = COLORS.navy;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  calData.targetCoverages.forEach((t, i) => {
    const x = xPos(t);
    const y = yPos(calData.cqrEmpirical[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // CQR filled circle markers
  calData.targetCoverages.forEach((t, i) => {
    const x = xPos(t);
    const y = yPos(calData.cqrEmpirical[i]);
    ctx.fillStyle = COLORS.navy;
    ctx.beginPath();
    ctx.arc(x, y, t === activeTarget ? 5.5 : 4, 0, Math.PI * 2);
    ctx.fill();
  });

  // Axis captions
  ctx.font = FONT_SANS;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "center";
  ctx.fillText("Target cakupan teoretis (1 − α)", padL + plotW / 2, height - 12);
}

/**
 * Histogram of nonconformity residual scores |y - y_hat| with dynamic q_hat(alpha) line.
 */
export function drawNonconformityHistogram(canvas, scores, activeAlpha) {
  const { ctx, width, height } = setupCanvas(canvas);
  const padL = 46;
  const padR = 20;
  const padT = 26;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxBin = 10;
  const binSize = 0.5;
  const numBins = maxBin / binSize;
  const counts = new Array(numBins).fill(0);
  scores.forEach((s) => {
    const idx = Math.min(numBins - 1, Math.floor(s / binSize));
    counts[idx]++;
  });
  const maxCount = Math.max(...counts, 1);

  // Compute empirical quantile q_hat(alpha)
  const sorted = [...scores].sort((a, b) => a - b);
  const qIdx = Math.min(sorted.length - 1, Math.floor((1 - activeAlpha) * (sorted.length + 1)) - 1);
  const qHat = sorted[Math.max(0, qIdx)];

  const xPos = (val) => padL + (Math.min(maxBin, val) / maxBin) * plotW;
  const yPos = (c) => padT + plotH - (c / (maxCount * 1.12)) * plotH;

  // Grid
  ctx.strokeStyle = COLORS.grid;
  ctx.font = FONT_MONO;
  ctx.fillStyle = COLORS.muted;
  [0, Math.round(maxCount / 2), maxCount].forEach((c) => {
    const y = Math.round(yPos(c)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(String(c), padL - 8, y);
  });

  // Bars
  const barW = plotW / numBins;
  counts.forEach((c, i) => {
    const binStart = i * binSize;
    const x = padL + i * barW + 1;
    const y = yPos(c);
    const h = Math.max(0, padT + plotH - y);
    ctx.fillStyle = binStart >= qHat ? "rgba(166, 38, 38, 0.58)" : "rgba(27, 54, 93, 0.66)";
    ctx.fillRect(x, y, Math.max(1, barW - 2), h);
  });

  // q_hat cutoff vertical line
  const qx = Math.round(xPos(qHat)) + 0.5;
  ctx.strokeStyle = COLORS.bear;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(qx, padT - 4);
  ctx.lineTo(qx, padT + plotH);
  ctx.stroke();

  ctx.font = FONT_SANS;
  ctx.fillStyle = COLORS.bear;
  ctx.textAlign = qx > width - 135 ? "right" : "left";
  ctx.textBaseline = "bottom";
  ctx.fillText(`q̂(α=${formatNumber(activeAlpha, 2)}) = ±${formatNumber(qHat, 2)}%`, qx + (qx > width - 135 ? -6 : 6), padT + 4);

  // X ticks
  ctx.font = FONT_MONO;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  [0, 2, 4, 6, 8, 10].forEach((v) => {
    ctx.fillText(`${v}%`, xPos(v), padT + plotH + 8);
  });
  ctx.font = FONT_SANS;
  ctx.fillText("Skor nonconformity |y − ŷ| (horizon 5H)", padL + plotW / 2, height - 12);

  return qHat;
}

/**
 * Scatter plot: Z-score Volume (x) vs |Return Harian| (y) with live Z threshold lines.
 */
export function drawAnomalyScatter(canvas, events, { zWarn, zBlock, ifBlock }) {
  const { ctx, width, height } = setupCanvas(canvas);
  const padL = 52;
  const padR = 22;
  const padT = 20;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xMin = -1.2;
  const xMax = 4.6;
  const yMin = 0;
  const yMax = 10.5;
  const xPos = (v) => padL + ((v - xMin) / (xMax - xMin)) * plotW;
  const yPos = (v) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  // Shaded danger quadrant >= zBlock
  ctx.fillStyle = "rgba(166, 38, 38, 0.06)";
  const xb = xPos(Math.min(xMax, Math.max(xMin, zBlock)));
  ctx.fillRect(xb, padT, width - padR - xb, plotH);

  // Shaded caution strip [zWarn, zBlock]
  const xw = xPos(Math.min(xMax, Math.max(xMin, zWarn)));
  if (xb > xw) {
    ctx.fillStyle = "rgba(150, 90, 6, 0.06)";
    ctx.fillRect(xw, padT, xb - xw, plotH);
  }

  // Grid
  ctx.strokeStyle = COLORS.grid;
  ctx.font = FONT_MONO;
  ctx.fillStyle = COLORS.muted;
  [0, 2, 4, 6, 8, 10].forEach((yVal) => {
    const y = Math.round(yPos(yVal)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`${yVal}%`, padL - 8, y);
  });
  [-1, 0, 1, 2, 3, 4].forEach((xVal) => {
    const x = Math.round(xPos(xVal)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(`${xVal}σ`, x, padT + plotH + 8);
  });

  // Threshold dashed vertical lines
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = COLORS.warn;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(xw, padT);
  ctx.lineTo(xw, padT + plotH);
  ctx.stroke();

  ctx.strokeStyle = COLORS.bear;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(xb, padT);
  ctx.lineTo(xb, padT + plotH);
  ctx.stroke();
  ctx.restore();

  ctx.font = FONT_SANS;
  ctx.textBaseline = "top";
  ctx.textAlign = "right";
  ctx.fillStyle = COLORS.bear;
  ctx.fillText(`Blokir ≥ ${formatNumber(zBlock, 1)}σ`, Math.max(xb - 4, padL + 60), padT + 4);

  // Plot points
  events.forEach((ev) => {
    const x = xPos(ev.zScore);
    const y = yPos(Math.abs(ev.priceChangePct));
    const blocked = Math.abs(ev.zScore) >= zBlock || ev.iforestScore >= ifBlock;
    const warn = !blocked && (Math.abs(ev.zScore) >= zWarn || ev.iforestScore >= 0.50);

    if (blocked) {
      // Triangle for blocked anomaly
      ctx.fillStyle = COLORS.bear;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x - 5.5, y + 4.5);
      ctx.lineTo(x + 5.5, y + 4.5);
      ctx.closePath();
      ctx.fill();
    } else if (warn) {
      // Diamond for caution
      ctx.fillStyle = COLORS.warn;
      ctx.beginPath();
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x + 5, y);
      ctx.lineTo(x, y + 5);
      ctx.lineTo(x - 5, y);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = ev.isLatest ? COLORS.navy : "rgba(100, 116, 139, 0.36)";
      ctx.beginPath();
      ctx.arc(x, y, ev.isLatest ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Label latest notable points with collision-free offsets
    if (ev.isLatest && (blocked || warn || ev.ticker === "BBCA" || ev.ticker === "BMRI")) {
      ctx.font = FONT_MONO;
      ctx.fillStyle = COLORS.ink;
      const offsetMap = {
        GOTO: { dx: -8, dy: 2, align: "right" },
        UNTR: { dx: 8, dy: -4, align: "left" },
        BBRI: { dx: 8, dy: 4, align: "left" },
        BBCA: { dx: 8, dy: -4, align: "left" },
        BMRI: { dx: 8, dy: 2, align: "left" },
      };
      const cfg = offsetMap[ev.ticker] || {
        dx: x > width - 80 ? -8 : 8,
        dy: -2,
        align: x > width - 80 ? "right" : "left",
      };
      ctx.textAlign = cfg.align;
      ctx.textBaseline = "middle";
      ctx.fillText(ev.ticker, x + cfg.dx, y + cfg.dy);
    }
  });

  // Axis captions
  ctx.font = FONT_SANS;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "center";
  ctx.fillText("Z-score volume harian (20 hari bursa)", padL + plotW / 2, height - 12);
}

/**
 * Walk-forward Equity Curve & synchronized Underwater Drawdown charts.
 */
export function drawEquityAndDrawdown(eqCanvas, ddCanvas, rows, { includeFees, activeSeries }) {
  const getVal = (row, key) => {
    if (key === "ihsg") return row.ihsg;
    if (key === "raw") return includeFees ? row.xgbRawNet : row.xgbRawGross;
    if (key === "cp") return includeFees ? row.xgbCpNet : row.xgbCpGross;
    return includeFees ? row.xgbFullNet : row.xgbFullGross;
  };

  // Normalize start of selected window to 100
  const base = {};
  ["ihsg", "raw", "cp", "full"].forEach((k) => {
    base[k] = getVal(rows[0], k) || 100;
  });
  const norm = (row, k) => (getVal(row, k) / base[k]) * 100;

  const seriesMeta = [
    { key: "full", color: COLORS.navy, width: 2.4, dash: [] },
    { key: "cp", color: COLORS.bull, width: 1.8, dash: [] },
    { key: "raw", color: COLORS.warn, width: 1.6, dash: [5, 3] },
    { key: "ihsg", color: COLORS.slateLine, width: 1.4, dash: [2, 3] },
  ];

  // --- Equity Curve ---
  const eq = setupCanvas(eqCanvas);
  const padL = 52;
  const padR = 20;
  const padT = 16;
  const padB = 30;
  const plotW = eq.width - padL - padR;
  const plotH = eq.height - padT - padB;

  let eMin = Infinity;
  let eMax = -Infinity;
  rows.forEach((r) => {
    seriesMeta.forEach((s) => {
      if (!activeSeries[s.key]) return;
      const v = norm(r, s.key);
      if (v < eMin) eMin = v;
      if (v > eMax) eMax = v;
    });
  });
  if (!isFinite(eMin)) { eMin = 80; eMax = 120; }
  const eScale = niceSteps(eMin - 3, eMax + 3, 5);
  const xPos = (i) => padL + (i / Math.max(1, rows.length - 1)) * plotW;
  const yPos = (v) => padT + plotH - ((v - eScale.min) / (eScale.max - eScale.min)) * plotH;

  eq.ctx.strokeStyle = COLORS.grid;
  eq.ctx.font = FONT_MONO;
  eq.ctx.fillStyle = COLORS.muted;
  eScale.ticks.forEach((t) => {
    const y = Math.round(yPos(t)) + 0.5;
    eq.ctx.beginPath();
    eq.ctx.moveTo(padL, y);
    eq.ctx.lineTo(eq.width - padR, y);
    eq.ctx.stroke();
    eq.ctx.textAlign = "right";
    eq.ctx.textBaseline = "middle";
    eq.ctx.fillText(String(Math.round(t)), padL - 8, y);
  });

  // Baseline 100
  if (eScale.min <= 100 && eScale.max >= 100) {
    eq.ctx.strokeStyle = COLORS.axis;
    eq.ctx.beginPath();
    eq.ctx.moveTo(padL, Math.round(yPos(100)) + 0.5);
    eq.ctx.lineTo(eq.width - padR, Math.round(yPos(100)) + 0.5);
    eq.ctx.stroke();
  }

  seriesMeta.forEach((s) => {
    if (!activeSeries[s.key]) return;
    eq.ctx.save();
    eq.ctx.strokeStyle = s.color;
    eq.ctx.lineWidth = s.width;
    eq.ctx.setLineDash(s.dash);
    eq.ctx.beginPath();
    rows.forEach((r, i) => {
      const x = xPos(i);
      const y = yPos(norm(r, s.key));
      if (i === 0) eq.ctx.moveTo(x, y);
      else eq.ctx.lineTo(x, y);
    });
    eq.ctx.stroke();
    eq.ctx.restore();
  });

  // X Labels
  const stride = Math.max(1, Math.floor(rows.length / 6));
  eq.ctx.textAlign = "center";
  eq.ctx.textBaseline = "top";
  for (let i = 0; i < rows.length; i += stride) {
    eq.ctx.fillText(rows[i].date.slice(0, 7), xPos(i), padT + plotH + 8);
  }

  // --- Underwater Drawdown ---
  const dd = setupCanvas(ddCanvas);
  const ddPadT = 14;
  const ddPadB = 28;
  const ddH = dd.height - ddPadT - ddPadB;
  const ddPlotW = dd.width - padL - padR;

  const drawdowns = {};
  let minDd = -5;
  seriesMeta.forEach((s) => {
    let peak = -Infinity;
    drawdowns[s.key] = rows.map((r) => {
      const v = norm(r, s.key);
      if (v > peak) peak = v;
      const dVal = ((v - peak) / peak) * 100;
      if (activeSeries[s.key] && dVal < minDd) minDd = dVal;
      return dVal;
    });
  });

  const ddScale = niceSteps(minDd - 2, 0, 4);
  const ddx = (i) => padL + (i / Math.max(1, rows.length - 1)) * ddPlotW;
  const ddy = (v) => ddPadT + ddH - ((v - ddScale.min) / (0 - ddScale.min)) * ddH;

  dd.ctx.strokeStyle = COLORS.grid;
  dd.ctx.font = FONT_MONO;
  dd.ctx.fillStyle = COLORS.muted;
  ddScale.ticks.filter((t) => t <= 0.1).forEach((t) => {
    const y = Math.round(ddy(t)) + 0.5;
    dd.ctx.beginPath();
    dd.ctx.moveTo(padL, y);
    dd.ctx.lineTo(dd.width - padR, y);
    dd.ctx.stroke();
    dd.ctx.textAlign = "right";
    dd.ctx.textBaseline = "middle";
    dd.ctx.fillText(`${Math.round(t)}%`, padL - 8, y);
  });

  seriesMeta.forEach((s) => {
    if (!activeSeries[s.key]) return;
    dd.ctx.save();
    dd.ctx.strokeStyle = s.color;
    dd.ctx.lineWidth = s.key === "full" ? 2.1 : 1.4;
    dd.ctx.setLineDash(s.dash);
    dd.ctx.beginPath();
    drawdowns[s.key].forEach((dVal, i) => {
      if (i === 0) dd.ctx.moveTo(ddx(i), ddy(dVal));
      else dd.ctx.lineTo(ddx(i), ddy(dVal));
    });
    dd.ctx.stroke();
    dd.ctx.restore();
  });

  dd.ctx.textAlign = "center";
  dd.ctx.textBaseline = "top";
  for (let i = 0; i < rows.length; i += stride) {
    dd.ctx.fillText(rows[i].date.slice(0, 7), ddx(i), ddPadT + ddH + 8);
  }
}

/**
 * Returns tooltip HTML text for a hovered slot index on the primary price/volume chart.
 */
export function buildChartReadout(meta, idx) {
  if (!meta || idx === null || idx < 0 || idx >= meta.totalSlots) return null;
  if (idx < meta.history.length) {
    const b = meta.history[idx];
    return {
      isForecast: false,
      label: formatShortDateId(b.date),
      parts: [
        `O ${formatIdr(b.open)}`,
        `H ${formatIdr(b.high)}`,
        `L ${formatIdr(b.low)}`,
        `C ${formatIdr(b.close)}`,
        `Vol ${formatIdr(b.volumeLot)} lot`,
        `Z ${formatSigned(b.zScore)}`,
      ],
    };
  }
  const fp = meta.forecastPoints[idx - meta.history.length];
  return {
    isForecast: true,
    label: `Proyeksi H+${fp.step} (${formatShortDateId(fp.date)})`,
    parts: [
      `Median ${formatIdr(fp.med)} (${formatSigned(fp.medPct)}%)`,
      `CP bawah ${formatIdr(fp.low)}`,
      `CP atas ${formatIdr(fp.high)}`,
    ],
  };
}
