import React, { useEffect, useState } from "react";
import { useApp, api } from "../app-context";
import { Badge } from "../components/Badge";
import { CompanyLogo } from "../components/CompanyLogo";
import { PriceVolumeCpChart } from "../components/Charts";
import { DecisionIntelPanel } from "../features/decision-intel/DecisionIntelPanel";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { fmtPrice, fmtIdr, fmtSigned, fmtNum, fmtShortDate, fmtDateTime } from "../api";
import type { StockDetailResponse } from "../types";

export const StockDetail: React.FC = () => {
  const { selectedTicker, riskMode, setRiskMode, alpha, horizon, zBlock, ifBlock, stockVersion, showToast, navigate, api: apiRef } = useApp();

  const [detail, setDetail] = useState<StockDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [calcCapital, setCalcCapital] = useState(100_000_000);
  const [calcRiskPct, setCalcRiskPct] = useState(1.5);
  const [calcEntry, setCalcEntry] = useState(0);
  const [calcStop, setCalcStop] = useState(0);
  const [calcResult, setCalcResult] = useState<any>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);
  const [hollowMode, setHollowMode] = useState(false);
  const [windowBars, setWindowBars] = useState(75);

  // Load stock detail
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setDetail(null);

    (async () => {
      try {
        const ticker = selectedTicker || "BBCA";
        const d = await apiRef.getStock(ticker, 160, riskMode, calcCapital);
        if (!alive) return;
        setDetail(d);
        setLoading(false);

        if (d.signal) {
          setCalcEntry(Math.round(d.signal.spot_price));
          const anchor =
            d.decision_detail?.action_levels.stop_loss_idr ??
            (d.signal.cp_lower_pct <= -1.25
              ? d.signal.cp_lower_price
              : Math.max(
                  50,
                  Math.floor(
                    (d.signal.spot_price * (1 - Math.max(1.8, d.signal.q_hat_pct) / 100)) / d.signal.tick_size,
                  ) * d.signal.tick_size,
                ));
          setCalcStop(Math.min(Math.round(d.signal.spot_price - d.signal.tick_size), Math.round(anchor)));
        }
      } catch (err) {
        if (!alive) return;
        setError("Gagal memuat detail emiten.");
        setLoading(false);
      }
    })();

    return () => { alive = false; };
  }, [selectedTicker, riskMode, calcCapital]);

  // Recalculate position size
  useEffect(() => {
    if (!detail?.signal || calcEntry <= 0 || calcStop <= 0) {
      setCalcResult(null);
      setCalcError(null);
      return;
    }
    if (calcStop >= calcEntry) {
      setCalcResult(null);
      setCalcError("Stop loss harus di bawah harga masuk untuk posisi beli.");
      return;
    }
    setCalcLoading(true);
    let alive = true;
    const sizeMultiplier = detail.decision_detail?.size_multiplier ?? detail.signal.size_multiplier;
    const timer = window.setTimeout(() => {
      apiRef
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
          setCalcError("Gagal menghitung ukuran posisi.");
        })
        .finally(() => {
          if (alive) setCalcLoading(false);
        });
    }, 160);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [calcCapital, calcRiskPct, calcEntry, calcStop, detail]);

  const signal = detail?.signal ?? null;
  const decision = detail?.decision_detail ?? null;
  const issuer = detail?.issuer ?? null;

  const alphaSelectValue = alpha === 0.1 ? "0.10" : alpha.toFixed(2);
  const confidencePct = Math.round((1 - alpha) * 100);

  // Calc result display
  const sizeMultiplier = decision?.size_multiplier ?? signal?.size_multiplier;

  if (loading) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>{selectedTicker ?? "—"}</h1>
        </div>
        <div className="panel">
          <div className="panel-body loading-state" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" /> Memuat detail emiten…
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>{selectedTicker ?? "—"}</h1>
        </div>
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={() => window.location.reload()}>Coba lagi</button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div className="ticker-with-logo">
          <CompanyLogo
            ticker={issuer?.ticker ?? selectedTicker}
            name={issuer?.company_name}
            size={42}
            loading="eager"
          />
          <div>
            <h1>{issuer?.ticker ?? selectedTicker ?? "—"}</h1>
            <p>{issuer?.company_name ?? ""}</p>
          </div>
        </div>
      </div>

      {/* Ticker identity */}
      {issuer && (
        <div className="inline-note" style={{ marginBottom: 16 }}>
          <div className="flex items-center gap-3">
            <CompanyLogo ticker={issuer.ticker} name={issuer.company_name} size={40} loading="eager" />
            <div>
              <div className="flex items-center gap-2" style={{ marginBottom: 4 }}>
                {issuer.is_lq45 && <Badge kind="neutral" label="LQ45" />}
                {issuer.is_bank && <Badge kind="neutral" label="Bank" />}
              </div>
              <p className="company-name" style={{ margin: 0 }}>{issuer.company_name}</p>
              <div className="muted" style={{ fontSize: "12px", marginTop: 4 }}>
                Sektor: {issuer.sector} | Papan: {issuer.board} | Data: {issuer.row_count} hari
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quote & Badge */}
      {signal && (
        <div className="inline-note" style={{ marginBottom: 16, textAlign: "right" }}>
          <div className="mono" style={{ fontSize: "28px", fontWeight: "650", lineHeight: 1.1 }}>{fmtPrice(signal.spot_price)}</div>
          <div className={`mono ${(signal.change_pct ?? 0) > 0 ? "pos" : (signal.change_pct ?? 0) < 0 ? "neg" : "neutral"}`} style={{ marginTop: 4 }}>
            {fmtSigned(signal.change_pct ?? 0, 2, "%")} ({signal.as_of_date})
          </div>
          <div style={{ marginTop: 8 }}>
            <Badge kind={signal.decision === "buy" ? "buy" : signal.decision === "sell" ? "sell" : signal.decision === "no_trade" ? "no_trade" : "hold"} label={signal.decision_label} />
          </div>
        </div>
      )}

      {/* Action Buttons */}
      {signal && (
        <div className="btn-row" style={{ marginBottom: 16, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-sm" onClick={() => navigate("dashboard", undefined, signal.ticker)}>
            Kembali ke Dashboard
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setHollowMode((v) => !v)}>
            Candle berongga
          </button>
          <span className="control-value">Jendela {windowBars} bar</span>
          <button type="button" className="btn btn-sm" onClick={() => setWindowBars((v) => Math.max(30, v - 20))}>
            Zoom −
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setWindowBars((v) => Math.min(160, v + 20))}>
            Zoom +
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setWindowBars(75)}>
            Reset
          </button>
        </div>
      )}

      {/* OHLCV + Proyeksi Chart */}
      {detail && detail.ohlcv.length > 0 ? (
        <PriceVolumeCpChart
          ohlcv={detail.ohlcv}
          signal={signal}
          windowBars={windowBars}
          hollowMode={hollowMode}
          zBlock={zBlock}
          zWarn={Math.max(1.2, zBlock - 0.5)}
        />
      ) : (
        <div className="empty-state">Belum ada histori OHLCV untuk emiten ini.</div>
      )}

      {/* SHAP Attributes */}
      {signal && signal.shap && signal.shap.length > 0 && (
        <section className="panel" aria-label="Atribusi fitur TreeSHAP">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Atribusi fitur (TreeSHAP)</h3>
              <p className="panel-sub">Dihitung dari model XGBoost melalui pred_contribs=True.</p>
            </div>
          </div>
          <div className="panel-body">
            <div className="stack-sm">
              {signal.shap.map((row) => {
                const maxShap = Math.max(...(signal.shap ?? []).map((r) => Math.abs(r.shap)), 0.5);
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

      {/* Decision Intel Panel */}
      {detail && decision && (
        <ErrorBoundary title="Panel evaluasi keputusan gagal dimuat">
          <DecisionIntelPanel
            decision={decision}
            marketContext={detail?.market_context}
            stressTest={detail?.stress_test}
            detail={detail}
            riskMode={riskMode}
            onRiskModeChange={(mode) => {
              setRiskMode(mode);
              showToast(`Profil risiko: ${mode}.`);
            }}
          />
        </ErrorBoundary>
      )}

      {/* Calculator Ukuran Posisi */}
      {signal && (
        <section className="panel" aria-label="Kalkulator ukuran posisi">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Kalkulator ukuran posisi</h3>
              <p className="panel-sub">1 lot = 100 lembar; fee beli 0,15% dan jual 0,25%; fraksi tick IDX</p>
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
      )}

      {/* Signal History */}
      {signal && (
        <section className="panel" aria-label="Riwayat prediksi walk-forward (OOS)">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Riwayat prediksi walk-forward (OOS)</h3>
              <p className="panel-sub">{detail?.signal_history.length ?? 0} observasi terakhir</p>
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
                  <th className="num">Cakupan</th>
                </tr>
              </thead>
              <tbody>
                {(detail?.signal_history ?? []).map((r) => (
                  <tr key={r.trade_date}>
                    <td className="mono">{fmtShortDate(r.trade_date)}</td>
                    <td className="num mono">{fmtIdr(r.close_price)}</td>
                    <td className={`num mono ${r.pred_return_pct >= 0 ? "pos" : "neg"}`}>
                      {fmtSigned(r.pred_return_pct, 2)}%
                    </td>
                    <td className={`num mono ${(r.actual_ret_pct ?? 0) >= 0 ? "pos" : "neg"}`}>
                      {r.actual_ret_pct !== null ? `${fmtSigned(r.actual_ret_pct, 2)}%` : "—"}
                    </td>
                    <td className="num mono">{fmtSigned(r.cp_lower_pct, 1)} / {fmtSigned(r.cp_upper_pct, 1)}%</td>
                    <td className="num mono">{fmtSigned(r.vol_zscore_20, 2)}σ</td>
                    <td>
                      <Badge kind={r.decision === "BUY" ? "buy" : r.decision === "SELL" ? "sell" : r.decision === "NO TRADE" ? "no_trade" : "hold"} label={r.decision} />
                    </td>
                    <td>
                      {r.is_covered === 1 ? (
                        <span className="pos">Tercakup</span>
                      ) : r.is_covered === 0 ? (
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
          {detail?.signal_history.length === 0 && (
            <div className="panel-body">
              <div className="empty-state">Belum ada riwayat prediksi OOS tersimpan.</div>
            </div>
          )}
        </section>
      )}

      {/* Fundamental, agenda korporasi, dan berita */}
      {detail && (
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
              {detail.fundamentals ? (
                <>
                  <dl className="kv-grid">
                    <div><dt>PE</dt><dd>{fmtNum(detail.fundamentals.pe, 2)}</dd></div>
                    <div><dt>PBV</dt><dd>{fmtNum(detail.fundamentals.pbv, 2)}</dd></div>
                    <div><dt>ROE</dt><dd>{fmtNum(detail.fundamentals.roe, 2)}%</dd></div>
                    <div><dt>NIM</dt><dd>{fmtNum(detail.fundamentals.nim, 2)}%</dd></div>
                    <div><dt>NPL</dt><dd>{fmtNum(detail.fundamentals.npl, 2)}%</dd></div>
                  </dl>
                  <p className="field-hint">
                    Sumber {detail.fundamentals.source} · diambil {fmtDateTime(detail.fundamentals.fetched_at)}
                    {detail.fundamentals.license_note ? ` · ${detail.fundamentals.license_note}` : ""}
                  </p>
                </>
              ) : (
                <div className="inline-note">
                  Snapshot fundamental belum tersedia. Feed berlisensi belum dikonfigurasi.
                </div>
              )}
            </div>

            <div className="stack-sm">
              <div className="eyebrow">Agenda korporasi &amp; berita</div>
              {detail.events && detail.events.length > 0 ? (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr><th>Tanggal</th><th>Jenis</th><th>Deskripsi</th></tr>
                    </thead>
                    <tbody>
                      {detail.events.slice(0, 8).map((event, index) => (
                        <tr key={`${event.event_date}-${event.event_type}-${index}`}>
                          <td className="mono">{fmtShortDate(event.event_date)}</td>
                          <td>{event.event_type}</td>
                          <td>{event.description ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="inline-note">Belum ada agenda korporasi terverifikasi untuk emiten ini.</div>
              )}
              {detail.news && detail.news.length > 0 ? (
                <ul className="stack-sm" style={{ margin: 0, paddingLeft: 16 }}>
                  {detail.news.slice(0, 6).map((item, index) => (
                    <li key={`${item.published_at}-${index}`}>
                      <a href={item.url} target="_blank" rel="noreferrer">{item.headline}</a>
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
      )}
    </div>
  );
};