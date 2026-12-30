import React from "react";
import { Info, Lightbulb } from "lucide-react";
import { fmtCompact, fmtNum, fmtPrice, fmtShortDate, fmtSigned } from "../../api";
import type { HistoryInsights } from "../../types";

interface InsightRow {
  key: string;
  label: string;
  value: string;
  title: string;
  tone?: string;
  dividerBefore?: boolean;
}

export const MarketInsights: React.FC<{ insights: HistoryInsights }> = ({ insights }) => {
  const rows: InsightRow[] = [
    {
      key: "highest_close",
      label: "Highest Close",
      value: insights.highest_close === null ? "—" : fmtPrice(insights.highest_close),
      title: insights.highest_close_date
        ? `Harga penutupan tertinggi pada ${fmtShortDate(insights.highest_close_date)}`
        : "Harga penutupan tertinggi dalam rentang terpilih",
    },
    {
      key: "lowest_close",
      label: "Lowest Close",
      value: insights.lowest_close === null ? "—" : fmtPrice(insights.lowest_close),
      title: insights.lowest_close_date
        ? `Harga penutupan terendah pada ${fmtShortDate(insights.lowest_close_date)}`
        : "Harga penutupan terendah dalam rentang terpilih",
    },
    {
      key: "average_close",
      label: "Average Close",
      value: insights.average_close === null ? "—" : fmtPrice(insights.average_close),
      title: "Rata-rata harga penutupan seluruh hari bursa dalam rentang terpilih",
    },
    {
      key: "highest_volume",
      label: "Highest Volume",
      value: insights.highest_volume === null ? "—" : fmtCompact(insights.highest_volume),
      title: insights.highest_volume_date
        ? `Volume tertinggi ${insights.highest_volume?.toLocaleString("id-ID")} lembar pada ${fmtShortDate(insights.highest_volume_date)}`
        : "Volume transaksi tertinggi dalam rentang",
      dividerBefore: true,
    },
    {
      key: "average_volume",
      label: "Average Volume",
      value: insights.average_volume === null ? "—" : fmtCompact(insights.average_volume),
      title: insights.average_volume
        ? `Rata-rata ${Math.round(insights.average_volume).toLocaleString("id-ID")} lembar per hari bursa`
        : "Rata-rata volume transaksi per hari bursa",
    },
    {
      key: "trading_days",
      label: "Total Trading Days",
      value: insights.total_trading_days.toLocaleString("id-ID"),
      title: "Jumlah hari bursa dengan data dalam rentang terpilih",
      dividerBefore: true,
    },
    {
      key: "period_return",
      label: "Period Return",
      value:
        insights.period_return_pct === null
          ? "—"
          : fmtSigned(insights.period_return_pct, 2, "%"),
      title: "Return kumulatif dari penutupan pertama ke penutupan terakhir pada rentang ini",
      tone:
        insights.period_return_pct === null
          ? "neutral"
          : insights.period_return_pct > 0
            ? "pos"
            : insights.period_return_pct < 0
              ? "neg"
              : "neutral",
    },
    {
      key: "volatility",
      label: "Volatility (Annual)",
      value:
        insights.volatility_annual_pct === null
          ? "—"
          : `${fmtNum(insights.volatility_annual_pct, 2)}%`,
      title: "Simpangan baku return harian yang dianualisasi (× √252 hari bursa)",
    },
  ];

  return (
    <section className="panel ss-side-card" aria-label="Market Insights">
      <div className="ss-side-card-head">
        <div className="ss-side-card-title">
          <span className="ss-side-icon is-amber" aria-hidden="true">
            <Lightbulb size={15} />
          </span>
          <h3>Market Insights</h3>
        </div>
        <span
          className="ss-info-icon"
          title="Dihitung langsung dari bar data historis pada rentang yang sedang dipilih"
          aria-label="Dihitung langsung dari data historis aktif"
        >
          <Info size={14} />
        </span>
      </div>

      <div className="ss-side-rows">
        {rows.map((row) => (
          <React.Fragment key={row.key}>
            {row.dividerBefore && <div className="ss-side-divider" aria-hidden="true" />}
            <div className="ss-side-row" title={row.title}>
              <span className="ss-side-label">{row.label}</span>
              <strong className={`ss-side-value mono ${row.tone ?? ""}`}>{row.value}</strong>
            </div>
          </React.Fragment>
        ))}
      </div>
    </section>
  );
};
