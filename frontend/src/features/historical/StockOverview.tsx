import React from "react";
import { ArrowDownRight, ArrowUpRight, BarChart3, ChevronRight, CircleDollarSign, Gauge, Minus } from "lucide-react";
import { fmtCompact, fmtIdr, fmtNum, fmtPrice, fmtSigned } from "../../api";
import type { HistoryQuote, HistoryQuality } from "../../types";

interface StockOverviewProps {
  quote: HistoryQuote;
  quality: HistoryQuality;
}

function TrendIcon({ value }: { value: number | null }) {
  if (value === null || value === 0) return <Minus size={14} aria-hidden="true" />;
  return value > 0 ? <ArrowUpRight size={14} aria-hidden="true" /> : <ArrowDownRight size={14} aria-hidden="true" />;
}

export const StockOverview: React.FC<StockOverviewProps> = ({ quote, quality }) => {
  const priceChange =
    quote.price !== null && quote.prev_close !== null ? quote.price - quote.prev_close : null;
  const changeTone =
    quote.change_pct === null || quote.change_pct === 0 ? "neutral" : quote.change_pct > 0 ? "pos" : "neg";

  const metrics = [
    {
      label: "Penutupan sebelumnya",
      value: quote.prev_close === null ? "—" : fmtPrice(quote.prev_close),
      note: "Sesi perdagangan sebelumnya",
      icon: <CircleDollarSign size={16} aria-hidden="true" />,
    },
    {
      label: "Buka",
      value: quote.open === null ? "—" : fmtPrice(quote.open),
      note: "Harga pembukaan sesi",
      icon: <Gauge size={16} aria-hidden="true" />,
    },
    {
      label: "Rentang hari",
      value:
        quote.day_low === null || quote.day_high === null
          ? "—"
          : `${fmtIdr(quote.day_low)} – ${fmtIdr(quote.day_high)}`,
      note: "Terendah ke tertinggi, IDR",
      icon: <BarChart3 size={16} aria-hidden="true" />,
    },
    {
      label: "Volume",
      value: quote.volume === null ? "—" : fmtCompact(quote.volume),
      note: quote.volume === null ? "Tidak tersedia" : `${fmtIdr(quote.volume)} lembar`,
      icon: <BarChart3 size={16} aria-hidden="true" />,
    },
    {
      label: "Kapitalisasi pasar",
      value: "Tidak tersedia",
      note: "Memerlukan data saham beredar resmi",
      icon: <CircleDollarSign size={16} aria-hidden="true" />,
      unavailable: true,
    },
  ];

  return (
    <section className="sinyalbei-overview panel" aria-labelledby="stock-overview-title">
      <div className="panel-head">
        <div>
          <h2 id="stock-overview-title" className="panel-title">Ringkasan sesi</h2>
          <p className="panel-sub">Kutipan terbaru dipisahkan dari rentang historis yang dipilih.</p>
        </div>
        <span className={`sinyalbei-change-summary ${changeTone}`}>
          <TrendIcon value={quote.change_pct} />
          {quote.change_pct === null ? "Perubahan tidak tersedia" : fmtSigned(quote.change_pct, 2, "%")}
          {priceChange !== null && <span> / Rp {fmtIdr(Math.abs(priceChange))}</span>}
        </span>
      </div>
      <div className="sinyalbei-overview-grid">
        {metrics.map((metric) => (
          <div key={metric.label} className={`sinyalbei-overview-item ${metric.unavailable ? "is-unavailable" : ""}`}>
            <span className="sinyalbei-overview-icon">{metric.icon}</span>
            <div className="sinyalbei-overview-copy">
              <span className="sinyalbei-overview-label">{metric.label}</span>
              <strong className="sinyalbei-overview-value">{metric.value}</strong>
              <span className="sinyalbei-overview-note">{metric.note}</span>
            </div>
            <ChevronRight size={14} className="sinyalbei-overview-chevron" aria-hidden="true" />
          </div>
        ))}
      </div>
      <div className="sinyalbei-overview-footnote">
        <span className={`quality-inline quality-${quality.status}`} aria-hidden="true" />
        Kutipan bersumber dari snapshot provider yang sama dengan respons historis.
      </div>
    </section>
  );
};
