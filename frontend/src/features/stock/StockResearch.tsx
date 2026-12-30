import React, { useEffect, useMemo, useState } from "react";
import {
  api,
  errorMessage,
  fmtDateTime,
  fmtIdr,
  fmtNum,
  fmtPrice,
  fmtShortDate,
  fmtSigned,
} from "../../api";
import { Badge } from "../../components/Badge";
import { PriceVolumeCpChart } from "../../components/Charts";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { DecisionIntelPanel } from "../decision-intel/DecisionIntelPanel";
import { useApp } from "../../app-context";
import type { PositionSizeResult, StockDetailResponse } from "../../types";

type BadgeKind = React.ComponentProps<typeof Badge>["kind"];

function signalBadgeKind(decision?: string | null): BadgeKind {
  const normalized = (decision ?? "").toLowerCase();
  if (normalized === "buy") return "buy";
  if (normalized === "sell") return "sell";
  if (normalized === "no_trade" || normalized === "no trade") return "no_trade";
  return "hold";
}

function historyBadgeKind(decision: string): BadgeKind {
  const normalized = decision.toUpperCase();
  if (normalized === "BUY") return "buy";
  if (normalized === "SELL") return "sell";
  if (normalized === "NO TRADE") return "no_trade";
  return "hold";
}

function gateBadgeKind(gate?: string): BadgeKind {
  if (gate === "lolos") return "lolos";
  if (gate === "waspada") return "waspada";
  if (gate === "diblokir") return "diblokir";
  return "neutral";
}

function gateLabel(gate?: string): string {
  if (gate === "lolos") return "Lolos";
  if (gate === "waspada") return "Waspada";
  if (gate === "diblokir") return "Diblokir";
  return "Netral";
}

export const StockResearch: React.FC = () => {
  const {
    selectedTicker,
    riskMode,
    setRiskMode,
    alpha,
    setAlpha,
    horizon,
    setHorizon,
    zBlock,
    stockVersion,
    showToast,
  } = useApp();

  const [detail, setDetail] = useState<StockDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [calcCapital, setCalcCapital] = useState(100_000_000);
  const [calcRiskPct, setCalcRiskPct] = useState(1.5);
  const [calcEntry, setCalcEntry] = useState(0);
  const [calcStop, setCalcStop] = useState(0);
  const [calcResult, setCalcResult] = useState<PositionSizeResult | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);

  const [hollowMode, setHollowMode] = useState(false);
  const [windowBars, setWindowBars] = useState(75);

  // Load stock detail together with its first position-size result so the UI
  // reveals the ticker heading only once every dependent number is consistent.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setDetail(null);
    setCalcResult(null);
    setCalcError(null);

    (async () => {
      try {
        const d = await api.getStock(selectedTicker, 160, riskMode, 100_000_000);
        if (!alive) return;

        let entry = 0;
        let stop = 0;
        let result: PositionSizeResult | null = null;
        if (d.signal) {
          entry = Math.round(d.signal.spot_price);
          const anchor =
            d.decision_detail?.action_levels.stop_loss_idr ??
            (d.signal.cp_lower_pct <= -1.25
              ? d.signal.cp_lower_price
              : Math.max(
                  50,
                  Math.floor(
                    (d.signal.spot_price * (1 - Math.max(1.8, d.signal.q_hat_pct) / 100)) /
                      d.signal.tick_size,
                  ) * d.signal.tick_size,
                ));
          stop = Math.min(
            Math.round(d.signal.spot_price - d.signal.tick_size),
            Math.round(anchor),
          );
          const sizeMultiplier =
            d.decision_detail?.size_multiplier ?? d.signal.size_multiplier;
          try {
            result = await api.calcSize({
              capital_idr: calcCapital,
              max_risk_pct: calcRiskPct,
              entry_price: entry,
              stop_loss_price: stop,
              size_multiplier: sizeMultiplier,
            });
          } catch (err) {
            if (!alive) return;
            setCalcError(errorMessage(err, "Gagal menghitung ukuran posisi."));
          }
        }
        if (!alive) return;
        setDetail(d);
        setCalcEntry(entry);
        setCalcStop(stop);
        setCalcResult(result);
        setLoading(false);
      } catch (err) {
        if (!alive) return;
        setError(errorMessage(err, "Gagal memuat detail emiten."));
        setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTicker, riskMode, stockVersion, reloadKey]);

  // Recalculate when the user edits capital, risk, entry, or stop.
  useEffect(() => {
    if (!detail?.signal) return;
    if (calcEntry <= 0 || calcStop <= 0) {
      setCalcResult(null);
      setCalcError(null);
      return;
    }
    if (calcStop >= calcEntry) {
      setCalcResult(null);
      setCalcError("Stop loss harus di bawah harga masuk untuk posisi beli.");
      return;
    }
    let alive = true;
    const sizeMultiplier =
      detail.decision_detail?.size_multiplier ?? detail.signal.size_multiplier;
    setCalcLoading(true);
    const timer = window.setTimeout(() => {
      api
        .calcSize({
          capital_idr: calcCapital,
          max_risk_pct: calcRiskPct,
          entry_price: calcEntry,
          stop_loss_price: calcStop,
          size_multiplier: sizeMultiplier,
        })
        .then((res) => {
          if (!alive) return;
          setCalcResult(res);
          setCalcError(null);
        })
        .catch((err) => {
          if (!alive) return;
          setCalcError(errorMessage(err, "Gagal menghitung ukuran posisi."));
        })
        .finally(() => {
          if (alive) setCalcLoading(false);
        });
    }, 160);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [calcCapital, calcRiskPct, calcEntry, calcStop, detail]);

  const alphaSelectValue = alpha === 0.1 ? "0.10" : alpha.toFixed(2);
  const confidencePct = Math.round((1 - alpha) * 100);

  const signal = detail?.signal ?? null;
  const decision = detail?.decision_detail ?? null;
  const issuer = detail?.issuer ?? null;
  const decisionKind = signalBadgeKind(decision?.decision ?? signal?.decision);

  const shapRows = useMemo(() => signal?.shap ?? [], [signal]);
  const maxShap = useMemo(
    () => Math.max(...shapRows.map((row) => Math.abs(row.shap)), 0.5),
    [shapRows],
  );
  const historyRows = useMemo(
    () => [...(detail?.signal_history ?? [])].reverse().slice(0, 12),
    [detail],
  );
  const events = detail?.events ?? [];
  const news = detail?.news ?? [];
  const fundamentals = detail?.fundamentals ?? null;

  return (
    <div className="stock-panel">
      <div className="signal-controls" aria-label="Kontrol parameter sinyal">
        <div className="control-group">
          <label className="control-label" htmlFor="global-alpha-select">
            Alpha Conformal Prediction
          </label>
          <select
            id="global-alpha-select"
            className="select select-sm"
            aria-label="Pilih tingkat signifikansi alpha Conformal Prediction"
            value={alphaSelectValue}
            onChange={(event) => setAlpha(Number(event.target.value))}
          >
            <option value="0.05">0.05 · 95%</option>
            <option value="0.10">0.10 · 90%</option>
            <option value="0.15">0.15 · 85%</option>
            <option value="0.20">0.20 · 80%</option>
          </select>
        </div>

        <div className="control-group">
          <span className="control-label">Rentang cakupan target</span>
          <span id="lbl-cp-range" className="control-value">
            CP {confidencePct}%
          </span>
        </div>

        <div className="control-group">
          <span className="control-label">Horizon prediksi</span>
          <div className="seg-group" role="group" aria-label="Pilih horizon prediksi">
            {[5, 10].map((h) => (
              <button
                key={h}
                type="button"
                className="seg-btn"
                aria-pressed={horizon === h}
                onClick={() => {
                  setHorizon(h);
                  showToast(`Horizon prediksi ditampilkan: ${h}H.`);
                }}
              >
                {h}H
              </button>
            ))}
          </div>
        </div>

        <div className="control-group">
          <span className="control-label">Horizon terpilih</span>
          <span id="lbl-pred-horizon" className="control-value">
            {horizon}H
          </span>
        </div>
      </div>

      {loading && (
        <div className="panel">
          <div className="panel-body loading-state" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" />
            <span>Memuat data emiten...</span>
          </div>
        </div>
      )}

      {!loading && error && (
        <div className="alert alert-error" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Detail emiten gagal dimuat:</strong> {error}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Coba lagi
            </button>
          </div>
        </div>
      )}

      {!loading && !error && !detail && (
        <div className="panel">
          <div className="panel-body">
            <div className="empty-state">Data emiten tidak tersedia.</div>
          </div>
        </div>
      )}

      {!loading && !error && detail && issuer && (
        <>
          <div className="stock-topline">
            <div className="stock-identity">
              <div className="stock-title-row">
                <h2 className="ticker-title">{issuer.ticker}</h2>
                {issuer.is_lq45 === 1 && <Badge kind="neutral" label="LQ45" />}
                {issuer.is_bank === 1 && <Badge kind="neutral" label="Bank" />}
                <Badge kind={gateBadgeKind(decision?.gate ?? signal?.gate_status)} label={gateLabel(decision?.gate ?? signal?.gate_status)} />
              </div>
              <p className="company-name">{issuer.company_name}</p>
              <div className="stock-meta">
                <span>Sektor: {issuer.sector}</span>
                <span>Papan: {issuer.board}</span>
                <span>Data: {issuer.row_count} hari</span>
                {signal && <span>Tick: Rp {signal.tick_size}</span>}
                {signal && <span>Run: {signal.run_id}</span>}
              </div>
            </div>

            {signal && (
              <div className="stock-quote">
                <div className="text-right">
                  <div className="stock-price">{fmtPrice(signal.spot_price)}</div>
                  <div
                    className={`stock-change ${
                      signal.change_pct > 0 ? "pos" : signal.change_pct < 0 ? "neg" : "neutral"
                    }`}
                  >
                    {fmtSigned(signal.change_pct, 2, "%")} ({signal.as_of_date})
                  </div>
                </div>
                <Badge kind={decisionKind} label={decision?.decision ?? signal.decision_label} />
              </div>
            )}
          </div>

          {!signal && (
            <div className="inline-note">
              Belum ada sinyal tersimpan untuk emiten ini pada run aktif. Grafik historis tetap ditampilkan dari data OHLCV.
            </div>
          )}

          {signal && (
            <>
              <div className="rationale-box">
                <span className="label">Alasan sinyal</span>
                {signal.rationale}
              </div>

              <div className="metric-strip">
                <div className="metric-card">
                  <div className="metric-label">Prediksi XGBoost (H{signal.horizon_days})</div>
                  <div className={`metric-value ${signal.pred_return_pct >= 0 ? "pos" : "neg"}`}>
                    {fmtSigned(signal.pred_return_pct, 2, "%")}
                  </div>
                  <div className="metric-note">Target {fmtPrice(signal.pred_price)}</div>
                  <div className="metric-note">
                    OOS arah {signal.oos_dir_acc_pct !== null ? `${fmtNum(signal.oos_dir_acc_pct, 1)}%` : "-"}
                  </div>
                </div>
                <div className="metric-card">
                  <div className="metric-label">Interval Conformal</div>
                  <div className="metric-value">
                    {fmtSigned(signal.cp_lower_pct, 1)}% s.d. {fmtSigned(signal.cp_upper_pct, 1)}%
                  </div>
                  <div className="metric-note">
                    {fmtPrice(signal.cp_lower_price)} – {fmtPrice(signal.cp_upper_price)}
                  </div>
                  <div className="metric-note">Lebar {fmtNum(signal.cp_width_pct, 2)}%</div>
                </div>
                <div className="metric-card">
                  <div className="metric-label">Anomali Volume</div>
                  <div
                    className={`metric-value ${
                      (decision?.gate ?? signal.gate_status) === "diblokir"
                        ? "neg"
                        : (decision?.gate ?? signal.gate_status) === "waspada"
                        ? "warn-text"
                        : "pos"
                    }`}
                  >
                    {fmtSigned(signal.vol_zscore_20, 2)}σ
                  </div>
                  <div className="metric-note">
                    IF {fmtNum(signal.iforest_score, 2)} · {signal.anomaly_type}
                  </div>
                  <div className="metric-note">Rasio MA20 {fmtNum(signal.vol_ratio_ma20, 2)}x</div>
                </div>
                <div className="metric-card">
                  <div className="metric-label">Validasi OOS</div>
                  <div className="metric-value">
                    {signal.oos_coverage_pct !== null ? `${fmtNum(signal.oos_coverage_pct, 1)}%` : "-"} cakupan
                  </div>
                  <div className="metric-note">MAE {fmtNum(signal.oos_mae_pct ?? NaN, 2)}%</div>
                  <div className="metric-note">ADWIN {signal.adwin_drifts} drift</div>
                </div>
              </div>

              {decision && (
                <ErrorBoundary title="Panel evaluasi keputusan gagal dimuat">
                  <DecisionIntelPanel
                    decision={decision}
                    marketContext={detail.market_context}
                    stressTest={detail.stress_test}
                    detail={detail}
                    riskMode={riskMode}
                    onRiskModeChange={(mode) => {
                      setRiskMode(mode);
                      showToast(`Profil risiko: ${mode}.`);
                    }}
                  />
                </ErrorBoundary>
              )}
            </>
          )}

          <section className="panel" aria-label="Grafik OHLCV dan proyeksi XGBoost">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">Grafik OHLCV dan proyeksi XGBoost</h3>
                <p className="panel-sub">
                  Data historis riil dengan deteksi lonjakan volume. Panah kiri/kanan pada kanvas menggeser pembacaan OHLC.
                </p>
              </div>
            </div>
            <div className="panel-body">
              <div className="chart-card-controls">
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-pressed={hollowMode}
                    onClick={() => setHollowMode((value) => !value)}
                  >
                    Candle berongga
                  </button>
                  <span className="control-value">Jendela {windowBars} bar</span>
                </div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setWindowBars((value) => Math.max(30, value - 20))}
                  >
                    Zoom −
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setWindowBars((value) => Math.min(160, value + 20))}
                  >
                    Zoom +
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setWindowBars(75)}>
                    Reset
                  </button>
                </div>
              </div>
              {detail.ohlcv.length > 0 ? (
                <>
                  <PriceVolumeCpChart
                    ohlcv={detail.ohlcv}
                    signal={signal}
                    windowBars={windowBars}
                    hollowMode={hollowMode}
                    zBlock={zBlock}
                    zWarn={Math.max(1.2, zBlock - 0.5)}
                  />
                  {horizon !== (signal?.horizon_days ?? 5) && (
                    <p className="field-hint" style={{ marginTop: 6 }}>
                      Label horizon {horizon}H adalah preferensi tampilan; run tersimpan memakai horizon{" "}
                      {signal?.horizon_days ?? 5}H untuk proyeksi grafik dan angka sinyal.
                    </p>
                  )}
                </>
              ) : (
                <div className="empty-state">Belum ada histori OHLCV untuk emiten ini.</div>
              )}
            </div>
          </section>

          <div className="split-grid">
            <section className="panel" aria-label="Atribusi fitur TreeSHAP">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title">Atribusi fitur (TreeSHAP)</h3>
                  <p className="panel-sub">Dihitung dari model XGBoost melalui pred_contribs=True.</p>
                </div>
              </div>
              <div className="panel-body">
                {shapRows.length > 0 ? (
                  <div className="stack-sm">
                    {shapRows.map((row) => {
                      const pct = Math.min(100, (Math.abs(row.shap) / maxShap) * 100);
                      const isPos = row.shap >= 0;
                      return (
                        <div className="shap-row" key={row.code}>
                          <span
                            className="shap-name"
                            title={`${row.feature} (${row.code}) = ${fmtNum(row.value, 4)}`}
                          >
                            {row.feature}
                          </span>
                          <div className="shap-track" aria-hidden="true">
                            <div
                              className="shap-fill"
                              style={{
                                width: `${pct}%`,
                                background: isPos ? "var(--bull)" : "var(--bear)",
                              }}
                            />
                          </div>
                          <span className={`shap-val ${isPos ? "pos" : "neg"}`}>
                            {fmtSigned(row.shap, 2)}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="empty-state shap-empty">
                    Kontribusi SHAP belum tersedia untuk sinyal ini.
                  </div>
                )}
              </div>
            </section>

            <section className="panel" aria-label="Kalkulator ukuran posisi">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title">Kalkulator ukuran posisi</h3>
                  <p className="panel-sub">1 lot = 100 lembar; fee beli 0,15% dan jual 0,25%; fraksi tick IDX.</p>
                </div>
              </div>
              <div className="panel-body">
                <div className="calc-grid">
                  <div className="field">
                    <label htmlFor="calc-capital">Modal (Rp)</label>
                    <input
                      id="calc-capital"
                      type="number"
                      className="input mono"
                      value={calcCapital}
                      step={1_000_000}
                      min={0}
                      onChange={(event) => setCalcCapital(Number(event.target.value) || 0)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="calc-risk">Risiko per transaksi (%)</label>
                    <input
                      id="calc-risk"
                      type="number"
                      className="input mono"
                      value={calcRiskPct}
                      step={0.1}
                      min={0}
                      onChange={(event) => setCalcRiskPct(Number(event.target.value) || 0)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="calc-entry">Harga masuk</label>
                    <input
                      id="calc-entry"
                      type="number"
                      className="input mono"
                      value={calcEntry}
                      step={signal?.tick_size ?? 25}
                      min={0}
                      onChange={(event) => setCalcEntry(Number(event.target.value) || 0)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="calc-stop">Stop loss</label>
                    <input
                      id="calc-stop"
                      type="number"
                      className="input mono"
                      value={calcStop}
                      step={signal?.tick_size ?? 25}
                      min={0}
                      onChange={(event) => setCalcStop(Number(event.target.value) || 0)}
                    />
                  </div>
                </div>

                <div id="calc-result" aria-live="polite">
                  {calcError && <div className="calc-error">{calcError}</div>}
                  {!calcError && calcResult && !calcResult.valid && (
                    <div className="calc-error">{calcResult.error ?? "Ukuran posisi tidak valid."}</div>
                  )}
                  {!calcError && calcResult && calcResult.valid && (
                    <div className="calc-result-block">
                      <div className="calc-line calc-highlight">
                        <span className="k">Ukuran posisi</span>
                        <span className="v">
                          {calcResult.lots ?? 0} lot ({calcResult.shares ?? 0} lembar)
                        </span>
                      </div>
                      <div className="calc-line">
                        <span className="k">Nilai bruto</span>
                        <span className="v">{fmtPrice(calcResult.gross_order ?? 0)}</span>
                      </div>
                      <div className="calc-line">
                        <span className="k">Rugi maksimum bersih</span>
                        <span className="v neg">{fmtPrice(calcResult.max_loss_net ?? 0)}</span>
                      </div>
                      <div className="calc-line">
                        <span className="k">Modal terpakai</span>
                        <span className="v">{fmtNum(calcResult.capital_used_pct ?? 0, 1)}%</span>
                      </div>
                    </div>
                  )}
                  {!calcError && !calcResult && (
                    <p className="field-hint">
                      {calcLoading ? "Menghitung ukuran posisi..." : "Masukkan harga masuk dan stop loss untuk menghitung ukuran posisi."}
                    </p>
                  )}
                </div>

                {calcResult?.blocked && !calcError && (
                  <div className="inline-note warn" style={{ marginTop: 10 }}>
                    Posisi dikunci 0 lot karena filter risiko / gate aktif.
                  </div>
                )}
                {calcResult?.note && !calcError && (
                  <p className="field-hint" style={{ marginTop: 8 }}>
                    {calcResult.note}
                  </p>
                )}
                {calcLoading && calcResult && (
                  <p className="field-hint" style={{ marginTop: 6 }}>
                    Memperbarui perhitungan...
                  </p>
                )}
              </div>
            </section>
          </div>

          <section className="panel" aria-label="Riwayat prediksi walk-forward out-of-sample">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">Riwayat prediksi walk-forward (OOS)</h3>
                <p className="panel-sub">{historyRows.length} observasi terakhir</p>
              </div>
            </div>
            <div className="table-scroll history-table-wrap">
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
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((row) => (
                    <tr key={row.trade_date}>
                      <td className="mono">{fmtShortDate(row.trade_date)}</td>
                      <td className="num mono">{fmtIdr(row.close_price)}</td>
                      <td className={`num mono ${row.pred_return_pct >= 0 ? "pos" : "neg"}`}>
                        {fmtSigned(row.pred_return_pct, 2)}%
                      </td>
                      <td className={`num mono ${(row.actual_ret_pct ?? 0) >= 0 ? "pos" : "neg"}`}>
                        {row.actual_ret_pct !== null ? `${fmtSigned(row.actual_ret_pct, 2)}%` : "—"}
                      </td>
                      <td className="num mono">
                        {fmtSigned(row.cp_lower_pct, 1)} / {fmtSigned(row.cp_upper_pct, 1)}%
                      </td>
                      <td className="num mono">{fmtSigned(row.vol_zscore_20, 2)}σ</td>
                      <td>
                        <Badge kind={historyBadgeKind(row.decision)} label={row.decision} />
                      </td>
                      <td>
                        {row.is_covered === 1 ? (
                          <span className="pos">Tercakup</span>
                        ) : row.is_covered === 0 ? (
                          <span className="neg">Di luar</span>
                        ) : (
                          <span className="muted">-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {historyRows.length === 0 && (
              <div className="panel-body">
                <div className="empty-state">Belum ada riwayat prediksi OOS tersimpan.</div>
              </div>
            )}
          </section>

          <section className="panel" aria-label="Fundamental, agenda korporasi, dan berita">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">Fundamental, agenda korporasi, dan berita</h3>
                <p className="panel-sub">Hanya data berprovenance yang ditampilkan; feed kosong tidak diisi dengan data fabrikasi.</p>
              </div>
            </div>
            <div className="panel-body split-grid">
              <div className="stack-sm">
                <div className="eyebrow">Snapshot fundamental</div>
                {fundamentals ? (
                  <>
                    <dl className="kv-grid">
                      <div><dt>PE</dt><dd>{numOrDash(fundamentals.pe, 2)}</dd></div>
                      <div><dt>PBV</dt><dd>{numOrDash(fundamentals.pbv, 2)}</dd></div>
                      <div><dt>ROE</dt><dd>{numOrDash(fundamentals.roe, 2)}%</dd></div>
                      <div><dt>NIM</dt><dd>{numOrDash(fundamentals.nim, 2)}%</dd></div>
                      <div><dt>NPL</dt><dd>{numOrDash(fundamentals.npl, 2)}%</dd></div>
                    </dl>
                    <p className="field-hint">
                      Sumber {fundamentals.source} · diambil {fmtDateTime(fundamentals.fetched_at)}
                      {fundamentals.license_note ? ` · ${fundamentals.license_note}` : ""}
                    </p>
                  </>
                ) : (
                  <div className="inline-note">
                    Snapshot fundamental belum tersedia. Feed berlisensi belum dikonfigurasi.
                  </div>
                )}
              </div>

              <div className="stack-sm">
                <div className="eyebrow">Agenda korporasi ({events.length}) &amp; berita ({news.length})</div>
                {events.length > 0 ? (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr><th>Tanggal</th><th>Jenis</th><th>Deskripsi</th></tr>
                      </thead>
                      <tbody>
                        {events.slice(0, 8).map((event, index) => (
                          <tr key={`${event.event_date}-${event.event_type}-${index}`}>
                            <td className="mono">{fmtShortDate(event.event_date)}</td>
                            <td>{event.event_type}</td>
                            <td>{event.description ?? "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="inline-note">Belum ada agenda korporasi terverifikasi untuk emiten ini.</div>
                )}
                {news.length > 0 ? (
                  <ul className="stack-sm" style={{ margin: 0, paddingLeft: 16 }}>
                    {news.slice(0, 6).map((item, index) => (
                      <li key={`${item.published_at}-${index}`}>
                        <a href={item.url} target="_blank" rel="noreferrer">{item.headline}</a>{" "}
                        <span className="muted">({item.source}, {fmtShortDate(item.published_at)})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="inline-note">Belum ada berita terverifikasi untuk emiten ini.</div>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
};

function numOrDash(value: number | null | undefined, decimals: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return fmtNum(value, decimals);
}
