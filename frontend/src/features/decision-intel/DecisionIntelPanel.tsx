import React from "react";
import { fmtIdr, fmtNum, fmtPrice, fmtSigned } from "../../api";
import { Badge } from "../../components/Badge";
import type { DecisionDetail, MarketContext, StockDetailResponse, StressTestData } from "../../types";

const SCORE_LABELS: Record<string, [string, number]> = {
  magnitude: ["Kekuatan prediksi", 20],
  cp_margin: ["Jarak batas bawah CP ke 0", 20],
  cp_width: ["Ketajaman lebar CP", 15],
  consensus: ["Konsensus multi-horizon", 15],
  trend: ["Konfirmasi tren mayor", 10],
  anomaly_safety: ["Keamanan volume", 10],
  drift_stability: ["Stabilitas drift ADWIN", 5],
  liquidity: ["Kelayakan likuiditas", 5],
};

export const DecisionIntelPanel: React.FC<{
  decision: DecisionDetail;
  marketContext?: MarketContext | null;
  stressTest?: StressTestData | null;
  detail: StockDetailResponse;
  riskMode: "konservatif" | "moderat" | "agresif";
  onRiskModeChange: (mode: "konservatif" | "moderat" | "agresif") => void;
}> = ({ decision, marketContext, stressTest, detail, riskMode, onRiskModeChange }) => {
  const windKind =
    marketContext?.market_wind === "tailwind"
      ? "lolos"
      : marketContext?.market_wind === "headwind"
      ? "diblokir"
      : "hold";
  const windLabel =
    marketContext?.market_wind === "tailwind"
      ? "Tailwind pasar"
      : marketContext?.market_wind === "headwind"
      ? "Headwind pasar"
      : "Pasar netral";

  const avgValM = ((marketContext?.avg_value_20_idr ?? 0) / 1e9).toFixed(1);

  return (
    <div className="stack-gap">
      {/* 3-Layer Rationale, Decision Score, Action Levels, & Risk Profile */}
      <section className="panel decision-primary-panel" aria-label="Analisis keputusan 3 lapis dan skor keyakinan">
        <div className="panel-head">
          <div>
            <h2 className="panel-title">Keputusan untuk {detail.issuer.ticker}</h2>
            <p className="panel-sub">
              Model <span className="mono">{decision.model_version ?? "—"}</span> · Berlaku hingga <strong>{decision.valid_until}</strong>
              {" · "}
              {decision.notification_eligible ? "Layak notifikasi" : "Notifikasi ditahan"}
            </p>
          </div>
          <div className="decision-panel-controls">
            <div className="decision-primary-result" aria-label={`Rekomendasi ${decision.decision}, skor ${decision.score} dari 100`}>
              <Badge kind={decision.decision} label={decision.decision.replace("_", " ").toUpperCase()} />
              <span className="decision-primary-score">{decision.score}<small>/100</small></span>
            </div>
            <div className="seg-group" role="group" aria-label="Mode profil risiko">
              {(["konservatif", "moderat", "agresif"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className="seg-btn"
                  aria-pressed={riskMode === m}
                  onClick={() => onRiskModeChange(m)}
                >
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="panel-body stack-gap" style={{ gap: 12 }}>
          <div className="split-grid">
            {/* 3 Layers + Invalidation + Why not BUY */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
              <div><strong>1. Arah prediksi:</strong> {decision.layers.prediction}</div>
              <div><strong>2. Keyakinan &amp; CP:</strong> {decision.layers.conformal}</div>
              <div><strong>3. Gate risiko:</strong> {decision.layers.risk_gate}</div>
              {decision.why_not_buy && (
                <div style={{ background: "var(--warn-bg)", border: "1px solid var(--warn-border)", padding: "9px 12px", borderRadius: 8, fontSize: 12.5, color: "var(--warn)" }}>
                  <strong>Mengapa bukan BUY?</strong> {decision.why_not_buy}
                </div>
              )}
              <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                <strong>Invalidation (batal jika):</strong> {decision.invalidation}
              </div>

              {/* Multi-horizon consensus strip */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                {decision.horizon_consensus.map((h) => (
                  <span
                    key={h.horizon}
                    className="badge"
                    style={{
                      background: "var(--surface-subtle)",
                      border: "1px solid var(--border)",
                      color: h.return_pct > 0 ? "var(--bull)" : h.return_pct < 0 ? "var(--bear)" : "var(--ink-secondary)",
                    }}
                  >
                    {h.horizon}: <span className="mono">{fmtSigned(h.return_pct, 2)}%</span>
                  </span>
                ))}
              </div>
            </div>

            {/* Action levels + Score breakdown */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <dl className="kv-grid">
                <div>
                  <dt>Entry zone (tick IDX)</dt>
                  <dd>
                    {decision.action_levels.entry_zone_idr
                      ? `${fmtIdr(decision.action_levels.entry_zone_idr[0])} – ${fmtIdr(decision.action_levels.entry_zone_idr[1])}`
                      : "Tidak aktif"}
                  </dd>
                </div>
                <div>
                  <dt>Stop loss (ATR adaptif)</dt>
                  <dd className="neg">{fmtPrice(decision.action_levels.stop_loss_idr)}</dd>
                </div>
                <div>
                  <dt>Take profit (target R/R)</dt>
                  <dd className="pos">{fmtPrice(decision.action_levels.take_profit_idr)}</dd>
                </div>
                <div>
                  <dt>Rasio Risk/Reward &amp; batas posisi</dt>
                  <dd>{fmtNum(decision.action_levels.rr_ratio, 2)}× | maks. {decision.risk_profile.max_exposure_pct}%</dd>
                </div>
              </dl>

              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {Object.entries(SCORE_LABELS).map(([k, [lbl, maxV]]) => {
                  const val = decision.score_breakdown[k] ?? 0;
                  const pct = Math.min(100, (val / maxV) * 100);
                  return (
                    <div key={k} style={{ display: "grid", gridTemplateColumns: "155px minmax(0,1fr) 44px", gap: 8, alignItems: "center", fontSize: 12 }}>
                      <span className="muted">{lbl}</span>
                      <div style={{ height: 8, background: "var(--surface-subtle)", border: "1px solid var(--border)", borderRadius: 999, overflow: "hidden" }}>
                        <div style={{ height: "100%", borderRadius: 999, width: `${pct}%`, background: pct >= 70 ? "var(--bull)" : pct >= 40 ? "var(--navy)" : "var(--bear)", transition: "width 240ms cubic-bezier(0.22, 1, 0.36, 1)" }} />
                      </div>
                      <span className="mono num" style={{ fontSize: 11 }}>{val}/{maxV}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Market Context & Stress Test Split */}
      <div className="split-grid">
        <section className="panel" aria-label="Konteks tren, likuiditas, dan indeks IHSG">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Konteks pasar, tren, dan likuiditas</h2>
              <p className="panel-sub">Dihitung kausal dari histori OHLCV &amp; IHSG (^JKSE) di SQLite.</p>
            </div>
            {marketContext?.available && <Badge kind={windKind} label={windLabel} />}
          </div>
          <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {marketContext?.available ? (
              <>
                <dl className="kv-grid">
                  <div><dt>Rezim tren &amp; struktur</dt><dd>{marketContext.trend_regime} ({marketContext.structure})</dd></div>
                  <div><dt>Volatilitas (ATR / RVol20)</dt><dd>{fmtNum(marketContext.atr_14_pct ?? 0, 2)}% / {fmtNum(marketContext.realized_vol_20d_pct ?? 0, 1)}%</dd></div>
                  <div><dt>MA20 / MA50 / MA200</dt><dd>{fmtIdr(marketContext.ma20 ?? 0)} / {fmtIdr(marketContext.ma50 ?? 0)} / {fmtIdr(marketContext.ma200 ?? 0)}</dd></div>
                  <div><dt>RSI-14 / ADX-14</dt><dd>{fmtNum(marketContext.rsi_14 ?? 0, 1)} / {fmtNum(marketContext.adx_14 ?? 0, 1)}</dd></div>
                  <div><dt>Nilai transaksi 20H (likuiditas)</dt><dd className={marketContext.liquidity_ok ? "pos" : "neg"}>Rp {avgValM.replace(".", ",")} M ({marketContext.liquidity_ok ? "Likuid" : "Illiquid"})</dd></div>
                  <div><dt>Proxy spread tick</dt><dd>{fmtNum(marketContext.spread_proxy_pct ?? 0, 2)}%</dd></div>
                  <div><dt>Rel. strength vs IHSG (5H / 20H)</dt><dd>{fmtSigned(marketContext.rs_vs_ihsg_5d_pct ?? 0, 2)}% / {fmtSigned(marketContext.rs_vs_ihsg_20d_pct ?? 0, 2)}%</dd></div>
                  <div><dt>Beta / korelasi IHSG 60H</dt><dd>{fmtNum(marketContext.beta_ihsg_60d ?? 0, 2)} / {fmtNum(marketContext.corr_ihsg_60d ?? 0, 2)}</dd></div>
                </dl>
                <div style={{ fontSize: 12, color: "var(--ink-muted)", borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                  <strong>Event, berita &amp; fundamental:</strong>{" "}
                  {detail.fundamentals
                    ? `PBV ${detail.fundamentals.pbv ?? "—"} | PE ${detail.fundamentals.pe ?? "—"} | ROE ${detail.fundamentals.roe ?? "—"}%`
                    : "Belum tersedia feed fundamental (PBV/PE/ROE/NIM/NPL)"}{" "}
                  | Event kalender: {detail.events?.length ?? 0} | Berita terverifikasi: {detail.news?.length ?? 0}
                </div>
              </>
            ) : (
              <div className="empty-state">Histori belum memadai untuk menghitung konteks tren &amp; IHSG.</div>
            )}
          </div>
        </section>

        <section className="panel" aria-label="Skenario stres test risiko posisi">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Stress test skenario buruk</h2>
              <p className="panel-sub">
                Simulasi {fmtIdr(stressTest?.evaluated_lots ?? 0)} lot ({fmtPrice(stressTest?.position_value_idr ?? 0)})
                {stressTest?.used_fallback_alloc ? ` pada alokasi maks. ${decision.risk_profile.max_exposure_pct}%` : ""}.
              </p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Skenario</th>
                  <th className="num">Shock</th>
                  <th className="num">Harga (tick)</th>
                  <th className="num">Dampak P/L (Rp)</th>
                  <th className="num">% Modal</th>
                </tr>
              </thead>
              <tbody>
                {(stressTest?.scenarios ?? []).map((sc) => (
                  <tr key={sc.scenario}>
                    <td>{sc.scenario}</td>
                    <td className="num neg">{fmtSigned(sc.shock_pct, 2)}%</td>
                    <td className="num">{fmtIdr(sc.target_price)}</td>
                    <td className="num neg">{fmtPrice(sc.pnl_idr)}</td>
                    <td className="num neg">{fmtSigned(sc.portfolio_impact_pct, 2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
