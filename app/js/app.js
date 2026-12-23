// Main UI controller for SinyalBEI (vanilla ES module, zero external deps).

import {
  ANOMALY_EVENTS,
  AS_OF_DATE,
  BACKTEST_DATA,
  CALIBRATION_DATA,
  FORECAST_DATES,
  MODEL_REGISTRY,
  STOCKS,
} from "./data.js";
import {
  DEFAULT_THRESHOLDS,
  calculatePositionSize,
  evaluateSignal,
  formatDateId,
  formatIdr,
  formatNumber,
  formatPrice,
  formatShortDateId,
  formatSigned,
  getTickSize,
  roundToTick,
} from "./idx-rules.js";
import {
  buildChartReadout,
  drawAnomalyScatter,
  drawCalibrationCurve,
  drawEquityAndDrawdown,
  drawNonconformityHistogram,
  drawPriceAndVolumeChart,
} from "./charts.js";

const state = {
  view: "desk",
  selectedTicker: "BBCA",
  alpha: 0.10,
  horizon: 5,
  windowBars: 55,
  hollowMode: false,
  hoverIndex: null,
  wlQuery: "",
  wlFilter: "all",
  thresholds: { ...DEFAULT_THRESHOLDS },
  calcCapital: 100000000,
  calcRiskPct: 1.5,
  calcEntry: 9875,
  calcStop: 9575,
  calcDirtyStop: false,
  // Screener
  scrSearch: "",
  scrSector: "all",
  scrDecision: "all",
  scrMaxWidth: 20,
  scrSortKey: "pred",
  scrSortDir: "desc",
  // Backtest
  btPeriod: "all",
  btIncludeFees: true,
  btSeries: { full: true, cp: true, raw: true, ihsg: true },
  btTradeFilter: "all",
  // Pipeline simulation
  pipelineRunning: false,
  pipelineSteps: [
    { name: "Ingest data OHLCV EOD", status: "Siap" },
    { name: "Validasi integritas & corporate action", status: "Siap" },
    { name: "Ekstraksi fitur teknikal & IHSG", status: "Siap" },
    { name: "Deteksi anomali volume (Z + Isolation Forest)", status: "Siap" },
    { name: "Inferensi XGBoost multi-horizon", status: "Siap" },
    { name: "Kalkulasi pita Conformal Prediction", status: "Siap" },
  ],
  pipelineRuns: [...MODEL_REGISTRY.recentRuns],
};

let lastChartMeta = null;
let toastTimer = null;

function badgeSvg(type) {
  if (type === "lolos" || type === "beli") {
    return '<svg class="badge-svg" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.5" fill="currentColor"/></svg>';
  }
  if (type === "waspada") {
    return '<svg class="badge-svg" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,1 11,6 6,11 1,6" fill="currentColor"/></svg>';
  }
  if (type === "diblokir" || type === "hindari") {
    return '<svg class="badge-svg" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,1.5 11,10.5 1,10.5" fill="currentColor"/></svg>';
  }
  return '<svg class="badge-svg" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor"/></svg>';
}

function renderBadge(key, label) {
  const cls = key === "beli" ? "badge-beli"
    : key === "lolos" ? "badge-lolos"
    : key === "waspada" ? "badge-waspada"
    : key === "diblokir" ? "badge-diblokir"
    : key === "hindari" ? "badge-hindari"
    : "badge-tahan";
  return `<span class="badge ${cls}">${badgeSvg(key)}${escapeHtml(label)}</span>`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function getStock(ticker) {
  return STOCKS.find((s) => s.ticker === ticker) || STOCKS[0];
}

function syncCalcDefaults(stock, signal) {
  state.calcEntry = signal.spot;
  state.calcStop = signal.suggestedStopPrice;
  state.calcDirtyStop = false;
  const entryEl = document.getElementById("calc-entry");
  const stopEl = document.getElementById("calc-stop");
  entryEl.value = state.calcEntry;
  entryEl.step = signal.tickSize;
  stopEl.value = state.calcStop;
  stopEl.step = signal.tickSize;
  document.getElementById("calc-tick-hint").textContent = `Fraksi tick BEI: Rp ${signal.tickSize}`;
}

function switchView(viewName) {
  state.view = viewName;
  document.getElementById("toast").hidden = true;
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    if (btn.dataset.view === viewName) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  document.querySelectorAll(".view-panel").forEach((sec) => {
    sec.hidden = sec.id !== `view-${viewName}`;
  });
  renderActiveView();
}

function renderActiveView() {
  if (state.view === "desk") renderDesk();
  else if (state.view === "screener") renderScreener();
  else if (state.view === "calibration") renderCalibration();
  else if (state.view === "anomaly") renderAnomalyView();
  else if (state.view === "backtest") renderBacktest();
}

// --- VIEW 1: MEJA KEPUTUSAN ---
function renderWatchlist() {
  const q = state.wlQuery.trim().toLowerCase();
  const filtered = STOCKS.map((s) => ({ stock: s, sig: evaluateSignal(s, { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds }) }))
    .filter(({ stock, sig }) => {
      if (state.wlFilter !== "all" && sig.gateStatus !== state.wlFilter) return false;
      if (q && !(`${stock.ticker} ${stock.companyName} ${stock.sector}`).toLowerCase().includes(q)) return false;
      return true;
    });

  document.getElementById("wl-count").textContent = `${filtered.length} emiten`;
  const container = document.getElementById("watchlist-list");
  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state">Tidak ada emiten yang sesuai pencarian.</div>';
    return;
  }

  container.innerHTML = filtered.map(({ stock, sig }) => {
    const last = stock.ohlcv[stock.ohlcv.length - 1];
    const chgCls = last.changePct > 0 ? "pos" : last.changePct < 0 ? "neg" : "muted";
    const selected = stock.ticker === state.selectedTicker;
    return `
      <button type="button" role="option" class="wl-row" data-ticker="${stock.ticker}" aria-selected="${selected}">
        <div style="min-width:0;">
          <div class="wl-ticker">${stock.ticker}</div>
          <div class="wl-name">${escapeHtml(stock.companyName)}</div>
        </div>
        <div>
          <div class="wl-price">${formatIdr(last.close)}</div>
          <div class="wl-chg ${chgCls}">${formatSigned(last.changePct, 2, "%")}</div>
        </div>
        <div class="wl-meta-row">
          ${renderBadge(sig.gateStatus, sig.gateLabel)}
          <span class="mono ${sig.predictedReturnPct >= 0 ? "pos" : "neg"}" style="font-size:12px;">${state.horizon}H ${formatSigned(sig.predictedReturnPct, 1, "%")}</span>
        </div>
      </button>
    `;
  }).join("");

  container.querySelectorAll(".wl-row").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectTicker(btn.dataset.ticker);
    });
  });
}

function selectTicker(ticker) {
  state.selectedTicker = ticker;
  state.hoverIndex = null;
  const stock = getStock(ticker);
  const sig = evaluateSignal(stock, { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds });
  syncCalcDefaults(stock, sig);
  renderDesk();
}

function renderDesk() {
  renderWatchlist();
  const stock = getStock(state.selectedTicker);
  const last = stock.ohlcv[stock.ohlcv.length - 1];
  const prev = stock.ohlcv[stock.ohlcv.length - 2];
  const diffIdr = last.close - prev.close;
  const sig = evaluateSignal(stock, { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds });

  if (!state.calcDirtyStop) {
    syncCalcDefaults(stock, sig);
  }

  document.getElementById("desk-ticker").textContent = stock.ticker;
  document.getElementById("desk-company").textContent = stock.companyName;
  document.getElementById("desk-attrs").innerHTML = `
    <span>Sektor: ${escapeHtml(stock.sector)}</span>
    <span>Papan: ${escapeHtml(stock.board)}${stock.isLq45 ? " (LQ45)" : " (IDX80)"}</span>
    <span>Fraksi tick: Rp ${sig.tickSize}</span>
    <span>Likuiditas: ${escapeHtml(stock.liquidityTier)}</span>
  `;

  document.getElementById("desk-spot").textContent = formatPrice(last.close);
  const deltaEl = document.getElementById("desk-delta");
  deltaEl.textContent = `${formatSigned(last.changePct, 2, "%")} (${diffIdr >= 0 ? "+" : "−"}Rp ${formatIdr(Math.abs(diffIdr))})`;
  deltaEl.className = `spot-delta ${diffIdr > 0 ? "pos" : diffIdr < 0 ? "neg" : "muted"}`;

  const badgeWrap = document.getElementById("desk-decision-badge");
  badgeWrap.outerHTML = `<span id="desk-decision-badge" class="badge badge-${sig.decisionKey}">${badgeSvg(sig.decisionKey)}${escapeHtml(sig.decisionLabel)}</span>`;
  document.getElementById("desk-gate-text").textContent = `Filter risiko: ${sig.gateLabel}`;
  document.getElementById("desk-rationale").innerHTML = `<strong>Alasan keputusan:</strong> ${escapeHtml(sig.rationale)}`;

  document.getElementById("lbl-pred-horizon").textContent = `Prediksi XGBoost (${state.horizon}H)`;
  const metPred = document.getElementById("met-pred");
  metPred.textContent = formatSigned(sig.predictedReturnPct, 2, "%");
  metPred.className = `metric-value ${sig.predictedReturnPct > 0 ? "pos" : sig.predictedReturnPct < 0 ? "neg" : ""}`;
  document.getElementById("met-pred-price").textContent = `Target median ${formatPrice(sig.predictedPrice)}`;

  document.getElementById("lbl-cp-range").textContent = `Rentang Conformal (${sig.coveragePct}%)`;
  document.getElementById("met-cp-pct").textContent = `${formatSigned(sig.lowerReturnPct, 1)}% s.d. ${formatSigned(sig.upperReturnPct, 1)}%`;
  document.getElementById("met-cp-price").textContent = `${formatIdr(sig.lowerPrice)} – ${formatIdr(sig.upperPrice)} (lebar ${formatNumber(sig.widthPct, 1)}%)`;

  const metZ = document.getElementById("met-anom-z");
  metZ.textContent = `${formatSigned(stock.anomaly.zScore, 2)}σ (${formatNumber(last.volRatio, 2)}×)`;
  metZ.className = `metric-value ${sig.gateStatus === "diblokir" ? "neg" : sig.gateStatus === "waspada" ? "warn-text" : "pos"}`;
  document.getElementById("met-anom-if").textContent = `Skor IF ${formatNumber(stock.anomaly.iforestScore, 2)} (${stock.anomaly.label})`;

  const metRr = document.getElementById("met-rr");
  metRr.textContent = sig.rewardToRisk > 0 ? `${formatNumber(sig.rewardToRisk, 2)}×` : "−";
  document.getElementById("met-size-cap").textContent = sig.sizeMultiplier === 1
    ? "Porsi risiko penuh (100%)"
    : sig.sizeMultiplier === 0.5
    ? "Porsi dibatasi (50%)"
    : "Posisi baru ditahan (0%)";

  // Draw Price + Volume Canvas
  const canvas = document.getElementById("main-price-canvas");
  lastChartMeta = drawPriceAndVolumeChart(canvas, {
    stock,
    signal: sig,
    forecastDates: FORECAST_DATES,
    windowBars: state.windowBars,
    hollowMode: state.hollowMode,
    hoverIndex: state.hoverIndex,
    zBlock: state.thresholds.zBlock,
    zWarn: state.thresholds.zWarn,
  });
  updateChartReadout();

  // Render SHAP bars
  const maxShap = Math.max(...stock.shap.map((d) => Math.abs(d.shap)), 0.5);
  document.getElementById("shap-container").innerHTML = stock.shap.map((d) => {
    const pct = Math.min(50, (Math.abs(d.shap) / maxShap) * 48);
    const isPos = d.shap >= 0;
    return `
      <div class="shap-row">
        <div class="shap-label">
          ${escapeHtml(d.feature)}
          <span class="shap-val">${escapeHtml(d.value)}</span>
        </div>
        <div class="shap-track" aria-hidden="true">
          <div class="shap-zero"></div>
          <div class="shap-bar ${isPos ? "pos" : "neg"}" style="width:${pct.toFixed(1)}%;"></div>
        </div>
        <div class="num ${isPos ? "pos" : "neg"}" style="font-size:12px; font-weight:600;">${formatSigned(d.shap, 2)}%</div>
      </div>
    `;
  }).join("");

  renderCalculator(sig);
  renderForecastAndHistoryTables(stock, sig);
}

function updateChartReadout() {
  const el = document.getElementById("chart-readout");
  const ro = buildChartReadout(lastChartMeta, state.hoverIndex);
  if (!ro) {
    el.innerHTML = "<span>Sorot grafik atau tekan panah kiri/kanan untuk menampilkan nilai OHLC, volume lot, dan Z-score.</span>";
    return;
  }
  el.innerHTML = `<strong>${escapeHtml(ro.label)}</strong>` + ro.parts.map((p) => `<span>${escapeHtml(p)}</span>`).join("");
}

function renderCalculator(sig) {
  const res = calculatePositionSize({
    capitalIdr: state.calcCapital,
    maxRiskPct: state.calcRiskPct,
    entryPrice: state.calcEntry,
    stopLossPrice: state.calcStop,
    targetPrice: sig.predictedPrice,
    sizeMultiplier: sig.sizeMultiplier,
  });

  const out = document.getElementById("calc-result");
  if (!res.valid) {
    out.innerHTML = `<div class="calc-error" role="alert">${escapeHtml(res.error)}</div>`;
    return;
  }

  out.innerHTML = `
    <div class="calc-output">
      <div class="calc-kv featured">
        <span>Rekomendasi ukuran posisi</span>
        <strong>${formatIdr(res.lots)} lot (${formatIdr(res.shares)} lembar)</strong>
      </div>
      <div class="calc-kv">
        <span>Nilai order bruto</span>
        <span class="mono">${formatPrice(res.grossOrder)}</span>
      </div>
      <div class="calc-kv">
        <span>Estimasi biaya beli (0,15%)</span>
        <span class="mono">${formatPrice(res.buyFee)}</span>
      </div>
      <div class="calc-kv">
        <span>Rugi maks. bersih</span>
        <span class="mono neg">${formatPrice(res.maxLossNet)}</span>
      </div>
      <div class="calc-kv">
        <span>Estimasi biaya jual (0,25%)</span>
        <span class="mono">${formatPrice(res.sellFeeEst)}</span>
      </div>
      <div class="calc-kv">
        <span>Masuk / stop valid</span>
        <span class="mono">${formatIdr(res.entryPrice)} / ${formatIdr(res.stopLossPrice)}</span>
      </div>
      <div class="calc-kv">
        <span>Porsi modal terpakai</span>
        <span class="mono">${formatNumber(res.capitalUsedPct || 0, 1)}%</span>
      </div>
    </div>
    <p class="calc-note">${escapeHtml(res.note)}</p>
  `;
}

function renderForecastAndHistoryTables(stock, activeSig) {
  document.getElementById("forecast-table-sub").textContent = `Interval Conformal Prediction tingkat kepercayaan ${activeSig.coveragePct}% (α = ${formatNumber(state.alpha, 2)}).`;
  const fBody = document.getElementById("forecast-table-body");
  fBody.innerHTML = [1, 3, 5, 10].map((h) => {
    const s = evaluateSignal(stock, { alpha: state.alpha, horizon: h, thresholds: state.thresholds });
    const hl = h === state.horizon ? ' class="row-highlight"' : "";
    return `
      <tr${hl}>
        <td style="white-space:nowrap;">H+${h} (${formatShortDateId(FORECAST_DATES[h - 1])})</td>
        <td class="num ${s.predictedReturnPct >= 0 ? "pos" : "neg"}">${formatIdr(s.predictedPrice)} (${formatSigned(s.predictedReturnPct, 1)}%)</td>
        <td class="num">${formatIdr(s.lowerPrice)} (${formatSigned(s.lowerReturnPct, 1)}%)</td>
        <td class="num">${formatIdr(s.upperPrice)} (${formatSigned(s.upperReturnPct, 1)}%)</td>
        <td class="num">${formatNumber(s.widthPct, 1)}%</td>
      </tr>
    `;
  }).join("");

  const hBody = document.getElementById("history-table-body");
  hBody.innerHTML = stock.recentSignals.map((r) => {
    const covText = r.covered === null
      ? '<span class="muted">Menunggu</span>'
      : r.covered
      ? '<span class="pos">Tercakup</span>'
      : '<span class="neg">Di luar CP</span>';
    const dKey = r.decision.includes("Beli") ? "beli"
      : r.decision.includes("Tunggu") ? "diblokir"
      : r.decision.includes("Hindari") ? "hindari" : "tahan";
    return `
      <tr>
        <td class="mono" style="white-space:nowrap;">${formatShortDateId(r.date)}</td>
        <td class="num">${formatIdr(r.close)}</td>
        <td class="num ${r.predPct >= 0 ? "pos" : "neg"}">${formatSigned(r.predPct, 1)}%</td>
        <td class="num ${Math.abs(r.zScore) >= state.thresholds.zBlock ? "neg" : Math.abs(r.zScore) >= state.thresholds.zWarn ? "warn-text" : ""}">${formatSigned(r.zScore, 2)}σ</td>
        <td>${renderBadge(dKey, r.decision)}</td>
        <td style="font-size:12px;">${covText}</td>
      </tr>
    `;
  }).join("");
}

// --- VIEW 2: SCREENER HARIAN ---
function getScreenerRows() {
  const q = state.scrSearch.trim().toLowerCase();
  const rows = STOCKS.map((stock) => {
    const sig = evaluateSignal(stock, { alpha: state.alpha, horizon: 5, thresholds: state.thresholds });
    return {
      stock,
      ticker: stock.ticker,
      company: stock.companyName,
      sector: stock.sector,
      spot: sig.spot,
      pred: sig.predictedReturnPct,
      lower: sig.lowerReturnPct,
      upper: sig.upperReturnPct,
      width: sig.widthPct,
      zScore: stock.anomaly.zScore,
      rr: sig.rewardToRisk,
      sig,
    };
  }).filter((r) => {
    if (q && !(`${r.ticker} ${r.company} ${r.sector}`).toLowerCase().includes(q)) return false;
    if (state.scrSector !== "all" && r.sector !== state.scrSector) return false;
    if (state.scrDecision !== "all" && r.sig.decision !== state.scrDecision) return false;
    if (r.width > state.scrMaxWidth) return false;
    return true;
  });

  const dir = state.scrSortDir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    const key = state.scrSortKey;
    if (key === "ticker") return a.ticker.localeCompare(b.ticker) * dir;
    return ((a[key] ?? 0) - (b[key] ?? 0)) * dir;
  });
  return rows;
}

function renderScreener() {
  const rows = getScreenerRows();
  const tbody = document.getElementById("screener-body");
  const empty = document.getElementById("screener-empty");

  if (rows.length === 0) {
    tbody.innerHTML = "";
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  // Map [-12%, +12%] onto range bullet bar
  const mapPct = (val) => Math.max(0, Math.min(100, ((val + 12) / 24) * 100));

  tbody.innerHTML = rows.map((r) => {
    const left = mapPct(r.lower);
    const right = mapPct(r.upper);
    const dot = mapPct(r.pred);
    return `
      <tr class="clickable" data-ticker="${r.ticker}">
        <td>
          <div class="mono" style="font-weight:700; color:var(--navy);">${r.ticker}</div>
          <div class="muted" style="font-size:12px;">${escapeHtml(r.company)}</div>
        </td>
        <td>${escapeHtml(r.sector)}</td>
        <td class="num">${formatIdr(r.spot)}</td>
        <td class="num ${r.pred >= 0 ? "pos" : "neg"}">${formatSigned(r.pred, 2)}%</td>
        <td class="range-cell">
          <div class="range-track" aria-hidden="true">
            <div class="range-zero" style="left:50%;"></div>
            <div class="range-span" style="left:${left.toFixed(1)}%; width:${Math.max(2, right - left).toFixed(1)}%;"></div>
            <div class="range-dot" style="left:${dot.toFixed(1)}%;"></div>
          </div>
          <div class="range-labels">
            <span>${formatSigned(r.lower, 1)}%</span>
            <span>${formatSigned(r.upper, 1)}%</span>
          </div>
        </td>
        <td class="num">${formatNumber(r.width, 1)}%</td>
        <td class="num ${r.sig.gateStatus === "diblokir" ? "neg" : r.sig.gateStatus === "waspada" ? "warn-text" : ""}">${formatSigned(r.zScore, 2)}σ</td>
        <td class="num">${r.rr > 0 ? `${formatNumber(r.rr, 2)}×` : "−"}</td>
        <td>${renderBadge(r.sig.decisionKey, r.sig.decisionLabel)}</td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("tr.clickable").forEach((tr) => {
    tr.addEventListener("click", () => {
      state.selectedTicker = tr.dataset.ticker;
      state.calcDirtyStop = false;
      switchView("desk");
    });
  });
}

function exportScreenerCsv() {
  const rows = getScreenerRows();
  const headers = ["tanggal", "alpha", "ticker", "perusahaan", "sektor", "harga_idr", "pred_5h_pct", "cp_bawah_pct", "cp_atas_pct", "lebar_cp_pct", "z_score_vol", "rasio_imbal_risiko", "keputusan"];
  const lines = [headers.join(",")];
  rows.forEach((r) => {
    lines.push([
      AS_OF_DATE,
      state.alpha,
      r.ticker,
      `"${r.company}"`,
      `"${r.sector}"`,
      r.spot,
      r.pred,
      r.lower,
      r.upper,
      r.width,
      r.zScore,
      r.rr,
      `"${r.sig.decisionLabel}"`,
    ].join(","));
  });
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sinyalbei-screener-${AS_OF_DATE}-alpha${state.alpha}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`CSV diunduh (${rows.length} emiten).`);
}

// --- VIEW 3: KALIBRASI CP ---
function renderCalibration() {
  drawCalibrationCurve(document.getElementById("cal-curve-canvas"), CALIBRATION_DATA, state.alpha);
  const qHat = drawNonconformityHistogram(document.getElementById("cal-hist-canvas"), CALIBRATION_DATA.nonconformityScores, state.alpha);
  document.getElementById("hist-sub").textContent = `Kuantil potong aktif q̂(α = ${formatNumber(state.alpha, 2)}) adalah ±${formatNumber(qHat, 2)}% (n = 600 sampel residu kalibrasi).`;

  document.getElementById("model-comp-body").innerHTML = CALIBRATION_DATA.modelComparison.map((m) => `
    <tr${m.highlight ? ' class="row-highlight"' : ""}>
      <td>${escapeHtml(m.model)}</td>
      <td class="num">${formatNumber(m.rmse, 2)}</td>
      <td class="num">${formatNumber(m.mae, 2)}</td>
      <td class="num">${formatNumber(m.dirAcc, 1)}%</td>
      <td class="num">${m.picp90 === null ? "—" : `${formatNumber(m.picp90, 1)}%`}</td>
      <td class="num">${m.mpiw90 === null ? "—" : `${formatNumber(m.mpiw90, 2)}%`}</td>
      <td class="num">${formatNumber(m.sharpe, 2)}</td>
      <td class="num neg">${formatSigned(m.mdd, 1)}%</td>
    </tr>
  `).join("");

  document.getElementById("horizon-cal-body").innerHTML = CALIBRATION_DATA.horizonCoverage90.map((h) => `
    <tr>
      <td class="mono">${h.horizon}</td>
      <td class="num">${formatNumber(h.splitCp, 1)}%</td>
      <td class="num pos">${formatNumber(h.cqr, 1)}%</td>
      <td class="num">${formatNumber(h.meanWidth, 2)}%</td>
    </tr>
  `).join("");
}

// --- VIEW 4: FILTER ANOMALI VOLUME ---
function renderAnomalyView() {
  document.getElementById("val-z-block").textContent = `${formatNumber(state.thresholds.zBlock, 1)}σ`;
  document.getElementById("val-if-block").textContent = formatNumber(state.thresholds.ifBlock, 2);

  let countLolos = 0;
  let countWaspada = 0;
  let countBlokir = 0;
  STOCKS.forEach((s) => {
    const sig = evaluateSignal(s, { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds });
    if (sig.gateStatus === "lolos") countLolos++;
    else if (sig.gateStatus === "waspada") countWaspada++;
    else countBlokir++;
  });
  document.getElementById("anom-impact-summary").innerHTML = `
    <span class="pos">Lolos ${countLolos}</span> &nbsp;|&nbsp;
    <span class="warn-text">Waspada ${countWaspada}</span> &nbsp;|&nbsp;
    <span class="neg">Diblokir ${countBlokir}</span>
  `;

  drawAnomalyScatter(document.getElementById("anom-scatter-canvas"), ANOMALY_EVENTS, state.thresholds);

  const visibleEvents = ANOMALY_EVENTS.filter((e) => !e.backgroundOnly)
    .sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));

  document.getElementById("anomaly-log-body").innerHTML = visibleEvents.map((ev) => {
    const blocked = Math.abs(ev.zScore) >= state.thresholds.zBlock || ev.iforestScore >= state.thresholds.ifBlock;
    const warn = !blocked && (Math.abs(ev.zScore) >= state.thresholds.zWarn || ev.iforestScore >= state.thresholds.ifWarn);
    const key = blocked ? "diblokir" : warn ? "waspada" : "lolos";
    const lbl = blocked ? "Diblokir" : warn ? "Waspada" : "Lolos";
    return `
      <tr>
        <td class="mono" style="white-space:nowrap;">${formatShortDateId(ev.date)}${ev.isLatest ? " (kini)" : ""}</td>
        <td class="mono" style="font-weight:700; color:var(--navy);">${ev.ticker}</td>
        <td class="num">${formatNumber(ev.volRatio, 2)}×</td>
        <td class="num ${blocked ? "neg" : warn ? "warn-text" : ""}">${formatSigned(ev.zScore, 2)}σ</td>
        <td class="num">${formatNumber(ev.iforestScore, 2)}</td>
        <td class="num ${ev.priceChangePct >= 0 ? "pos" : "neg"}">${formatSigned(ev.priceChangePct, 2)}%</td>
        <td>${escapeHtml(ev.anomalyType)}</td>
        <td>${renderBadge(key, lbl)}</td>
        <td style="max-width:300px; font-size:12px; color:var(--ink-secondary);">${escapeHtml(ev.explanation)}</td>
      </tr>
    `;
  }).join("");
}

// --- VIEW 5: SIMULASI & BACKTEST ---
function renderBacktest() {
  const rows = state.btPeriod === "all"
    ? BACKTEST_DATA.rows
    : BACKTEST_DATA.rows.filter((r) => String(r.year) === state.btPeriod);

  drawEquityAndDrawdown(
    document.getElementById("bt-equity-canvas"),
    document.getElementById("bt-dd-canvas"),
    rows,
    { includeFees: state.btIncludeFees, activeSeries: state.btSeries }
  );

  const strategies = [
    { key: "full", name: "XGBoost + CQR + Filter Volume", rawKey: state.btIncludeFees ? "xgbFullNet" : "xgbFullGross", highlight: true },
    { key: "cp", name: "XGBoost + CQR (tanpa filter volume)", rawKey: state.btIncludeFees ? "xgbCpNet" : "xgbCpGross" },
    { key: "raw", name: "XGBoost murni (tanpa CP & filter)", rawKey: state.btIncludeFees ? "xgbRawNet" : "xgbRawGross" },
    { key: "ihsg", name: "IHSG benchmark", rawKey: "ihsg" },
  ];

  document.getElementById("bt-metrics-body").innerHTML = strategies.map((st) => {
    const vals = rows.map((r) => r[st.rawKey]);
    const base = vals[0] || 100;
    const norm = vals.map((v) => (v / base) * 100);
    const totalRet = norm[norm.length - 1] - 100;
    let peak = -Infinity;
    let mdd = 0;
    const rets = [];
    for (let i = 0; i < norm.length; i++) {
      if (norm[i] > peak) peak = norm[i];
      const dd = ((norm[i] - peak) / peak) * 100;
      if (dd < mdd) mdd = dd;
      if (i > 0) rets.push((norm[i] - norm[i - 1]) / norm[i - 1]);
    }
    const mean = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
    const std = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1)) || 0.01;
    const sharpe = (mean / std) * Math.sqrt(12);

    return `
      <tr${st.highlight ? ' class="row-highlight"' : ""}>
        <td>${escapeHtml(st.name)}</td>
        <td class="num ${totalRet >= 0 ? "pos" : "neg"}">${formatSigned(totalRet, 1)}%</td>
        <td class="num">${formatNumber(norm[norm.length - 1], 1)}</td>
        <td class="num neg">${formatSigned(mdd, 1)}%</td>
        <td class="num">${formatNumber(sharpe, 2)}</td>
      </tr>
    `;
  }).join("");

  const filteredTrades = state.btTradeFilter === "all"
    ? BACKTEST_DATA.trades
    : BACKTEST_DATA.trades.filter((t) => t.reason === state.btTradeFilter);

  document.getElementById("bt-trades-body").innerHTML = filteredTrades.map((t) => {
    const badgeKey = t.reason === "Target tercapai" ? "beli"
      : t.reason === "Batal anomali" ? "diblokir"
      : t.reason === "Stop loss CP" ? "hindari" : "tahan";
    return `
      <tr>
        <td class="mono">${formatShortDateId(t.entryDate)}</td>
        <td class="mono">${formatShortDateId(t.exitDate)}</td>
        <td class="mono" style="font-weight:700; color:var(--navy);">${t.ticker}</td>
        <td class="num">${t.lots}</td>
        <td class="num">${formatIdr(t.entry)}</td>
        <td class="num">${formatIdr(t.exit)}</td>
        <td class="num ${t.netRet > 0 ? "pos" : t.netRet < 0 ? "neg" : "muted"}">${formatSigned(state.btIncludeFees ? t.netRet : t.grossRet, 2)}%</td>
        <td class="num ${t.netPnl > 0 ? "pos" : t.netPnl < 0 ? "neg" : "muted"}">${t.netPnl === 0 ? "0" : formatIdr(t.netPnl)}</td>
        <td>${renderBadge(badgeKey, t.reason)}</td>
      </tr>
    `;
  }).join("");
}

// --- PIPELINE DRAWER ---
function renderPipelineDrawer() {
  document.getElementById("model-meta-grid").innerHTML = `
    <div><dt>Versi model aktif</dt><dd>${MODEL_REGISTRY.versionTag}</dd></div>
    <div><dt>Algoritma</dt><dd>${escapeHtml(MODEL_REGISTRY.algorithm)}</dd></div>
    <div><dt>Jendela latih</dt><dd>${MODEL_REGISTRY.trainWindow}</dd></div>
    <div><dt>Jendela kalibrasi CP</dt><dd>${MODEL_REGISTRY.calWindow}</dd></div>
    <div><dt>Periode OOS</dt><dd>${MODEL_REGISTRY.oosWindow}</dd></div>
    <div><dt>Tanggal data EOD</dt><dd>${formatDateId(AS_OF_DATE)}</dd></div>
  `;

  document.getElementById("pipeline-steps-list").innerHTML = state.pipelineSteps.map((s) => {
    const cls = s.status === "Selesai" ? "pos" : s.status === "Berjalan" ? "warn-text" : "muted";
    return `<li><span>${escapeHtml(s.name)}</span><span class="mono ${cls}" style="font-size:12px;">${escapeHtml(s.status)}</span></li>`;
  }).join("");

  document.getElementById("hyperparam-body").innerHTML = MODEL_REGISTRY.hyperparams.map(([k, v]) => `
    <tr><td class="mono" style="font-size:12px;">${escapeHtml(k)}</td><td class="num">${escapeHtml(v)}</td></tr>
  `).join("");

  document.getElementById("pipeline-runs-body").innerHTML = state.pipelineRuns.map((r) => `
    <tr>
      <td class="mono" style="font-size:12px;">${escapeHtml(r.id)}</td>
      <td class="mono" style="font-size:12px;">${escapeHtml(r.type)}</td>
      <td style="font-size:12px;">${escapeHtml(r.date)}</td>
      <td>${renderBadge("lolos", r.status)}</td>
    </tr>
  `).join("");
}

function runSimulatedPipeline() {
  if (state.pipelineRunning) return;
  state.pipelineRunning = true;
  const btn = document.getElementById("btn-run-pipeline");
  btn.disabled = true;
  btn.textContent = "Menjalankan...";

  state.pipelineSteps.forEach((s) => { s.status = "Menunggu"; });
  renderPipelineDrawer();

  let i = 0;
  function nextStep() {
    if (i > 0) state.pipelineSteps[i - 1].status = "Selesai";
    if (i >= state.pipelineSteps.length) {
      state.pipelineRunning = false;
      btn.disabled = false;
      btn.textContent = "Jalankan inferensi harian";
      const now = new Date();
      const stamp = `${now.toISOString().slice(0, 10)} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")} WIB`;
      state.pipelineRuns.unshift({
        id: `run-sim-${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`,
        type: "predict_daily",
        date: stamp,
        records: "12 emiten / simulasi",
        status: "Selesai",
      });
      renderPipelineDrawer();
      showToast("Inferensi selesai. Sinyal harian telah diperbarui.");
      return;
    }
    state.pipelineSteps[i].status = "Berjalan";
    renderPipelineDrawer();
    i++;
    setTimeout(nextStep, 260);
  }
  nextStep();
}

// --- EVENT WIRING ---
function init() {
  // Populate Screener sectors
  const sectors = [...new Set(STOCKS.map((s) => s.sector))].sort();
  const selSec = document.getElementById("scr-sector");
  sectors.forEach((sec) => {
    const opt = document.createElement("option");
    opt.value = sec;
    opt.textContent = sec;
    selSec.appendChild(opt);
  });

  // Top nav
  document.getElementById("btn-brand-home").addEventListener("click", () => switchView("desk"));
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  // Global alpha switcher
  document.getElementById("global-alpha").addEventListener("change", (e) => {
    state.alpha = Number(e.target.value);
    state.calcDirtyStop = false;
    renderActiveView();
    showToast(`Tingkat signifikansi diubah ke α = ${formatNumber(state.alpha, 2)} (${Math.round((1 - state.alpha) * 100)}% CP).`);
  });

  // Watchlist search & filters
  document.getElementById("wl-search").addEventListener("input", (e) => {
    state.wlQuery = e.target.value;
    renderWatchlist();
  });
  document.querySelectorAll("[data-wl-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.wlFilter = btn.dataset.wlFilter;
      document.querySelectorAll("[data-wl-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderWatchlist();
    });
  });

  // Horizon selector
  document.querySelectorAll("[data-horizon]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.horizon = Number(btn.dataset.horizon);
      state.calcDirtyStop = false;
      document.querySelectorAll("[data-horizon]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderDesk();
    });
  });

  // Hollow candle toggle
  document.getElementById("btn-candle-mode").addEventListener("click", (e) => {
    state.hollowMode = !state.hollowMode;
    e.currentTarget.setAttribute("aria-pressed", String(state.hollowMode));
    renderDesk();
  });

  // Zoom controls
  document.getElementById("btn-zoom-in").addEventListener("click", () => {
    state.windowBars = Math.max(20, state.windowBars - 12);
    state.hoverIndex = null;
    renderDesk();
  });
  document.getElementById("btn-zoom-out").addEventListener("click", () => {
    state.windowBars = Math.min(90, state.windowBars + 12);
    state.hoverIndex = null;
    renderDesk();
  });
  document.getElementById("btn-zoom-reset").addEventListener("click", () => {
    state.windowBars = 55;
    state.hoverIndex = null;
    renderDesk();
  });

  // Canvas mouse hover & keyboard scrubbing
  const priceCanvas = document.getElementById("main-price-canvas");
  priceCanvas.addEventListener("mousemove", (e) => {
    if (!lastChartMeta) return;
    const rect = priceCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const idx = Math.floor((x - lastChartMeta.padL) / lastChartMeta.slotW);
    if (idx >= 0 && idx < lastChartMeta.totalSlots && idx !== state.hoverIndex) {
      state.hoverIndex = idx;
      drawPriceAndVolumeChart(priceCanvas, {
        stock: getStock(state.selectedTicker),
        signal: evaluateSignal(getStock(state.selectedTicker), { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds }),
        forecastDates: FORECAST_DATES,
        windowBars: state.windowBars,
        hollowMode: state.hollowMode,
        hoverIndex: state.hoverIndex,
        zBlock: state.thresholds.zBlock,
        zWarn: state.thresholds.zWarn,
      });
      updateChartReadout();
    }
  });
  priceCanvas.addEventListener("mouseleave", () => {
    state.hoverIndex = null;
    renderDesk();
  });
  priceCanvas.addEventListener("keydown", (e) => {
    if (!lastChartMeta) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.hoverIndex = state.hoverIndex === null ? lastChartMeta.history.length - 1 : Math.max(0, state.hoverIndex - 1);
      renderDesk();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      state.hoverIndex = state.hoverIndex === null ? lastChartMeta.history.length - 1 : Math.min(lastChartMeta.totalSlots - 1, state.hoverIndex + 1);
      renderDesk();
    } else if (e.key === "+" || e.key === "=") {
      state.windowBars = Math.max(20, state.windowBars - 12);
      renderDesk();
    } else if (e.key === "-") {
      state.windowBars = Math.min(90, state.windowBars + 12);
      renderDesk();
    }
  });

  // Calculator inputs
  document.getElementById("calc-capital").addEventListener("input", (e) => {
    state.calcCapital = Math.max(0, Number(e.target.value) || 0);
    renderCalculator(evaluateSignal(getStock(state.selectedTicker), { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds }));
  });
  document.getElementById("calc-risk").addEventListener("input", (e) => {
    state.calcRiskPct = Math.max(0, Number(e.target.value) || 0);
    renderCalculator(evaluateSignal(getStock(state.selectedTicker), { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds }));
  });
  document.getElementById("calc-entry").addEventListener("input", (e) => {
    state.calcEntry = Number(e.target.value) || 0;
    state.calcDirtyStop = true;
    const t = getTickSize(Math.max(50, state.calcEntry));
    document.getElementById("calc-tick-hint").textContent = `Fraksi tick BEI: Rp ${t}`;
    renderCalculator(evaluateSignal(getStock(state.selectedTicker), { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds }));
  });
  document.getElementById("calc-stop").addEventListener("input", (e) => {
    state.calcStop = Number(e.target.value) || 0;
    state.calcDirtyStop = true;
    renderCalculator(evaluateSignal(getStock(state.selectedTicker), { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds }));
  });
  document.getElementById("btn-use-cp-stop").addEventListener("click", () => {
    const stock = getStock(state.selectedTicker);
    const sig = evaluateSignal(stock, { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds });
    syncCalcDefaults(stock, sig);
    renderCalculator(sig);
    showToast(`Stop loss disetel ke acuan risiko CP (${formatPrice(state.calcStop)}).`);
  });

  // Screener events
  document.getElementById("scr-search").addEventListener("input", (e) => { state.scrSearch = e.target.value; renderScreener(); });
  document.getElementById("scr-sector").addEventListener("change", (e) => { state.scrSector = e.target.value; renderScreener(); });
  document.getElementById("scr-decision").addEventListener("change", (e) => { state.scrDecision = e.target.value; renderScreener(); });
  document.getElementById("scr-max-width").addEventListener("input", (e) => { state.scrMaxWidth = Number(e.target.value) || 40; renderScreener(); });
  document.getElementById("btn-scr-reset").addEventListener("click", () => {
    state.scrSearch = "";
    state.scrSector = "all";
    state.scrDecision = "all";
    state.scrMaxWidth = 20;
    document.getElementById("scr-search").value = "";
    document.getElementById("scr-sector").value = "all";
    document.getElementById("scr-decision").value = "all";
    document.getElementById("scr-max-width").value = 20;
    renderScreener();
  });
  document.querySelectorAll("[data-sort]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.sort;
      if (state.scrSortKey === key) state.scrSortDir = state.scrSortDir === "asc" ? "desc" : "asc";
      else {
        state.scrSortKey = key;
        state.scrSortDir = key === "ticker" ? "asc" : "desc";
      }
      renderScreener();
    });
  });
  document.getElementById("btn-export-csv").addEventListener("click", exportScreenerCsv);

  // Anomaly sliders
  document.getElementById("slider-z-block").addEventListener("input", (e) => {
    state.thresholds.zBlock = Number(e.target.value);
    renderAnomalyView();
  });
  document.getElementById("slider-if-block").addEventListener("input", (e) => {
    state.thresholds.ifBlock = Number(e.target.value);
    renderAnomalyView();
  });
  document.getElementById("btn-anom-reset").addEventListener("click", () => {
    state.thresholds = { ...DEFAULT_THRESHOLDS };
    document.getElementById("slider-z-block").value = DEFAULT_THRESHOLDS.zBlock;
    document.getElementById("slider-if-block").value = DEFAULT_THRESHOLDS.ifBlock;
    renderAnomalyView();
    showToast("Ambang filter anomali dikembalikan ke default.");
  });

  // Backtest events
  document.querySelectorAll("[data-bt-period]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.btPeriod = btn.dataset.btPeriod;
      document.querySelectorAll("[data-bt-period]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderBacktest();
    });
  });
  document.getElementById("btn-bt-fees").addEventListener("click", (e) => {
    state.btIncludeFees = !state.btIncludeFees;
    e.currentTarget.setAttribute("aria-pressed", String(state.btIncludeFees));
    renderBacktest();
  });
  document.querySelectorAll("#bt-series-toggles .legend-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.series;
      state.btSeries[k] = !state.btSeries[k];
      btn.setAttribute("aria-pressed", String(state.btSeries[k]));
      renderBacktest();
    });
  });
  document.querySelectorAll("[data-trade-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.btTradeFilter = btn.dataset.tradeFilter;
      document.querySelectorAll("[data-trade-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderBacktest();
    });
  });

  // Pipeline Drawer
  const drawer = document.getElementById("pipeline-drawer");
  const openDrawer = () => {
    renderPipelineDrawer();
    drawer.hidden = false;
    document.getElementById("btn-close-pipeline").focus();
  };
  const closeDrawer = () => {
    drawer.hidden = true;
    document.getElementById("btn-open-pipeline").focus();
  };
  document.getElementById("btn-open-pipeline").addEventListener("click", openDrawer);
  document.getElementById("btn-close-pipeline").addEventListener("click", closeDrawer);
  drawer.addEventListener("click", (e) => {
    if (e.target === drawer) closeDrawer();
  });
  document.getElementById("btn-run-pipeline").addEventListener("click", runSimulatedPipeline);

  // Global keyboard shortcuts (1-5 views, Esc closes drawer)
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !drawer.hidden) {
      closeDrawer();
      return;
    }
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea") return;
    if (e.key === "1") switchView("desk");
    else if (e.key === "2") switchView("screener");
    else if (e.key === "3") switchView("calibration");
    else if (e.key === "4") switchView("anomaly");
    else if (e.key === "5") switchView("backtest");
  });

  // Redraw active canvases on resize
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderActiveView, 120);
  });

  // Initial render
  document.getElementById("eod-stamp").textContent = `EOD ${formatDateId(AS_OF_DATE)}`;
  const initialStock = getStock(state.selectedTicker);
  syncCalcDefaults(initialStock, evaluateSignal(initialStock, { alpha: state.alpha, horizon: state.horizon, thresholds: state.thresholds }));
  renderDesk();
}

init();
