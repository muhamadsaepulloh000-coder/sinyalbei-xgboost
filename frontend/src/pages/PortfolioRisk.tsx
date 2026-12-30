import React, { useEffect, useState } from "react";
import { useApp, api } from "../app-context";
import { Portfolio } from "../components/Portfolio";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { fmtNum, fmtIdr, fmtSigned } from "../api";
import type { PortfolioResponse } from "../types";

export const PortfolioRisk: React.FC = () => {
  const { selectedTicker, signalsData, zBlock, ifBlock, riskMode } = useApp();
  const [portfolio, setPortfolio] = useState<(PortfolioResponse & {
    quotes?: Record<string, { ok?: boolean; freshness_status?: string; price?: number | null }>;
  }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setPortfolio(null);

    (async () => {
      try {
        const p = await api.getPortfolio();
        if (!alive) return;
        setPortfolio(p);
        setLoading(false);
      } catch (err) {
        if (!alive) return;
        setError("Gagal memuat portofolio.");
        setLoading(false);
      }
    })();

    return () => { alive = false; };
  }, []);

  if (loading) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Risiko Portofolio</h1>
        </div>
        <div className="panel">
          <div className="panel-body loading-state" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" /> Memuat portofolio…
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Risiko Portofolio</h1>
        </div>
        <div className="alert alert-error" role="alert">
          <strong>Gagal memuat data:</strong> {error}
        </div>
      </div>
    );
  }

  if (!portfolio) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Risiko Portofolio</h1>
        </div>
        <div className="empty-state">Data portofolio belum tersedia.</div>
      </div>
    );
  }

  const entries = portfolio.entries ?? [];
  const positions = portfolio.positions ?? [];
  const totalCostBasis = positions.reduce((total, pos) => total + (pos.cost_basis ?? 0), 0);
  const allQuotesAvailable = positions.length > 0 && positions.every((pos) => {
    const quote = portfolio.quotes?.[pos.ticker];
    return quote?.ok && quote.freshness_status !== "stale" && typeof quote.price === "number" && Number.isFinite(quote.price);
  });
  const totalLastValue = allQuotesAvailable
    ? positions.reduce((total, pos) => total + (portfolio.quotes?.[pos.ticker]?.price ?? 0) * pos.shares, 0)
    : null;
  const totalUnrealized = totalLastValue === null ? null : totalLastValue - totalCostBasis;

  // Summary stats
  const gateCounts = (() => {
    if (!signalsData?.signals) return { lolos: 0, waspada: 0, diblokir: 0 };
    const signals = signalsData.signals;
    return {
      lolos: signals.filter((s) => s.gate_status === "lolos").length,
      waspada: signals.filter((s) => s.gate_status === "waspada").length,
      diblokir: signals.filter((s) => s.gate_status === "diblokir").length,
    };
  })();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Risiko Portofolio</h1>
          <p>Ringkasan risiko dan posisi portofolio</p>
        </div>
      </div>

      {/* Portofolio summary */}
      <div className="kpi-strip">
        <div className="kpi-item">
          <div className="kpi-label">Jumlah Emiten</div>
          <div className="kpi-value mono">{fmtNum(entries.length, 0)}</div>
        </div>
        <div className="kpi-item">
          <div className="kpi-label">Modal Tercatat</div>
          <div className="kpi-value mono">{fmtIdr(totalCostBasis)}</div>
        </div>
        <div className="kpi-item">
          <div className="kpi-label">Nilai Harga Terakhir</div>
          <div className="kpi-value mono">{totalLastValue !== null ? fmtIdr(totalLastValue) : "Belum lengkap"}</div>
        </div>
        <div className="kpi-item">
          <div className="kpi-label">P&L Belum Realisasi</div>
          <div className={`kpi-value mono ${totalUnrealized === null ? "" : totalUnrealized >= 0 ? "pos" : "neg"}`}>
            {totalUnrealized === null ? "—" : `${totalUnrealized >= 0 ? "+" : "−"}${fmtIdr(Math.abs(totalUnrealized))}`}
          </div>
        </div>
      </div>

      {/* Gate summary */}
      {signalsData && (
        <div className="kpi-strip">
          <div className="kpi-item">
            <div className="kpi-label">Lolos</div>
            <div className="kpi-value mono">{fmtNum(gateCounts.lolos)}</div>
          </div>
          <div className="kpi-item">
            <div className="kpi-label">Waspada</div>
            <div className="kpi-value mono warn-text">{fmtNum(gateCounts.waspada)}</div>
          </div>
          <div className="kpi-item">
            <div className="kpi-label">Diblokir</div>
            <div className="kpi-value mono neg">{fmtNum(gateCounts.diblokir)}</div>
          </div>
        </div>
      )}

      {/* Manual Portfolio */}
      <Portfolio />

      {/* Signals by gate */}
      {signalsData && (
        <section className="panel" aria-label="Sinyal per Gate">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Sinyal per Gate</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "100px", render: (v, row) => (
                  <div className="flex items-center gap-1">
                    <span className="mono font-semibold">{v}</span>
                    {row.is_bank === 1 && <Badge kind="neutral" label="Bank" className="text-[0.65em]" />}
                  </div>
                )},
                { key: "gate_status", label: "Gate", align: "center", render: (v) => <Badge kind={v as any} label={v} /> },
                { key: "decision", label: "Keputusan", align: "center", render: (v) => <Badge kind={v as any} label={v} /> },
                { key: "pred_return_pct", label: "Prediksi %", align: "right", render: (v) => fmtNum(v as number, 2) + "%" },
                { key: "vol_zscore_20", label: "Z-vol", align: "right", render: (v) => fmtNum(v as number, 2) + "σ" },
              ]}
              data={signalsData.signals}
              rowKey="ticker"
            />
          </div>
        </section>
      )}
    </div>
  );
};