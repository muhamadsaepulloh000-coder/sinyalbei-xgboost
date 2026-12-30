import React, { useEffect, useState } from "react";
import { Badge } from "../components/Badge";
import { PriceVolumeCpChart } from "../components/Charts";
import { DataStatusBanner } from "../features/data-status/DataStatusBanner";
import { DecisionIntelPanel } from "../features/decision-intel/DecisionIntelPanel";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useApp } from "../app-context";
import { BANK_CATEGORY_NEON, groupBanksByCategory, resolveBankPickerOptions } from "../bank-picker-options";
import type { DataManagementResponse, ShapItem, SignalItem } from "../types";
import { api, fmtIdr, fmtNum, fmtPrice, fmtSigned, fmtShortDate } from "../api";

export const Dashboard: React.FC = () => {
  const {
    selectedTicker,
    selectTicker,
    signalsData,
    riskMode,
    setRiskMode,
    alpha,
    zBlock,
    ifBlock,
    stockVersion,
    bumpStockVersion,
    meta,
    showToast,
    navigate,
  } = useApp();

  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [windowBars, setWindowBars] = useState(75);
  const [hollowMode, setHollowMode] = useState(false);
  const [bankUniverse, setBankUniverse] = useState<DataManagementResponse | null>(null);
  const [bankUniverseError, setBankUniverseError] = useState(false);
  const [openBankCategory, setOpenBankCategory] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api.getDataManagement()
      .then((result) => {
        if (alive) setBankUniverse(result);
      })
      .catch(() => {
        if (alive) setBankUniverseError(true);
      });
    return () => { alive = false; };
  }, []);

  // Load detail for selected ticker
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setDetail(null);

    (async () => {
      try {
        const ticker = selectedTicker || "BBCA";
        const d = await api.getStock(ticker, 160, riskMode, 100_000_000);
        if (!alive) return;
        setDetail(d);
        setLoading(false);
      } catch (err) {
        if (!alive) return;
        setError("Gagal memuat detail emiten.");
        setLoading(false);
      }
    })();

    return () => { alive = false; };
  }, [selectedTicker, riskMode, stockVersion]);

  const signal = detail?.signal ?? null;
  const decision = detail?.decision_detail ?? null;

  const alphaSelectValue = alpha === 0.1 ? "0.10" : alpha.toFixed(2);
  const confidencePct = Math.round((1 - alpha) * 100);
  const bankSignals = (signalsData?.signals ?? [])
    .filter((item) => item.is_bank === 1)
    .sort((a, b) => a.ticker.localeCompare(b.ticker));
  const bankOptions = resolveBankPickerOptions(bankUniverse?.tickers ?? null, bankSignals);
  const bankGroups = groupBanksByCategory(bankOptions);
  const banksWithData = bankOptions.filter((item) => item.has_ohlcv);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Meja Keputusan</h1>
          <p>Riset trading saham BEI berbasis XGBoost + Conformal Prediction</p>
        </div>
      </div>

      <section className="panel dashboard-ticker-picker" aria-label="Pilih saham bank BEI">
        <div className="panel-body">
          <label className="field-label" htmlFor="dashboard-bank-ticker">Semua saham bank BEI/IDX</label>
          <select
            id="dashboard-bank-ticker"
            className="select"
            value={selectedTicker}
            onChange={(event) => selectTicker(event.target.value)}
            aria-describedby="dashboard-bank-count"
          >
            {bankOptions.length === 0 && <option value={selectedTicker}>{selectedTicker}</option>}
            {bankGroups.map((group) => (
              <optgroup
                key={group.category}
                label={`${group.category} — ${group.description} (${group.members.length})`}
              >
                {group.members.map((item) => (
                  <option key={item.ticker} value={item.ticker}>
                    {item.ticker} — {item.company_name}
                    {item.is_lq45 ? " [LQ45]" : ""}
                    {item.has_ohlcv ? "" : " (Belum ada OHLCV)"}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p className="field-hint" id="dashboard-bank-count">
            {bankUniverse
              ? `${bankOptions.length} emiten bank tersedia; ${banksWithData.length} punya data OHLCV.`
              : bankUniverseError
                ? `${bankSignals.length} bank dari sinyal tersedia; katalog lengkap gagal dimuat.`
                : "Memuat seluruh bank BEI/IDX…"}
          </p>
        </div>
      </section>

      {bankGroups.length > 0 && (
        <section className="panel bank-catalog" aria-labelledby="bank-catalog-title">
          <div className="panel-head">
            <div>
              <h2 id="bank-catalog-title" className="panel-title">Katalog Bank BEI/IDX</h2>
              <p className="panel-sub">
                Seluruh {bankOptions.length} bank tercatat di BEI, dipisahkan per kelompok anggota. Klik salah satu untuk memilih emiten.
              </p>
            </div>
            <span className="badge">{banksWithData.length} punya OHLCV</span>
          </div>
          <div className="panel-body bank-catalog-body">
            {bankGroups.map((group) => {
              const activeCategory =
                openBankCategory ??
                bankGroups.find((candidate) => candidate.members.some((member) => member.ticker === selectedTicker))?.category ??
                null;
              const open = activeCategory === group.category;
              const dataCount = group.members.filter((member) => member.has_ohlcv).length;
              return (
                <div
                  className={`bank-group ${open ? "is-open" : ""}`}
                  key={group.category}
                  style={{ "--neon": BANK_CATEGORY_NEON[group.category] } as React.CSSProperties}
                >
                  <button
                    type="button"
                    className="bank-group-btn"
                    aria-expanded={open}
                    aria-controls={`bank-group-${group.category.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}
                    onClick={() => setOpenBankCategory(open ? "" : group.category)}
                  >
                    <span className="bank-group-btn-main">
                      <span className="bank-group-btn-title">{group.category}</span>
                      <span className="bank-group-btn-sub">{group.description}</span>
                    </span>
                    <span className="bank-group-btn-meta">
                      <span className="bank-group-btn-count">{group.members.length} bank</span>
                      <span className="bank-group-btn-count-sub">{dataCount} ber-OHLCV</span>
                      <svg
                        className="bank-group-btn-chevron"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>
                  {open && (
                    <div
                      className="bank-group-members"
                      id={`bank-group-${group.category.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}
                    >
                      {group.members.map((item) => (
                        <button
                          key={item.ticker}
                          type="button"
                          className={`bank-chip ${selectedTicker === item.ticker ? "is-selected" : ""} ${item.has_ohlcv ? "" : "is-empty"}`}
                          aria-pressed={selectedTicker === item.ticker}
                          title={item.has_ohlcv ? item.company_name : `${item.company_name} — belum ada data OHLCV`}
                          onClick={() => selectTicker(item.ticker)}
                        >
                          <span className="bank-chip-ticker mono">{item.ticker}</span>
                          <span className="bank-chip-name">{item.company_name}</span>
                          {item.is_lq45 ? <span className="bank-chip-tag">LQ45</span> : null}
                          {!item.has_ohlcv ? <span className="bank-chip-tag bank-chip-tag-muted">tanpa OHLCV</span> : null}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <DataStatusBanner meta={meta} />

      {loading && (
        <div className="panel">
          <div className="panel-body loading-state" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" /> Memuat detail emiten…
          </div>
        </div>
      )}

      {error && (
        <div className="alert alert-error mb-3" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={bumpStockVersion}>Coba lagi</button>
        </div>
      )}

      {selectedTicker && detail && (
        <section className="dashboard-quote" aria-label={`Ringkasan harga ${selectedTicker}`}>
          <div className="dashboard-quote-identity">
            <span className="dashboard-quote-ticker mono">{selectedTicker}</span>
            <h2>{detail.issuer.company_name}</h2>
            <div className="dashboard-quote-meta">
              <span>{detail.issuer.sector}</span>
              {signal && <span>Horizon model {signal.horizon_days} hari</span>}
              {signal && <span>Keyakinan {confidencePct}%</span>}
            </div>
          </div>
          <div className="dashboard-quote-market">
            <strong className="dashboard-quote-price">
              {signal ? fmtPrice(signal.spot_price) : detail.issuer.last_close ? fmtPrice(detail.issuer.last_close) : "—"}
            </strong>
            {signal && (
              <span className={`dashboard-quote-change ${signal.change_pct > 0 ? "pos" : signal.change_pct < 0 ? "neg" : "neutral"}`}>
                {fmtSigned(signal.change_pct, 2)}%
              </span>
            )}
          </div>
        </section>
      )}

      {detail && decision ? (
        <section className="dashboard-decision-desk" aria-labelledby="dashboard-decision-title">
          <div className="dashboard-decision-heading">
            <h2 id="dashboard-decision-title">Meja Keputusan</h2>
            <p>Ringkasan keputusan, batas risiko, dan alasan untuk {selectedTicker}.</p>
          </div>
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
        </section>
      ) : detail && !loading && !error ? (
        <section className="dashboard-decision-desk" aria-labelledby="dashboard-decision-title">
          <div className="dashboard-decision-heading">
            <h2 id="dashboard-decision-title">Meja Keputusan</h2>
            <p>Belum ada keputusan untuk {selectedTicker}.</p>
          </div>
          <div className="alert alert-info" role="status">
            Keputusan baru tersedia setelah data harga yang lolos pemeriksaan kualitas dan model tersedia untuk emiten ini.
          </div>
        </section>
      ) : null}

      {/* Signal overview cards */}
      {!detail && !loading && !error && (
        <div className="alert alert-info" role="alert">
          <strong>Pilih emiten dari watchlist</strong> untuk melihat detail sinyal dan grafik.
        </div>
      )}

      {/* Price/Volume Chart */}
      {detail && signal && (
        <section className="panel" aria-label="Grafik OHLCV dan proyeksi XGBoost">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Grafik OHLCV dan Proyeksi XGBoost</h3>
              <p className="panel-sub">Data historis riil dengan deteksi lonjakan volume. Panah kiri/kanan pada kanvas menggeser pembacaan OHLC.</p>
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
                  {hollowMode ? "Candle berongga aktif" : "Candle berongga"}
                </button>
                <span className="control-value">Jendela 75 bar</span>
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => navigate("stock", undefined, selectedTicker || "BBCA")}
                >
                  Detail Emiten
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setWindowBars((v) => Math.max(30, v - 20))}
                >
                  Zoom −
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setWindowBars((v) => Math.min(160, v + 20))}
                >
                  Zoom +
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setWindowBars(75)}
                >
                  Reset
                </button>
              </div>
            </div>

            <PriceVolumeCpChart
              ohlcv={detail.ohlcv}
              signal={signal}
              windowBars={windowBars}
              hollowMode={hollowMode}
              zBlock={zBlock}
              zWarn={Math.max(1.2, zBlock - 0.5)}
            />

            <p className="chart-horizon-note">
              Horizon model yang tersedia: <strong>{signal.horizon_days} hari bursa</strong>.
            </p>

            {/* Calc result */}
            <div className="mt-3">
              <strong>Ukuran Posisi:</strong> {signal && `${signal.size_multiplier} lot`}
            </div>
          </div>
        </section>
      )}

      {/* SHAP Attributes */}
      {detail && signal && signal.shap && signal.shap.length > 0 && (
        <section className="panel" aria-label="Atribusi fitur TreeSHAP">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Atribusi fitur (TreeSHAP)</h3>
              <p className="panel-sub">Dihitung dari model XGBoost melalui pred_contribs=True.</p>
            </div>
          </div>
          <div className="panel-body">
            <div className="stack-sm">
              {signal.shap.map((row: NonNullable<SignalItem["shap"]>[number]) => {
                const maxShap = Math.max(...(signal.shap ?? []).map((r: ShapItem) => Math.abs(r.shap)), 0.5);
                const pct = Math.min(100, (Math.abs(row.shap) / maxShap) * 100);
                const isPos = row.shap >= 0;
                return (
                  <div className="shap-row" key={row.code}>
                    <span className="shap-name" title={`${row.feature} (${row.code})`}>{row.feature}</span>
                    <div className="shap-track" aria-hidden="true">
                      <div
                        className="shap-fill"
                        style={{ width: `${pct}%`, background: isPos ? "var(--bull)" : "var(--bear)" }}
                      />
                    </div>
                    <span className={`shap-val ${isPos ? "pos" : "neg"}`}>{fmtSigned(row.shap, 2)}%</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Risk & Stress Test */}
      {detail && decision && (
        <section className="panel" aria-label="Stress test & risk assessment">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Stress Test & Risk Assessment</h3>
              <p className="panel-sub">Evaluasi risiko under market shocks.</p>
            </div>
          </div>
          <div className="panel-body">
            <div className="split-grid">
              <div>
                <strong>Profil Risiko:</strong> {riskMode.charAt(0).toUpperCase() + riskMode.slice(1)}
                <br />
                <strong>Jarak Batas CP:</strong> {fmtSigned(decision.action_levels.stop_loss_idr ? Math.round(decision.action_levels.stop_loss_idr / 1000000) : 0, 0)}M IDR
                <br />
                <strong>Rasio Reward-to-Risk:</strong> {fmtNum(decision.action_levels.rr_ratio, 2)}
              </div>
              <div>
                <strong>Entry Zone:</strong> {decision.action_levels.entry_zone_idr
                  ? `${fmtIdr(decision.action_levels.entry_zone_idr[0])} – ${fmtIdr(decision.action_levels.entry_zone_idr[1])}`
                  : "Tidak aktif"}
                <br />
                <strong>Stop Loss:</strong> {decision.action_levels.stop_loss_idr ? fmtIdr(decision.action_levels.stop_loss_idr) : "—"}
                <br />
                <strong>Take Profit:</strong> {decision.action_levels.take_profit_idr ? fmtIdr(decision.action_levels.take_profit_idr) : "—"}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};