import React, { useCallback, useEffect, useMemo, useState } from "react";
import { api, fmtFullDate, fmtIdr, fmtNum, fmtPrice, fmtShortDate, fmtSigned } from "./api";
import { Badge } from "./components/Badge";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Portfolio } from "./components/Portfolio";
import { DataStatusBanner } from "./features/data-status/DataStatusBanner";
import { DecisionIntelPanel } from "./features/decision-intel/DecisionIntelPanel";
import {
  AnomalyScatterChart,
  CalibrationCurveChart,
  EquityDrawdownCharts,
  NonconformityHistChart,
  PriceVolumeCpChart,
} from "./components/Charts";
import type {
  AblationResponse,
  AnomaliesResponse,
  CalibrationResponse,
  MetaResponse,
  PositionSizeResult,
  SignalsResponse,
  StockDetailResponse,
} from "./types";

type ViewId = "desk" | "screener" | "calibration" | "anomaly" | "ablation" | "portfolio";

export default function App() {
  const [view, setView] = useState<ViewId>("desk");
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [signalsData, setSignalsData] = useState<SignalsResponse | null>(null);
  const [selectedTicker, setSelectedTicker] = useState("BBCA");
  const [stockDetail, setStockDetail] = useState<StockDetailResponse | null>(null);
  const [calibration, setCalibration] = useState<CalibrationResponse | null>(null);
  const [anomalies, setAnomalies] = useState<AnomaliesResponse | null>(null);
  const [ablation, setAblation] = useState<AblationResponse | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [refreshingQuote, setRefreshingQuote] = useState(false);

  // Filters
  const [wlSearch, setWlSearch] = useState("");
  const [wlGroup, setWlGroup] = useState<"all" | "bank" | "lq45" | "nonbank">("all");
  const [wlGate, setWlGate] = useState<"all" | "lolos" | "waspada" | "diblokir">("all");

  // Chart controls
  const [windowBars, setWindowBars] = useState(75);
  const [hollowMode, setHollowMode] = useState(false);

  // Live anomaly threshold & risk mode (default konservatif)
  const [riskMode, setRiskMode] = useState<"konservatif" | "moderat" | "agresif">("konservatif");
  const [zBlock, setZBlock] = useState(2.0);
  const [ifBlock, setIfBlock] = useState(0.65);

  // Screener filters
  const [scrSearch, setScrSearch] = useState("");
  const [scrGroup, setScrGroup] = useState<"all" | "bank" | "lq45" | "nonbank">("all");
  const [scrSector, setScrSector] = useState("all");
  const [scrSort, setScrSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "pred_return_pct", dir: "desc" });

  // Calculator
  const [calcCapital, setCalcCapital] = useState(100_000_000);
  const [calcRiskPct, setCalcRiskPct] = useState(1.5);
  const [calcEntry, setCalcEntry] = useState(0);
  const [calcStop, setCalcStop] = useState(0);
  const [calcResult, setCalcResult] = useState<PositionSizeResult | null>(null);

  // Backtest curve toggles
  const [btActive, setBtActive] = useState<Record<string, boolean>>({
    full_sys: true,
    xgb_cp_vol: true,
    xgb_cp: true,
    xgb_vol: true,
    xgb_only: true,
    ihsg_idx: true,
  });

  // Pipeline form
  const [syncScope, setSyncScope] = useState<"all" | "banks" | "lq45">("all");
  const [syncYears, setSyncYears] = useState(5);
  const [tryPublicIdx, setTryPublicIdx] = useState(false);
  const [trainHorizon, setTrainHorizon] = useState(5);
  const [trainAlpha, setTrainAlpha] = useState(0.10);
  const [trainCpMethod, setTrainCpMethod] = useState<"sliding_cp" | "split_cp">("sliding_cp");

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  const refreshCore = useCallback(async () => {
    try {
      setLoadError(null);
      const [m, sigs] = await Promise.all([
        api.getMeta(),
        api.getSignals({ z_block: zBlock, if_block: ifBlock, risk_mode: riskMode }),
      ]);
      setMeta(m);
      setSignalsData(sigs);
      if (sigs.signals.length > 0 && !sigs.signals.some((s) => s.ticker === selectedTicker)) {
        setSelectedTicker(sigs.signals[0].ticker);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Gagal menghubungi backend Python FastAPI.");
    }
  }, [zBlock, ifBlock, riskMode, selectedTicker]);

  useEffect(() => {
    void refreshCore();
  }, [refreshCore]);

  // Poll pipeline status when a background job is running
  useEffect(() => {
    if (!meta?.task.running) return;
    const id = window.setInterval(async () => {
      try {
        const st = await api.getPipelineStatus();
        setMeta((prev) => (prev ? { ...prev, task: st } : prev));
        if (!st.running) {
          showToast(st.last_error ? `Pipeline gagal: ${st.last_error}` : st.message);
          void refreshCore();
          if (view === "calibration") void api.getCalibration().then(setCalibration);
          if (view === "anomaly") void api.getAnomalies(zBlock, ifBlock).then(setAnomalies);
          if (view === "ablation") void api.getAblation().then(setAblation);
          if (selectedTicker) void api.getStock(selectedTicker, 160).then(setStockDetail);
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, [meta?.task.running, refreshCore, showToast, view, zBlock, ifBlock, selectedTicker]);

  // Load active stock detail (incl. 3-layer decision, market context & stress test)
  useEffect(() => {
    if (!selectedTicker) return;
    void api.getStock(selectedTicker, 160, riskMode, calcCapital).then((d) => {
      setStockDetail(d);
      if (d.signal) {
        setCalcEntry(Math.round(d.signal.spot_price));
        const anchor = d.decision_detail?.action_levels.stop_loss_idr
          ?? (d.signal.cp_lower_pct <= -1.25
            ? d.signal.cp_lower_price
            : Math.max(50, Math.floor((d.signal.spot_price * (1 - Math.max(1.8, d.signal.q_hat_pct) / 100)) / d.signal.tick_size) * d.signal.tick_size));
        setCalcStop(Math.min(Math.round(d.signal.spot_price - d.signal.tick_size), Math.round(anchor)));
      }
    }).catch(() => {});
  }, [selectedTicker, meta?.latest_run?.run_id, riskMode, calcCapital]);

  // Load secondary views lazily
  useEffect(() => {
    if (view === "calibration") void api.getCalibration().then(setCalibration);
    if (view === "anomaly") void api.getAnomalies(zBlock, ifBlock).then(setAnomalies);
    if (view === "ablation") void api.getAblation().then(setAblation);
  }, [view, meta?.latest_run?.run_id, zBlock, ifBlock]);

  // Live BEI position sizing via Python backend
  useEffect(() => {
    if (!stockDetail?.signal || calcEntry <= 0 || calcStop <= 0) return;
    const t = window.setTimeout(() => {
      void api.calcSize({
        capital_idr: calcCapital,
        max_risk_pct: calcRiskPct,
        entry_price: calcEntry,
        stop_loss_price: calcStop,
        size_multiplier: stockDetail.signal!.size_multiplier,
      }).then(setCalcResult).catch(() => {});
    }, 150);
    return () => window.clearTimeout(t);
  }, [calcCapital, calcRiskPct, calcEntry, calcStop, stockDetail?.signal]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drawerOpen) setDrawerOpen(false);
      const tag = (document.activeElement?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") return;
      if (e.key === "1") setView("desk");
      else if (e.key === "2") setView("screener");
      else if (e.key === "3") setView("calibration");
      else if (e.key === "4") setView("anomaly");
      else if (e.key === "5") setView("ablation");
      else if (e.key === "6") setView("portfolio");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const filteredWatchlist = useMemo(() => {
    const list = signalsData?.signals ?? [];
    const q = wlSearch.trim().toLowerCase();
    return list.filter((s) => {
      if (wlGroup === "bank" && !s.is_bank) return false;
      if (wlGroup === "lq45" && !s.is_lq45) return false;
      if (wlGroup === "nonbank" && s.is_bank) return false;
      if (wlGate !== "all" && s.gate_status !== wlGate) return false;
      if (q && !`${s.ticker} ${s.company_name} ${s.sector}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [signalsData, wlSearch, wlGroup, wlGate]);

  const screenerRows = useMemo(() => {
    const list = signalsData?.signals ?? [];
    const q = scrSearch.trim().toLowerCase();
    const out = list.filter((s) => {
      if (scrGroup === "bank" && !s.is_bank) return false;
      if (scrGroup === "lq45" && !s.is_lq45) return false;
      if (scrGroup === "nonbank" && s.is_bank) return false;
      if (scrSector !== "all" && s.sector !== scrSector) return false;
      if (q && !`${s.ticker} ${s.company_name} ${s.sector}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = scrSort.dir === "asc" ? 1 : -1;
    return [...out].sort((a, b) => {
      const k = scrSort.key as keyof typeof a;
      if (k === "ticker") return a.ticker.localeCompare(b.ticker) * dir;
      return ((Number(a[k]) || 0) - (Number(b[k]) || 0)) * dir;
    });
  }, [signalsData, scrSearch, scrGroup, scrSector, scrSort]);

  const handleRefreshQuote = async () => {
    if (!selectedTicker) return;
    setRefreshingQuote(true);
    try {
      const [qRes] = await Promise.allSettled([
        api.refreshQuote(selectedTicker),
        api.refreshQuote("^JKSE"),
      ]);
      const q = qRes.status === "fulfilled" ? qRes.value : null;
      if (q && q.ok) {
        showToast(`${selectedTicker} & IHSG diperbarui: ${fmtPrice(q.price || 0)} (${fmtSigned(q.change_pct || 0, 2, "%")}, ${q.date ?? ""})`);
        await Promise.all([
          api.getStock(selectedTicker, 160, riskMode, calcCapital).then(setStockDetail),
          api.getSignals({ z_block: zBlock, if_block: ifBlock, risk_mode: riskMode }).then(setSignalsData),
          api.getMeta().then(setMeta),
        ]);
      } else {
        showToast(`Gagal memperbarui quote: ${q?.error ?? "Koneksi gagal"}`);
      }
    } finally {
      setRefreshingQuote(false);
    }
  };

  const handleSync = async () => {
    try {
      await api.triggerSync(syncScope, syncYears, tryPublicIdx);
      const st = await api.getPipelineStatus();
      setMeta((prev) => (prev ? { ...prev, task: st } : prev));
      showToast("Sinkronisasi data real BEI dimulai.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal memulai sinkronisasi.");
    }
  };

  const handleTrain = async () => {
    try {
      await api.triggerTrain({
        horizon: trainHorizon,
        alpha: trainAlpha,
        cp_method: trainCpMethod,
        z_block: zBlock,
        if_block: ifBlock,
        train_window: 500,
        cp_window: 250,
      });
      const st = await api.getPipelineStatus();
      setMeta((prev) => (prev ? { ...prev, task: st } : prev));
      showToast("Pelatihan walk-forward XGBoost dimulai.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal memulai training.");
    }
  };

  const exportCsv = () => {
    const hdr = ["ticker", "perusahaan", "bank", "sektor", "harga", "pred_return_pct", "cp_bawah_pct", "cp_atas_pct", "lebar_cp_pct", "z_score", "iforest", "keputusan"];
    const lines = [hdr.join(",")];
    screenerRows.forEach((s) => {
      lines.push([
        s.ticker, `"${s.company_name}"`, s.is_bank, `"${s.sector}"`, s.spot_price,
        s.pred_return_pct, s.cp_lower_pct, s.cp_upper_pct, s.cp_width_pct,
        s.vol_zscore_20, s.iforest_score, `"${s.decision_label}"`,
      ].join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `sinyalbei-real-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    showToast(`CSV diunduh (${screenerRows.length} emiten).`);
  };

  const activeSig = stockDetail?.signal ?? null;
  const maxShap = Math.max(...(activeSig?.shap?.map((x) => Math.abs(x.shap)) ?? [0.5]), 0.25);

  const ablationMddReduction = useMemo(() => {
    const rows = ablation?.metrics ?? [];
    const xgbOnly = rows.find((r) => r.variant === "xgb_only");
    const full = rows.find((r) => r.variant === "full_sys") ?? rows.find((r) => r.variant === "xgb_cp_vol");
    if (!xgbOnly || !full) return null;
    return Number((full.max_drawdown_pct - xgbOnly.max_drawdown_pct).toFixed(2));
  }, [ablation]);

  return (
    <div>
      <header className="topbar">
        <div className="topbar-left">
          <button type="button" className="brand" onClick={() => setView("desk")}>
            <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="2" y="2" width="20" height="20" rx="3" fill="#1B365D" />
              <path d="M5 16 L10 12 L19 7 L19 13 L10 15.5 Z" fill="#FFFFFF" fillOpacity="0.24" />
              <polyline points="5,16 10,13.5 14,11 19,9.5" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeDasharray="2.5 2" />
              <circle cx="19" cy="9.5" r="1.8" fill="#FFFFFF" />
            </svg>
            <span>
              <span className="brand-name">SinyalBEI</span>
              <span className="brand-sub">XGBoost, Conformal Prediction, Filter Anomali BEI</span>
            </span>
          </button>

          <nav className="primary-nav" aria-label="Navigasi utama">
            <button type="button" className="nav-btn" aria-current={view === "desk" ? "page" : undefined} onClick={() => setView("desk")}>Meja Keputusan</button>
            <button type="button" className="nav-btn" aria-current={view === "screener" ? "page" : undefined} onClick={() => setView("screener")}>Screener Bank &amp; BEI</button>
            <button type="button" className="nav-btn" aria-current={view === "calibration" ? "page" : undefined} onClick={() => setView("calibration")}>Kalibrasi CP &amp; ADWIN</button>
            <button type="button" className="nav-btn" aria-current={view === "anomaly" ? "page" : undefined} onClick={() => setView("anomaly")}>Filter Anomali</button>
            <button type="button" className="nav-btn" aria-current={view === "ablation" ? "page" : undefined} onClick={() => setView("ablation")}>Ablation &amp; Backtest</button>
            <button type="button" className="nav-btn" aria-current={view === "portfolio" ? "page" : undefined} onClick={() => setView("portfolio")}>Portofolio</button>
          </nav>
        </div>

        <div className="topbar-right">
          {meta?.ihsg && (
            <div className="ihsg-pill mono">
              <strong style={{ color: "var(--navy)" }}>IHSG</strong>
              <span>{fmtNum(meta.ihsg.close, 0)}</span>
              <span className={meta.ihsg.change_pct >= 0 ? "pos" : "neg"}>{fmtSigned(meta.ihsg.change_pct, 2, "%")}</span>
            </div>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setDrawerOpen(true)}>Data &amp; Training</button>
        </div>
      </header>

      <main className="app-main">
        <DataStatusBanner meta={meta} />
        {loadError && (
          <div className="progress-strip" style={{ background: "var(--bear-bg)", borderColor: "rgba(166,38,38,0.3)", color: "var(--bear)" }}>
            <strong>Koneksi API backend terputus:</strong> {loadError}
          </div>
        )}

        {meta?.task.running && (
          <div className="progress-strip" role="status" aria-live="polite">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <strong>{meta.task.kind === "sync" ? "Sinkronisasi data pasar BEI" : "Pelatihan model walk-forward XGBoost"}</strong>
              <span className="mono">{meta.task.total > 0 ? `${meta.task.progress}/${meta.task.total}` : "..."}</span>
            </div>
            <div className="progress-bar-track">
              <div
                className="progress-bar-fill"
                style={{ width: `${meta.task.total > 0 ? Math.min(100, (meta.task.progress / meta.task.total) * 100) : 12}%` }}
              />
            </div>
            <span className="muted">{meta.task.message}</span>
          </div>
        )}

        {!meta?.latest_run && !meta?.task.running && !loadError && (
          <section className="panel" style={{ marginBottom: 16 }}>
            <div className="panel-body" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div>
                <h2 className="panel-title">Belum ada model walk-forward terlatih</h2>
                <p className="panel-sub">
                  Katalog SQLite memuat {meta?.universe.total_issuers ?? 0} emiten ({meta?.universe.total_banks ?? 0} bank BEI). Klik tombol untuk mengunduh histori 5 tahun dari Yahoo Finance lalu jalankan XGBoost + Conformal Prediction.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setDrawerOpen(true)}>Buka Data &amp; Training</button>
            </div>
          </section>
        )}

        {/* VIEW 1: MEJA KEPUTUSAN */}
        {view === "desk" && (
          <ErrorBoundary title="Meja Keputusan gagal dimuat">
          <div className="desk-layout">
            <aside className="watchlist-panel" aria-label="Daftar pantau saham dan bank BEI">
              <div className="rail-head">
                <div className="rail-title-row">
                  <h2 className="rail-title">Daftar pantau BEI</h2>
                  <span className="mono muted" style={{ fontSize: 12 }}>{filteredWatchlist.length} emiten</span>
                </div>
                <input
                  type="search"
                  className="search-input"
                  placeholder="Cari ticker, bank, sektor"
                  value={wlSearch}
                  onChange={(e) => setWlSearch(e.target.value)}
                />
                <div className="chip-row" role="group" aria-label="Filter kelompok emiten">
                  {([["all", "Semua"], ["bank", "Bank BEI"], ["lq45", "LQ45"], ["nonbank", "Non-bank"]] as const).map(([k, lbl]) => (
                    <button key={k} type="button" className="chip-btn" aria-pressed={wlGroup === k} onClick={() => setWlGroup(k)}>{lbl}</button>
                  ))}
                </div>
                <div className="chip-row" role="group" aria-label="Filter gerbang risiko">
                  {([["all", "Semua"], ["lolos", "Lolos"], ["waspada", "Waspada"], ["diblokir", "Diblokir"]] as const).map(([k, lbl]) => (
                    <button key={k} type="button" className="chip-btn" aria-pressed={wlGate === k} onClick={() => setWlGate(k)}>{lbl}</button>
                  ))}
                </div>
              </div>
              <div className="watchlist-items" role="listbox">
                {filteredWatchlist.length === 0 ? (
                  <div className="empty-state">Tidak ada emiten yang sesuai filter.</div>
                ) : (
                  filteredWatchlist.map((s) => (
                    <button
                      key={s.ticker}
                      type="button"
                      role="option"
                      className="wl-row"
                      aria-selected={s.ticker === selectedTicker}
                      onClick={() => setSelectedTicker(s.ticker)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="wl-ticker">
                          {s.ticker}
                          {s.is_bank === 1 && <span className="bank-tag">Bank</span>}
                        </div>
                        <div className="wl-name">{s.company_name}</div>
                      </div>
                      <div>
                        <div className="wl-price">{fmtIdr(s.spot_price)}</div>
                        <div className={`wl-chg ${s.change_pct > 0 ? "pos" : s.change_pct < 0 ? "neg" : "muted"}`}>{fmtSigned(s.change_pct, 2, "%")}</div>
                      </div>
                      <div className="wl-meta-row">
                        <Badge kind={s.gate_status} label={s.gate_status === "lolos" ? "Lolos" : s.gate_status === "waspada" ? "Waspada" : "Diblokir"} />
                        <span className={`mono ${s.pred_return_pct >= 0 ? "pos" : "neg"}`} style={{ fontSize: 12 }}>
                          {s.horizon_days}H {fmtSigned(s.pred_return_pct, 1, "%")}
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </aside>

            <div className="stack-gap">
              <section className="panel">
                <div className="ticker-header">
                  <div className="ticker-identity">
                    <h1>
                      <span className="ticker-code">{stockDetail?.issuer.ticker ?? selectedTicker}</span>
                      <span>{stockDetail?.issuer.company_name ?? "Memuat emiten..."}</span>
                    </h1>
                    <div className="ticker-attrs">
                      <span>Sektor: {stockDetail?.issuer.sector ?? "—"}</span>
                      <span>Papan: {stockDetail?.issuer.board ?? "—"}{stockDetail?.issuer.is_lq45 ? " (LQ45)" : ""}</span>
                      <span>Data: {stockDetail?.issuer.row_count ?? 0} hari bursa</span>
                      {activeSig && <span>Tick BEI: Rp {activeSig.tick_size}</span>}
                      {activeSig?.model_as_of_date && activeSig.model_as_of_date !== activeSig.as_of_date && (
                        <span className="warn-text">Harga: {activeSig.as_of_date} | Model sinyal: {activeSig.model_as_of_date}</span>
                      )}
                    </div>
                  </div>
                  <div className="price-verdict">
                    {activeSig && (
                      <>
                        <div className="spot-block">
                          <div className="spot-price">{fmtPrice(activeSig.spot_price)}</div>
                          <div className={`spot-delta ${activeSig.change_pct > 0 ? "pos" : activeSig.change_pct < 0 ? "neg" : "muted"}`}>
                            {fmtSigned(activeSig.change_pct, 2, "%")} ({activeSig.as_of_date})
                          </div>
                        </div>
                        <div className="verdict-box">
                          <Badge kind={activeSig.decision === "buy" ? "buy" : activeSig.decision === "sell" ? "sell" : activeSig.decision === "no_trade" ? "no_trade" : "hold"} label={activeSig.decision_label} />
                          {activeSig.drift_recent === 1 && <Badge kind="waspada" label="Drift ADWIN 20H" />}
                          <button type="button" className="btn btn-sm" disabled={refreshingQuote} onClick={handleRefreshQuote}>
                            {refreshingQuote ? "Memuat..." : "Segarkan harga"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {activeSig && (
                  <>
                    <div className="rationale-strip">
                      <strong>Alasan sinyal XGBoost + CP + Filter Risiko:</strong> {activeSig.rationale}
                    </div>
                    <div className="metric-strip">
                      <div className="metric-cell">
                        <div className="metric-label">Prediksi XGBoost ({activeSig.horizon_days}H)</div>
                        <div className={`metric-value ${activeSig.pred_return_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(activeSig.pred_return_pct, 2, "%")}</div>
                        <div className="metric-detail">Target median {fmtPrice(activeSig.pred_price)}</div>
                      </div>
                      <div className="metric-cell">
                        <div className="metric-label">Interval Conformal ({Math.round((1 - (meta?.latest_run?.alpha ?? 0.1)) * 100)}%)</div>
                        <div className="metric-value">{fmtSigned(activeSig.cp_lower_pct, 1)}% s.d. {fmtSigned(activeSig.cp_upper_pct, 1)}%</div>
                        <div className="metric-detail">{fmtIdr(activeSig.cp_lower_price)} – {fmtIdr(activeSig.cp_upper_price)} (lebar {fmtNum(activeSig.cp_width_pct, 1)}%)</div>
                      </div>
                      <div className="metric-cell">
                        <div className="metric-label">Anomali volume (MA20 lagged)</div>
                        <div className={`metric-value ${activeSig.gate_status === "diblokir" ? "neg" : activeSig.gate_status === "waspada" ? "warn-text" : "pos"}`}>
                          {fmtSigned(activeSig.vol_zscore_20, 2)}σ ({fmtNum(activeSig.vol_ratio_ma20, 2)}×)
                        </div>
                        <div className="metric-detail">Isolation Forest {fmtNum(activeSig.iforest_score, 2)} ({activeSig.anomaly_type})</div>
                      </div>
                      <div className="metric-cell">
                        <div className="metric-label">Validasi OOS (emiten ini)</div>
                        <div className="metric-value">{fmtNum(activeSig.oos_coverage_pct ?? 0, 1)}% cakupan</div>
                        <div className="metric-detail">MAE {fmtNum(activeSig.oos_mae_pct ?? 0, 2)}% | ADWIN {activeSig.adwin_drifts} drift</div>
                      </div>
                    </div>
                  </>
                )}
              </section>

              {stockDetail?.decision_detail && (
                <ErrorBoundary title="Panel evaluasi keputusan gagal dimuat">
                  <DecisionIntelPanel
                    decision={stockDetail.decision_detail}
                    marketContext={stockDetail.market_context}
                    stressTest={stockDetail.stress_test}
                    detail={stockDetail}
                    riskMode={riskMode}
                    onRiskModeChange={(m) => {
                      setRiskMode(m);
                      showToast(`Profil risiko diubah ke ${m}.`);
                    }}
                  />
                </ErrorBoundary>
              )}

              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h2 className="panel-title">Grafik OHLCV aktual BEI, proyeksi XGBoost, dan pita Conformal Prediction</h2>
                    <p className="panel-sub">Data historis riil dari SQLite / Yahoo Finance (.JK) dengan deteksi lonjakan volume lagged MA20.</p>
                  </div>
                  <div className="toolbar-inline">
                    <button type="button" className="btn btn-sm" aria-pressed={hollowMode} onClick={() => setHollowMode((v) => !v)}>Candle berongga</button>
                    <div className="seg-group">
                      <button type="button" className="seg-btn" onClick={() => setWindowBars((w) => Math.max(30, w - 20))}>Zoom +</button>
                      <button type="button" className="seg-btn" onClick={() => setWindowBars((w) => Math.min(160, w + 20))}>Zoom −</button>
                      <button type="button" className="seg-btn" onClick={() => setWindowBars(75)}>Reset</button>
                    </div>
                  </div>
                </div>
                {stockDetail && stockDetail.ohlcv.length > 0 ? (
                  <PriceVolumeCpChart
                    ohlcv={stockDetail.ohlcv}
                    signal={activeSig}
                    windowBars={windowBars}
                    hollowMode={hollowMode}
                    zBlock={zBlock}
                    zWarn={Math.max(1.2, zBlock - 0.5)}
                  />
                ) : (
                  <div className="empty-state">Belum ada histori OHLCV untuk emiten ini.</div>
                )}
                <div className="chart-legend">
                  <span className="legend-item"><span className="legend-swatch" style={{ background: "var(--bull)" }} />Candle naik</span>
                  <span className="legend-item"><span className="legend-swatch" style={{ background: "var(--bear)" }} />Candle turun / blokir anomali</span>
                  <span className="legend-item"><span className="legend-swatch" style={{ background: "var(--warn)" }} />Volume waspada</span>
                  <span className="legend-item"><span className="legend-swatch swatch-line-navy" />Prediksi median XGBoost</span>
                  <span className="legend-item"><span className="legend-swatch swatch-band" />Pita Conformal Prediction</span>
                </div>
              </section>

              <div className="split-grid">
                <section className="panel">
                  <div className="panel-head">
                    <div>
                      <h2 className="panel-title">Atribusi fitur asli (TreeSHAP XGBoost)</h2>
                      <p className="panel-sub">Dihitung langsung dari model XGBoost via <span className="mono">pred_contribs=True</span>.</p>
                    </div>
                  </div>
                  <div className="panel-body">
                    {activeSig?.shap && activeSig.shap.length > 0 ? (
                      <div className="shap-list">
                        {activeSig.shap.map((d) => {
                          const pct = Math.min(50, (Math.abs(d.shap) / maxShap) * 48);
                          const isPos = d.shap >= 0;
                          return (
                            <div className="shap-row" key={d.code}>
                              <div className="shap-label">
                                {d.feature}
                                <span className="shap-val">{fmtNum(d.value, 2)}</span>
                              </div>
                              <div className="shap-track" aria-hidden="true">
                                <div className="shap-zero" />
                                <div className={`shap-bar ${isPos ? "pos" : "neg"}`} style={{ width: `${pct.toFixed(1)}%` }} />
                              </div>
                              <div className={`num ${isPos ? "pos" : "neg"}`} style={{ fontSize: 12, fontWeight: 600 }}>{fmtSigned(d.shap, 2)}%</div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="empty-state">Jalankan training untuk menampilkan kontribusi SHAP.</div>
                    )}
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-head">
                    <div>
                      <h2 className="panel-title">Kalkulator ukuran posisi BEI (API Python)</h2>
                      <p className="panel-sub">1 lot = 100 lembar, fraksi tick otomatis, fee beli 0,15% dan jual 0,25%.</p>
                    </div>
                  </div>
                  <div className="panel-body">
                    <div className="calc-form">
                      <div className="field">
                        <label htmlFor="c-cap">Modal portofolio (Rp)</label>
                        <input id="c-cap" type="number" value={calcCapital} step={1000000} onChange={(e) => setCalcCapital(Number(e.target.value) || 0)} />
                      </div>
                      <div className="field">
                        <label htmlFor="c-risk">Batas risiko (%)</label>
                        <input id="c-risk" type="number" value={calcRiskPct} step={0.1} onChange={(e) => setCalcRiskPct(Number(e.target.value) || 0)} />
                      </div>
                      <div className="field">
                        <label htmlFor="c-entry">Harga masuk (Rp)</label>
                        <input id="c-entry" type="number" value={calcEntry} step={activeSig?.tick_size ?? 25} onChange={(e) => setCalcEntry(Number(e.target.value) || 0)} />
                      </div>
                      <div className="field">
                        <label htmlFor="c-stop">Stop loss (Rp)</label>
                        <input id="c-stop" type="number" value={calcStop} step={activeSig?.tick_size ?? 25} onChange={(e) => setCalcStop(Number(e.target.value) || 0)} />
                      </div>
                    </div>
                    {calcResult && !calcResult.valid && <div className="calc-error">{calcResult.error}</div>}
                    {calcResult && calcResult.valid && (
                      <div className="calc-output">
                        <div className="calc-kv featured">
                          <span>Rekomendasi ukuran posisi</span>
                          <strong>{fmtIdr(calcResult.lots ?? 0)} lot ({fmtIdr(calcResult.shares ?? 0)} lembar)</strong>
                        </div>
                        <div className="calc-kv"><span>Nilai bruto</span><span className="mono">{fmtPrice(calcResult.gross_order ?? 0)}</span></div>
                        <div className="calc-kv"><span>Biaya beli (0,15%)</span><span className="mono">{fmtPrice(calcResult.buy_fee ?? 0)}</span></div>
                        <div className="calc-kv"><span>Rugi maks. bersih</span><span className="mono neg">{fmtPrice(calcResult.max_loss_net ?? 0)}</span></div>
                        <div className="calc-kv"><span>Biaya jual (0,25%)</span><span className="mono">{fmtPrice(calcResult.sell_fee_est ?? 0)}</span></div>
                        <div className="calc-kv"><span>Masuk / stop valid</span><span className="mono">{fmtIdr(calcResult.entry_price ?? 0)} / {fmtIdr(calcResult.stop_loss_price ?? 0)}</span></div>
                        <div className="calc-kv"><span>Modal terpakai</span><span className="mono">{fmtNum(calcResult.capital_used_pct ?? 0, 1)}%</span></div>
                      </div>
                    )}
                    {calcResult?.note && <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>{calcResult.note}</p>}
                  </div>
                </section>
              </div>

              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h2 className="panel-title">Riwayat prediksi walk-forward OOS (12 observasi terakhir)</h2>
                    <p className="panel-sub">Membandingkan prediksi masa lalu, realisasi aktual, cakupan interval CP, dan flag drift ADWIN.</p>
                  </div>
                </div>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Tanggal</th>
                        <th className="num">Tutup</th>
                        <th className="num">Prediksi</th>
                        <th className="num">Aktual</th>
                        <th className="num">Rentang CP</th>
                        <th className="num">Z-vol</th>
                        <th>Keputusan</th>
                        <th>Cakupan</th>
                        <th>ADWIN</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(stockDetail?.signal_history ?? []).map((r) => (
                        <tr key={r.trade_date}>
                          <td className="mono">{fmtShortDate(r.trade_date)}</td>
                          <td className="num">{fmtIdr(r.close_price)}</td>
                          <td className={`num ${r.pred_return_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(r.pred_return_pct, 2)}%</td>
                          <td className={`num ${(r.actual_ret_pct ?? 0) >= 0 ? "pos" : "neg"}`}>{r.actual_ret_pct !== null ? `${fmtSigned(r.actual_ret_pct, 2)}%` : "—"}</td>
                          <td className="num">{fmtSigned(r.cp_lower_pct, 1)} / {fmtSigned(r.cp_upper_pct, 1)}%</td>
                          <td className="num">{fmtSigned(r.vol_zscore_20, 2)}σ</td>
                          <td><Badge kind={r.decision === "BUY" ? "buy" : r.decision === "SELL" ? "sell" : r.decision === "NO TRADE" ? "no_trade" : "hold"} label={r.decision} /></td>
                          <td>{r.is_covered === 1 ? <span className="pos">Tercakup</span> : <span className="neg">Di luar</span>}</td>
                          <td>{r.adwin_drift === 1 ? <span className="warn-text">Drift</span> : <span className="muted">Stabil</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
          </ErrorBoundary>
        )}

        {/* VIEW 2: SCREENER */}
        {view === "screener" && (
          <div className="stack-gap">
            <div className="page-header">
              <div>
                <h1>Screener bank dan emiten Bursa Efek Indonesia</h1>
                <p>Seluruh hasil inferensi riil XGBoost + Conformal Prediction + Filter Anomali Volume. Klik baris untuk membuka detail di Meja Keputusan.</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={exportCsv}>Ekspor CSV</button>
            </div>
            <section className="panel">
              <div className="filter-bar">
                <div className="field">
                  <label htmlFor="s-q">Cari emiten</label>
                  <input id="s-q" type="search" placeholder="Kode atau nama" value={scrSearch} onChange={(e) => setScrSearch(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="s-grp">Kelompok</label>
                  <select id="s-grp" value={scrGroup} onChange={(e) => setScrGroup(e.target.value as typeof scrGroup)}>
                    <option value="all">Semua emiten</option>
                    <option value="bank">Bank terdaftar BEI</option>
                    <option value="lq45">LQ45</option>
                    <option value="nonbank">Non-bank</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="s-sec">Sektor</label>
                  <select id="s-sec" value={scrSector} onChange={(e) => setScrSector(e.target.value)}>
                    <option value="all">Semua sektor</option>
                    {(signalsData?.sectors ?? []).map((sec) => <option key={sec} value={sec}>{sec}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="s-sort">Urutkan</label>
                  <select id="s-sort" value={scrSort.key} onChange={(e) => setScrSort({ key: e.target.value, dir: e.target.value === "ticker" ? "asc" : "desc" })}>
                    <option value="pred_return_pct">Prediksi return tertinggi</option>
                    <option value="vol_zscore_20">Z-score volume tertinggi</option>
                    <option value="cp_width_pct">Lebar CP terbesar</option>
                    <option value="oos_coverage_pct">Cakupan OOS terbaik</option>
                    <option value="ticker">Kode emiten (A–Z)</option>
                  </select>
                </div>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Emiten</th>
                      <th>Sektor</th>
                      <th className="num">Harga</th>
                      <th className="num">1H</th>
                      <th className="num">Prediksi</th>
                      <th>Rentang CP vs spot</th>
                      <th className="num">Z-vol</th>
                      <th className="num">IF</th>
                      <th className="num">OOS Cov.</th>
                      <th>Keputusan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {screenerRows.map((s) => {
                      const mapP = (v: number) => Math.max(0, Math.min(100, ((v + 15) / 30) * 100));
                      const l = mapP(s.cp_lower_pct);
                      const r = mapP(s.cp_upper_pct);
                      const d = mapP(s.pred_return_pct);
                      return (
                        <tr key={s.ticker} className="clickable" onClick={() => { setSelectedTicker(s.ticker); setView("desk"); }}>
                          <td>
                            <div className="mono" style={{ fontWeight: 700, color: "var(--navy)" }}>{s.ticker} {s.is_bank === 1 && <span className="bank-tag">Bank</span>}</div>
                            <div className="muted" style={{ fontSize: 12 }}>{s.company_name}</div>
                          </td>
                          <td>{s.sector}</td>
                          <td className="num">{fmtIdr(s.spot_price)}</td>
                          <td className={`num ${s.change_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(s.change_pct, 2)}%</td>
                          <td className={`num ${s.pred_return_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(s.pred_return_pct, 2)}%</td>
                          <td>
                            <div className="range-track" aria-hidden="true">
                              <div className="range-zero" style={{ left: "50%" }} />
                              <div className="range-span" style={{ left: `${l}%`, width: `${Math.max(2, r - l)}%` }} />
                              <div className="range-dot" style={{ left: `${d}%` }} />
                            </div>
                            <div className="range-labels">
                              <span>{fmtSigned(s.cp_lower_pct, 1)}%</span>
                              <span>{fmtSigned(s.cp_upper_pct, 1)}%</span>
                            </div>
                          </td>
                          <td className={`num ${s.gate_status === "diblokir" ? "neg" : s.gate_status === "waspada" ? "warn-text" : ""}`}>{fmtSigned(s.vol_zscore_20, 2)}σ</td>
                          <td className="num">{fmtNum(s.iforest_score, 2)}</td>
                          <td className="num">{fmtNum(s.oos_coverage_pct ?? 0, 1)}%</td>
                          <td><Badge kind={s.decision === "buy" ? "buy" : s.decision === "sell" ? "sell" : s.decision === "no_trade" ? "no_trade" : "hold"} label={s.decision_label} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* VIEW 3: KALIBRASI CP & ADWIN */}
        {view === "calibration" && (
          <div className="stack-gap">
            <div className="page-header">
              <div>
                <h1>Kalibrasi Conformal Prediction dan deteksi concept drift ADWIN</h1>
                <p>Membandingkan Inductive Split CP vs Sliding-Window Adaptive CP (menjawab pelanggaran asumsi exchangeability pada data saham) serta log drift ADWIN pada residual prediksi.</p>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {calibration?.monitoring?.rolling_coverage_pct !== null && calibration?.monitoring?.rolling_coverage_pct !== undefined && (
                  <Badge
                    kind={calibration.monitoring.alarm_status === "degradasi" ? "diblokir" : calibration.monitoring.alarm_status === "waspada" ? "waspada" : "lolos"}
                    label={`Monitoring OOS: ${fmtNum(calibration.monitoring.rolling_coverage_pct, 1)}% (${calibration.monitoring.alarm_status})`}
                  />
                )}
                {calibration?.summary?.empirical_coverage_sliding_pct !== undefined && (
                  <Badge kind="lolos" label={`Cakupan sliding CP: ${fmtNum(calibration.summary.empirical_coverage_sliding_pct, 1)}%`} />
                )}
              </div>
            </div>
            {calibration && calibration.points.length > 0 ? (
              <>
                <div className="split-grid">
                  <section className="panel">
                    <div className="panel-head">
                      <div>
                        <h2 className="panel-title">Cakupan empiris vs target (1 − α)</h2>
                        <p className="panel-sub">Sliding-Window CP menyesuaikan kuantil terhadap rezim volatilitas terkini.</p>
                      </div>
                    </div>
                    <div className="canvas-wrap"><CalibrationCurveChart data={calibration} /></div>
                    <div className="chart-legend">
                      <span className="legend-item"><span className="legend-swatch swatch-solid-navy" />Sliding-Window CP</span>
                      <span className="legend-item"><span className="legend-swatch swatch-dash-warn" />Split CP statis</span>
                      <span className="legend-item"><span className="legend-swatch swatch-dot-slate" />Ideal (y = x)</span>
                    </div>
                  </section>
                  <section className="panel">
                    <div className="panel-head">
                      <div>
                        <h2 className="panel-title">Histogram skor nonconformity OOS |y − ŷ|</h2>
                        <p className="panel-sub">Sampel {calibration.residuals.length} residual out-of-sample dari seluruh emiten terlatih.</p>
                      </div>
                    </div>
                    <div className="canvas-wrap"><NonconformityHistChart residuals={calibration.residuals} alpha={calibration.alpha ?? 0.1} /></div>
                  </section>
                </div>

                <section className="panel">
                  <div className="panel-head">
                    <div>
                      <h2 className="panel-title">Log deteksi concept drift ADWIN ({calibration.summary?.adwin_total_drifts ?? 0} kejadian)</h2>
                      <p className="panel-sub">ADWIN memantau perubahan signifikan rerata error prediksi antar-subwindow (batas Hoeffding) sebagai sinyal perlunya kalibrasi ulang.</p>
                    </div>
                  </div>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Tanggal</th>
                          <th>Emiten</th>
                          <th className="num">Rerata lama (MAE %)</th>
                          <th className="num">Rerata baru (MAE %)</th>
                          <th className="num">Panjang window</th>
                        </tr>
                      </thead>
                      <tbody>
                        {calibration.adwin_events.slice(0, 20).map((e, i) => (
                          <tr key={`${e.ticker}-${e.event_date}-${i}`}>
                            <td className="mono">{e.event_date}</td>
                            <td className="mono" style={{ fontWeight: 700, color: "var(--navy)" }}>{e.ticker}</td>
                            <td className="num">{fmtNum(e.old_mean, 2)}%</td>
                            <td className={`num ${e.new_mean > e.old_mean ? "neg" : "pos"}`}>{fmtNum(e.new_mean, 2)}%</td>
                            <td className="num">{e.window_len} hari</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            ) : (
              <div className="panel"><div className="empty-state">Belum ada data kalibrasi. Jalankan pipeline training terlebih dahulu.</div></div>
            )}
          </div>
        )}

        {/* VIEW 4: ANOMALI VOLUME */}
        {view === "anomaly" && (
          <div className="stack-gap">
            <div className="page-header">
              <div>
                <h1>Deteksi anomali volume (Z-Score dan Isolation Forest)</h1>
                <p>Sesuaikan ambang blokir secara interaktif. Hari dengan lonjakan volume ekstrem ditandai sebagai filter risiko agar prediksi saat kondisi abnormal tidak memicu posisi beli.</p>
              </div>
              <button type="button" className="btn" onClick={() => { setZBlock(2.0); setIfBlock(0.65); }}>Kembalikan default (2,0σ / 0,65)</button>
            </div>
            <section className="panel">
              <div className="filter-bar" style={{ justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
                  <div className="slider-control">
                    <label htmlFor="z-s"><span>Ambang blokir Z-score</span><span className="mono">{fmtNum(zBlock, 1)}σ</span></label>
                    <input id="z-s" type="range" min="1.5" max="4.0" step="0.1" value={zBlock} onChange={(e) => setZBlock(Number(e.target.value))} />
                  </div>
                  <div className="slider-control">
                    <label htmlFor="if-s"><span>Ambang Isolation Forest</span><span className="mono">{fmtNum(ifBlock, 2)}</span></label>
                    <input id="if-s" type="range" min="0.40" max="0.90" step="0.05" value={ifBlock} onChange={(e) => setIfBlock(Number(e.target.value))} />
                  </div>
                </div>
                {signalsData && (
                  <div className="mono" style={{ fontSize: 13 }}>
                    <span className="pos">Lolos {signalsData.counts.lolos}</span> |{" "}
                    <span className="warn-text">Waspada {signalsData.counts.waspada}</span> |{" "}
                    <span className="neg">Diblokir {signalsData.counts.diblokir}</span>
                  </div>
                )}
              </div>
              {anomalies && anomalies.events.length > 0 && (
                <div className="canvas-wrap">
                  <AnomalyScatterChart events={anomalies.events} zBlock={zBlock} zWarn={Math.max(1.2, zBlock - 0.5)} ifBlock={ifBlock} />
                </div>
              )}
            </section>
            <section className="panel">
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Emiten</th>
                      <th>Sektor</th>
                      <th className="num">Rasio MA20</th>
                      <th className="num">Z-vol</th>
                      <th className="num">Skor IF</th>
                      <th className="num">1H</th>
                      <th className="num">Prediksi</th>
                      <th>Status</th>
                      <th>Alasan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(anomalies?.events ?? []).slice(0, 40).map((ev) => {
                      const blocked = ev.vol_zscore_20 >= zBlock || (ev.vol_zscore_20 > 0 && ev.iforest_score >= ifBlock);
                      const warn = !blocked && (ev.vol_zscore_20 >= Math.max(1.2, zBlock - 0.5) || (ev.vol_zscore_20 > 0 && ev.iforest_score >= Math.max(0.35, ifBlock - 0.15)));
                      return (
                        <tr key={ev.ticker} className="clickable" onClick={() => { setSelectedTicker(ev.ticker); setView("desk"); }}>
                          <td className="mono" style={{ fontWeight: 700, color: "var(--navy)" }}>{ev.ticker}</td>
                          <td>{ev.sector}</td>
                          <td className="num">{fmtNum(ev.vol_ratio_ma20, 2)}×</td>
                          <td className={`num ${blocked ? "neg" : warn ? "warn-text" : ""}`}>{fmtSigned(ev.vol_zscore_20, 2)}σ</td>
                          <td className="num">{fmtNum(ev.iforest_score, 2)}</td>
                          <td className={`num ${ev.change_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(ev.change_pct, 2)}%</td>
                          <td className={`num ${ev.pred_return_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(ev.pred_return_pct, 2)}%</td>
                          <td><Badge kind={blocked ? "diblokir" : warn ? "waspada" : "lolos"} label={blocked ? "Diblokir" : warn ? "Waspada" : "Lolos"} /></td>
                          <td style={{ fontSize: 12, maxWidth: 280 }}>{ev.rationale}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* VIEW 5: ABLATION & BACKTEST */}
        {view === "ablation" && (
          <div className="stack-gap">
            <div className="page-header">
              <div>
                <h1>Ablation study dan walk-forward backtest</h1>
                <p>Evaluasi ketat tanpa kebocoran masa depan pada data real BEI: membandingkan Naïve, XGBoost Only, XGBoost + CP, XGBoost + Volume Filter, dan Sistem Lengkap (termasuk biaya transaksi BEI 0,40% round-trip).</p>
              </div>
              {ablationMddReduction !== null && (
                <Badge kind={ablationMddReduction >= 0 ? "lolos" : "waspada"} label={`Selisih MDD lengkap vs XGB: ${fmtSigned(ablationMddReduction, 2)}%`} />
              )}
            </div>

            {ablation && ablation.series.length > 0 ? (
              <>
                <section className="panel">
                  <div className="panel-head">
                    <div>
                      <h2 className="panel-title">Kurva ekuitas kumulatif walk-forward (indeks awal = 100)</h2>
                      <p className="panel-sub">Periode uji out-of-sample: {ablation.summary?.date_range?.[0]} s.d. {ablation.summary?.date_range?.[1]}.</p>
                    </div>
                    <div className="toolbar-inline">
                      {[
                        ...(ablation.series.some((p) => p.full_sys !== null && p.full_sys !== undefined)
                          ? [["full_sys", "V5 Sistem Lengkap", "swatch-solid-navy"]]
                          : []),
                        ["xgb_cp_vol", "V4 XGB + CP + Vol", "swatch-dash-teal"],
                        ["xgb_cp", "V2 XGB + CP", "swatch-solid-bull"],
                        ["xgb_vol", "V3 XGB + Volume", "swatch-dash-teal"],
                        ["xgb_only", "V1 XGB Only", "swatch-dash-warn"],
                        ["ihsg_idx", "IHSG", "swatch-dot-slate"],
                      ].map(([k, lbl, sw]) => (
                        <button
                          key={k}
                          type="button"
                          className="legend-toggle"
                          aria-pressed={btActive[k]}
                          onClick={() => setBtActive((p) => ({ ...p, [k]: !p[k] }))}
                        >
                          <span className={`legend-swatch ${sw}`} />
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  <EquityDrawdownCharts series={ablation.series} active={btActive} />
                </section>

                <section className="panel">
                  <div className="panel-head">
                    <h2 className="panel-title">Tabel ablation study (prediksi, kalibrasi CP, dan strategi trading)</h2>
                  </div>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Varian Model</th>
                          <th className="num">MAE</th>
                          <th className="num">RMSE</th>
                          <th className="num">Akurasi arah</th>
                          <th className="num">F1</th>
                          <th className="num">PICP</th>
                          <th className="num">MPIW</th>
                          <th className="num">Total Ret.</th>
                          <th className="num">CAGR</th>
                          <th className="num">Sharpe</th>
                          <th className="num">Max DD</th>
                          <th className="num">Win rate</th>
                          <th className="num">PF</th>
                          <th className="num">Diblokir</th>
                          <th className="num">Kapasitas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ablation.metrics.map((m) => (
                          <tr key={m.variant} className={m.variant === "full_sys" || (m.variant === "xgb_cp_vol" && !ablation.metrics.some((x) => x.variant === "full_sys")) ? "row-highlight" : undefined}>
                            <td>{m.label}</td>
                            <td className="num">{m.mae_pct !== null ? `${fmtNum(m.mae_pct, 2)}%` : "—"}</td>
                            <td className="num">{m.rmse_pct !== null ? `${fmtNum(m.rmse_pct, 2)}%` : "—"}</td>
                            <td className="num">{m.dir_acc_pct !== null ? `${fmtNum(m.dir_acc_pct, 1)}%` : "—"}</td>
                            <td className="num">{m.f1_pct !== null ? `${fmtNum(m.f1_pct, 1)}%` : "—"}</td>
                            <td className="num">{m.picp_pct !== null ? `${fmtNum(m.picp_pct, 1)}%` : "—"}</td>
                            <td className="num">{m.mpiw_pct !== null ? `${fmtNum(m.mpiw_pct, 1)}%` : "—"}</td>
                            <td className={`num ${m.total_return_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(m.total_return_pct, 1)}%</td>
                            <td className={`num ${m.cagr_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(m.cagr_pct, 1)}%</td>
                            <td className="num">{m.sharpe_ratio !== null && m.sharpe_ratio !== undefined ? fmtNum(m.sharpe_ratio, 2) : "—"}</td>
                            <td className="num neg">{fmtSigned(m.max_drawdown_pct, 1)}%</td>
                            <td className="num">{m.win_rate_pct !== null && m.win_rate_pct !== undefined ? `${fmtNum(m.win_rate_pct, 1)}%` : "—"}</td>
                            <td className="num">{m.profit_factor !== null && m.profit_factor !== undefined ? fmtNum(m.profit_factor, 2) : "—"}</td>
                            <td className="num">{fmtIdr(m.blocked_trades)}</td>
                            <td className="num">{fmtIdr(m.capacity_rejected ?? 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {ablation.bootstrap && ablation.bootstrap.length > 0 && (
                  <section className="panel">
                    <div className="panel-head">
                      <div>
                        <h2 className="panel-title">Uji signifikansi Moving Block Bootstrap (block=20H, 2.000 replikasi, Holm–Bonferroni)</h2>
                        <p className="panel-sub">Menguji selisih return harian antar varian ablation pada tingkat kepercayaan 95%.</p>
                      </div>
                    </div>
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Perbandingan</th>
                            <th className="num">Mean diff / hari</th>
                            <th className="num">CI 95% bawah</th>
                            <th className="num">CI 95% atas</th>
                            <th className="num">p-value</th>
                            <th className="num">p-value Holm</th>
                            <th>Signifikan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ablation.bootstrap.map((b) => (
                            <tr key={b.comparison} className={b.is_primary === 1 ? "row-highlight" : undefined}>
                              <td>{b.comparison}</td>
                              <td className={`num ${b.mean_diff_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(b.mean_diff_pct, 4)}%</td>
                              <td className="num">{fmtSigned(b.ci_low_pct, 4)}%</td>
                              <td className="num">{fmtSigned(b.ci_high_pct, 4)}%</td>
                              <td className="num">{fmtNum(b.p_value, 4)}</td>
                              <td className="num">{fmtNum(b.p_value_holm, 4)}</td>
                              <td><Badge kind={b.significant_95 === 1 ? "lolos" : "hold"} label={b.significant_95 === 1 ? "Signifikan" : "Tidak signifikan"} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                <div className="split-grid">
                  <section className="panel">
                    <div className="panel-head"><h2 className="panel-title">Sampel jurnal transaksi walk-forward</h2></div>
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Masuk</th>
                            <th>Emiten</th>
                            <th className="num">Masuk</th>
                            <th className="num">Keluar</th>
                            <th className="num">Net Ret.</th>
                            <th className="num">Z-vol</th>
                            <th>Alasan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ablation.trades.slice(0, 14).map((t, i) => (
                            <tr key={`${t.ticker}-${t.entry_date}-${i}`}>
                              <td className="mono">{fmtShortDate(t.entry_date)}</td>
                              <td className="mono" style={{ fontWeight: 700, color: "var(--navy)" }}>{t.ticker}</td>
                              <td className="num">{fmtIdr(t.entry_price)}</td>
                              <td className="num">{fmtIdr(t.exit_price)}</td>
                              <td className={`num ${t.net_ret_pct > 0 ? "pos" : t.net_ret_pct < 0 ? "neg" : "muted"}`}>{fmtSigned(t.net_ret_pct, 2)}%</td>
                              <td className="num">{fmtSigned(t.vol_zscore, 2)}σ</td>
                              <td><Badge kind={t.exit_reason === "Target tercapai" ? "buy" : t.exit_reason === "Batal anomali" ? "diblokir" : t.exit_reason === "Stop loss CP" ? "sell" : "hold"} label={t.exit_reason} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="panel">
                    <div className="panel-head"><h2 className="panel-title">Ancaman validitas dan audit bias riset</h2></div>
                    <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
                      <div><strong>Look-ahead &amp; Data Leakage:</strong> Fitur dihitung secara kausal (<span className="mono">index &le; t</span>), dan batas training walk-forward dipotong <span className="mono">t − horizon</span> agar label masa depan tidak bertumpang tindih dengan titik uji.</div>
                      <div><strong>Asumsi Exchangeability CP:</strong> Deret waktu saham bersifat autoregresif sehingga asumsi <em>exchangeability</em> terlanggar. Sistem ini memitigasinya lewat <em>Sliding-Window Conformal Prediction</em> dan membandingkannya langsung dengan <em>Split CP</em> statis.</div>
                      <div><strong>Survivorship Bias:</strong> Emiten historis tersuspensi/delisting dicatat eksplisit pada basis data SQLite berikut:
                        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                          {(meta?.universe.survivorship_audit ?? []).map((s) => (
                            <li key={s.ticker}><span className="mono" style={{ fontWeight: 600 }}>{s.ticker}</span> — {s.company_name} ({s.note})</li>
                          ))}
                        </ul>
                      </div>
                      <div><strong>Keterbatasan Data:</strong> Input model hanya mencakup harga/volume dan konteks IHSG dari Yahoo Finance (tanpa berita/sentimen/laporan keuangan intraday).</div>
                      {ablation.robustness && (
                        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                          <strong>Uji Ketahanan (Deflated Sharpe Proxy):</strong> Sharpe mentah <span className="mono">{fmtNum(ablation.robustness.raw_sharpe, 2)}</span> → Deflated (n={ablation.robustness.trials_adjusted} varian) <span className="mono">{fmtNum(ablation.robustness.deflated_sharpe_proxy, 2)}</span>.
                        </div>
                      )}
                      {ablation.sensitivity && ablation.sensitivity.length > 0 && (
                        <div className="table-scroll" style={{ border: "1px solid var(--border)", borderRadius: 4 }}>
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>Biaya/slippage RT</th>
                                <th className="num">Avg net ret/trade</th>
                                <th className="num">Win rate</th>
                              </tr>
                            </thead>
                            <tbody>
                              {ablation.sensitivity.map((s) => (
                                <tr key={s.cost_rt_pct}>
                                  <td className="mono">{fmtNum(s.cost_rt_pct, 2)}%</td>
                                  <td className={`num ${s.avg_net_ret_pct >= 0 ? "pos" : "neg"}`}>{fmtSigned(s.avg_net_ret_pct, 2)}%</td>
                                  <td className="num">{fmtNum(s.win_rate_pct, 1)}%</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </section>
                </div>
              </>
            ) : (
              <div className="panel"><div className="empty-state">Belum ada hasil ablation study.</div></div>
            )}
          </div>
        )}

        {view === "portfolio" && (
          <ErrorBoundary title="Panel Portofolio gagal dimuat">
            <Portfolio />
          </ErrorBoundary>
        )}

        <footer className="context-note">
          <span>{meta?.disclaimer ?? "SinyalBEI — Riset akademis pendukung keputusan saham BEI, bukan saran investasi otomatis."}</span>
          {meta?.latest_run && <span className="mono">Run aktif: {meta.latest_run.run_id} ({meta.latest_run.tickers_trained} emiten, {fmtIdr(meta.latest_run.total_oos_preds)} prediksi OOS)</span>}
        </footer>
      </main>

      {/* Pipeline & Data Drawer */}
      {drawerOpen && (
        <div className="drawer-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setDrawerOpen(false); }}>
          <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="p-title">
            <div className="panel-head">
              <div>
                <h2 className="panel-title" id="p-title">Data pasar real BEI &amp; Training XGBoost</h2>
                <p className="panel-sub">Kelola sinkronisasi Yahoo Finance (.JK) dan eksekusi walk-forward Python.</p>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setDrawerOpen(false)}>Tutup</button>
            </div>
            <div className="drawer-body">
              <dl className="kv-grid">
                <div><dt>Emiten terdaftar (SQLite)</dt><dd>{meta?.universe.total_issuers ?? 0} ({meta?.universe.synced_issuers ?? 0} tersinkron)</dd></div>
                <div><dt>Bank terdaftar BEI</dt><dd>{meta?.universe.total_banks ?? 0} ({meta?.universe.synced_banks ?? 0} tersinkron)</dd></div>
                <div><dt>Total baris OHLCV</dt><dd>{fmtIdr(meta?.universe.total_ohlcv_rows ?? 0)} baris</dd></div>
                <div><dt>Update IHSG terakhir</dt><dd>{meta?.ihsg ? fmtFullDate(meta.ihsg.date) : "Belum ada"}</dd></div>
              </dl>

              <section className="panel">
                <div className="panel-head"><h3 className="panel-title">1. Sinkronisasi data historis OHLCV (yfinance)</h3></div>
                <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div className="calc-form">
                    <div className="field">
                      <label htmlFor="sync-scope">Cakupan universe</label>
                      <select id="sync-scope" value={syncScope} onChange={(e) => setSyncScope(e.target.value as typeof syncScope)}>
                        <option value="all">Semua bank + saham utama BEI</option>
                        <option value="banks">Hanya sektor perbankan BEI</option>
                        <option value="lq45">Hanya konstituen LQ45</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="sync-years">Periode histori (tahun)</label>
                      <select id="sync-years" value={syncYears} onChange={(e) => setSyncYears(Number(e.target.value))}>
                        <option value={3}>3 tahun</option>
                        <option value={5}>5 tahun (direkomendasikan)</option>
                        <option value={7}>7 tahun</option>
                        <option value={10}>10 tahun</option>
                      </select>
                    </div>
                  </div>
                  <label style={{ display: "flex", gap: 8, fontSize: 12, color: "var(--ink-secondary)", alignItems: "center" }}>
                    <input type="checkbox" checked={tryPublicIdx} onChange={(e) => setTryPublicIdx(e.target.checked)} />
                    Coba sinkronkan direktori publik IDX (~900 emiten) bila tidak diblokir WAF
                  </label>
                  <button type="button" className="btn btn-primary" disabled={meta?.task.running} onClick={handleSync}>
                    {meta?.task.running && meta.task.kind === "sync" ? "Mengunduh..." : "Unduh data real BEI"}
                  </button>
                </div>
              </section>

              <section className="panel">
                <div className="panel-head"><h3 className="panel-title">2. Jalankan XGBoost + CP + Anomali + ADWIN</h3></div>
                <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div className="calc-form">
                    <div className="field">
                      <label htmlFor="t-h">Horizon prediksi</label>
                      <select id="t-h" value={trainHorizon} onChange={(e) => setTrainHorizon(Number(e.target.value))}>
                        <option value={1}>1 hari bursa</option>
                        <option value={3}>3 hari bursa</option>
                        <option value={5}>5 hari bursa</option>
                        <option value={10}>10 hari bursa</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="t-a">Tingkat signifikansi α</label>
                      <select id="t-a" value={trainAlpha} onChange={(e) => setTrainAlpha(Number(e.target.value))}>
                        <option value={0.05}>0,05 (target 95%)</option>
                        <option value={0.10}>0,10 (target 90%)</option>
                        <option value={0.20}>0,20 (target 80%)</option>
                      </select>
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="t-cp">Metode Conformal Prediction</label>
                    <select id="t-cp" value={trainCpMethod} onChange={(e) => setTrainCpMethod(e.target.value as typeof trainCpMethod)}>
                      <option value="sliding_cp">Sliding-Window Adaptive CP (mitigasi drift)</option>
                      <option value="split_cp">Inductive Split CP (statis)</option>
                    </select>
                  </div>
                  <button type="button" className="btn btn-primary" disabled={meta?.task.running} onClick={handleTrain}>
                    {meta?.task.running && meta.task.kind === "train" ? "Melatih model..." : "Latih ulang model walk-forward"}
                  </button>
                </div>
              </section>

              {meta?.task && (
                <div style={{ fontSize: 12, color: meta.task.last_error ? "var(--bear)" : "var(--ink-muted)", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                  <strong>Status terakhir:</strong> {meta.task.message}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
