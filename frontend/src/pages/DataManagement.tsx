import React from "react";
import { api } from "../app-context";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { fmtNum, fmtIdr, fmtSigned, fmtDateTime, fmtShortDate } from "../api";
import { EmptyPanel, ErrorPanel, LoadingPanel, useApiData } from "./shared";

export const DataManagement: React.FC = () => {
  const { data: dm, loading, error, reload } = useApiData(() => api.getDataManagement(), []);

  if (error) {
    return <ErrorPanel message={error} onRetry={reload} />;
  }

  if (!dm) {
    return loading
      ? <LoadingPanel label="Memuat kualitas dan provenance data…" />
      : <EmptyPanel>Data management belum tersedia.</EmptyPanel>;
  }

  const { overview, quality, invalid_quality, tickers, stale_tickers, survivorship_audit, jobs, enrichment, provenance } = dm;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Manajemen Data</h1>
          <p>Overview kualitas data, ketinggalan waktu, dan survivorship</p>
        </div>
      </div>

      {/* Overview */}
      {overview && (
        <section className="panel" aria-label="Data Overview">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Data Overview</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">Total Issuers</div>
                <div className="kpi-value mono">{fmtNum(overview.total_issuers)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Issuers Synced</div>
                <div className="kpi-value mono">{fmtNum(overview.synced_issuers)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Unsynced</div>
                <div className="kpi-value mono">{fmtNum(overview.unsynced_issuers.length)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Total OHLCV Bars</div>
                <div className="kpi-value mono">{fmtNum(overview.total_ohlcv_bars)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Tickers dengan OHLCV</div>
                <div className="kpi-value mono">{fmtNum(overview.tickers_with_ohlcv)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Freshness Status</div>
                <div className="kpi-value mono">{overview.freshness_status}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Menit Ketinggalan</div>
                <div className="kpi-value mono">{fmtNum(overview.stale_minutes ?? 0)}</div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Quality Summary */}
      {quality && (
        <section className="panel" aria-label="Quality Summary">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Quality Summary</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">Total Checks</div>
                <div className="kpi-value mono">{fmtNum(quality.total_checks)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Valid</div>
                <div className="kpi-value mono">{fmtNum(quality.valid_checks)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Outliers</div>
                <div className="kpi-value mono neg">{fmtNum(quality.total_outliers)}</div>
              </div>
            </div>
            <p className="field-hint">Terakhir diperiksa: {quality.last_checked_at || "—"}</p>
          </div>
        </section>
      )}

      {/* Invalid Tickers */}
      {invalid_quality && invalid_quality.length > 0 && (
        <section className="panel" aria-label="Invalid Tickers">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Ticker Invalid Quality</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "120px" },
                { key: "reasons", label: "Alasan", width: "300px", render: (v) => Array.isArray(v) && v.length ? v.join(", ") : "—" },
                { key: "missing_bars", label: "Missing Bars", align: "center", render: (v) => fmtNum(v as number) },
                { key: "outliers", label: "Outliers", align: "center", render: (v) => fmtNum(v as number) },
                { key: "duplicate_dates", label: "Duplicate Dates", align: "center", render: (v) => fmtNum(v as number) },
              ]}
              data={invalid_quality}
              rowKey="ticker"
            />
          </div>
        </section>
      )}

      {/* Stale Tickers */}
      {stale_tickers && stale_tickers.length > 0 && (
        <section className="panel" aria-label="Stale Tickers">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Ticker Ketinggalan Waktu</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "120px" },
                { key: "trading_status", label: "Status Trading", width: "150px" },
                { key: "last_date", label: "Last Date", width: "120px", render: (v) => v ? fmtShortDate(v) : "—" },
                { key: "row_count", label: "Row Count", align: "center", render: (v) => fmtNum(v as number) },
              ]}
              data={stale_tickers}
              rowKey="ticker"
            />
          </div>
        </section>
      )}

      {/* Survivorship Audit */}
      {survivorship_audit && survivorship_audit.length > 0 && (
        <section className="panel" aria-label="Survivorship Audit">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Survivorship Audit</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "120px" },
                { key: "company_name", label: "Perusahaan", width: "200px" },
                { key: "trading_status", label: "Status Trading", width: "100px" },
                { key: "is_lq45", label: "LQ45", align: "center", render: (v) => fmtNum(v as number) },
                { key: "row_count", label: "Row Count", align: "center", render: (v) => fmtNum(v as number) },
                { key: "last_date", label: "Last Date", width: "120px", render: (v) => v ? fmtShortDate(v) : "—" },
              ]}
              data={survivorship_audit}
              rowKey="ticker"
            />
          </div>
        </section>
      )}

      {/* Jobs / Pipeline */}
      {jobs && jobs.length > 0 && (
        <section className="panel" aria-label="Jobs / Pipeline">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Jobs / Pipeline</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "job_id", label: "Job ID", width: "120px" },
                { key: "kind", label: "Jenis", width: "100px" },
                { key: "status", label: "Status", align: "center", render: (v) => (v ?? "—") },
                { key: "progress", label: "Progress", align: "right", render: (v) => fmtNum(v as number, 1) + "%" },
                { key: "total", label: "Total", align: "center", render: (v) => fmtNum(v as number) },
                { key: "recent_jobs", label: "Recent", width: "200px", render: (v) => String(v?.message ?? "—").slice(0, 50) },
              ]}
              data={jobs}
              rowKey="job_id"
            />
          </div>
        </section>
      )}

      {/* Enrichment */}
      {enrichment && (
        <section className="panel" aria-label="Enrichment">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Enrichment</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">Market Events</div>
                <div className="kpi-value mono">{fmtNum(enrichment.market_events)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">News Items</div>
                <div className="kpi-value mono">{fmtNum(enrichment.news_items)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Fundamental Snapshots</div>
                <div className="kpi-value mono">{fmtNum(enrichment.fundamental_snapshots)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">News Sentiment Scores</div>
                <div className="kpi-value mono">{fmtNum(enrichment.news_sentiment_scores)}</div>
              </div>
            </div>
            <p className="field-hint">{enrichment.note}</p>
            <p className="field-hint">Live feed configured: {enrichment.live_feed_configured ? "Ya" : "Tidak"}</p>
          </div>
        </section>
      )}

      {/* Provenance */}
      {provenance && (
        <section className="panel" aria-label="Provenance">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Provenance</h3>
            </div>
          </div>
          <div className="panel-body">
            <p><strong>Sumber:</strong> {provenance.source ?? "Belum tercatat"}</p>
            <p><strong>License Method:</strong> {provenance.quality_method}</p>
          </div>
        </section>
      )}
    </div>
  );
};