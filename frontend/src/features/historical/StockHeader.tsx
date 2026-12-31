import React from "react";
import { AlertTriangle, CheckCircle2, CircleHelp, RefreshCw } from "lucide-react";
import { fmtCompact, fmtFullDate, fmtIdr, fmtPrice, fmtSigned } from "../../api";
import { CompanyLogo } from "../../components/CompanyLogo";
import type { HistoryQuote, StockHistoryResponse } from "../../types";

function displayTicker(history: StockHistoryResponse): string {
  return history.yahoo_symbol || `${history.ticker}.JK`;
}

function tickerBadgeLabel(ticker: string): string {
  const clean = ticker.replace(/\.JK$/i, "").toUpperCase();
  return clean.length > 3 ? clean.slice(1, 4) === "BCA" ? "BCA" : clean.slice(0, 3) : clean;
}

function changeTone(changePct: number | null): string {
  if (changePct === null || changePct === 0) return "neutral";
  return changePct > 0 ? "pos" : "neg";
}

interface StockHeaderProps {
  history: StockHistoryResponse;
  refreshing?: boolean;
  onRefresh?: () => void;
}

export const StockHeader: React.FC<StockHeaderProps> = ({ history, refreshing = false, onRefresh }) => {
  const quote = history.quote;
  const priceDelta =
    quote.price !== null && quote.prev_close !== null ? quote.price - quote.prev_close : null;
  const tone = changeTone(quote.change_pct);
  const status = history.quality.status;

  const statusIcon =
    status === "verified" ? (
      <span className="ss-verify-badge is-verified" title="Data terverifikasi oleh pemeriksaan kualitas">
        <CheckCircle2 size={16} aria-hidden="true" />
      </span>
    ) : status === "warning" ? (
      <span className="ss-verify-badge is-warning" title="Terdapat catatan kualitas data">
        <AlertTriangle size={16} aria-hidden="true" />
      </span>
    ) : (
      <span className="ss-verify-badge is-incomplete" title="Status kualitas belum lengkap">
        <CircleHelp size={16} aria-hidden="true" />
      </span>
    );

  const stats = [
    {
      label: "Previous Close",
      value: quote.prev_close === null ? "—" : fmtPrice(quote.prev_close),
    },
    {
      label: "Open",
      value: quote.open === null ? "—" : fmtPrice(quote.open),
    },
    {
      label: "Day High",
      value: quote.day_high === null ? "—" : fmtPrice(quote.day_high),
    },
    {
      label: "Day Low",
      value: quote.day_low === null ? "—" : fmtPrice(quote.day_low),
    },
    {
      label: "Volume",
      value: quote.volume === null ? "—" : fmtCompact(quote.volume),
      title: quote.volume === null ? undefined : `${fmtIdr(quote.volume)} lembar`,
    },
    {
      label: "Market Cap",
      value: "N/A",
      title: "Memerlukan data jumlah saham beredar resmi",
      muted: true,
    },
  ];

  return (
    <section className="ss-hero-card panel" aria-labelledby="sinyalbei-symbol">
      <div className="ss-hero-identity">
        <CompanyLogo ticker={history.ticker} name={history.company_name} size={58} loading="eager" />
        <div className="ss-company-copy">
          <div className="ss-ticker-row">
            <h1 id="sinyalbei-symbol" className="ss-ticker">
              {displayTicker(history)}
            </h1>
            {statusIcon}
          </div>
          <p className="ss-company-name">{history.company_name}</p>
          <p className="ss-company-meta">
            {history.exchange} <span aria-hidden="true">•</span> {history.currency}
            {history.sector ? (
              <>
                {" "}
                <span aria-hidden="true">•</span> {history.sector}
              </>
            ) : null}
          </p>
        </div>
      </div>

      <div className="ss-hero-price">
        <strong className="ss-price-main mono">
          {quote.price === null ? "—" : fmtPrice(quote.price)}
        </strong>
        <div className={`ss-price-delta-row mono ${tone}`}>
          <span aria-hidden="true">{tone === "pos" ? "▲" : tone === "neg" ? "▼" : "•"}</span>
          {priceDelta !== null && (
            <span>
              {priceDelta > 0 ? "+" : priceDelta < 0 ? "−" : ""}
              {fmtIdr(Math.abs(priceDelta))}
            </span>
          )}
          <span>
            ({quote.change_pct === null ? "—" : fmtSigned(quote.change_pct, 2, "%")})
          </span>
        </div>
        <span className="ss-price-updated">
          <span className={`ss-status-dot status-dot-${status}`} aria-hidden="true" />
          Last Update: {quote.as_of_date ? fmtFullDate(quote.as_of_date) : "Tidak tersedia"}
          {onRefresh && (
            <button
              type="button"
              className="ss-inline-refresh"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Muat ulang data historis"
              title="Muat ulang data"
            >
              <RefreshCw size={12} className={refreshing ? "spin" : undefined} aria-hidden="true" />
            </button>
          )}
        </span>
      </div>

      <div className="ss-hero-stats" aria-label="Statistik sesi perdagangan terakhir">
        {stats.map((stat) => (
          <div key={stat.label} className="ss-hero-stat" title={stat.title}>
            <span className="ss-hero-stat-label">{stat.label}</span>
            <strong className={`ss-hero-stat-value mono ${stat.muted ? "muted" : ""}`}>
              {stat.value}
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
};

export function quoteMetricValue(value: number | null, prefix = ""): string {
  if (value === null) return "—";
  return `${prefix}${fmtIdr(value)}`;
}

export function quoteMetricTone(value: number | null): string {
  return changeTone(value);
}

export type StockQuote = HistoryQuote;
