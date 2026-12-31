import React, { useEffect, useState } from "react";
import { useApp } from "../app-context";
import { api, fmtNum, fmtIdr, fmtSigned } from "../api";
import { Table } from "../components/Table";
import { CompanyLogo } from "../components/CompanyLogo";
import { DataStatusBanner } from "../features/data-status/DataStatusBanner";
import {
  beginResourceRequest,
  failResourceRequest,
  initialResourceState,
  succeedResourceRequest,
} from "../resource-state";
import type { ResourceState } from "../resource-state";
import type { MarketOverviewResponse } from "../types";
import { getMarketChangeClassName } from "../market-overview-format";

export const MarketOverview: React.FC = () => {
  const { meta } = useApp();
  const [overviewState, setOverviewState] = useState<ResourceState<MarketOverviewResponse>>(
    () => initialResourceState<MarketOverviewResponse>(),
  );
  const [retryCount, setRetryCount] = useState(0);
  const overview = overviewState.data;

  useEffect(() => {
    let alive = true;
    setOverviewState((current) => beginResourceRequest(current));

    (async () => {
      try {
        const o = await api.getMarketOverview(50);
        if (!alive) return;
        setOverviewState((current) => succeedResourceRequest(current, o));
      } catch {
        if (!alive) return;
        setOverviewState((current) =>
          failResourceRequest(current, "Overview pasar tidak dapat dimuat. Periksa koneksi API lalu coba lagi."),
        );
      }
    })();

    return () => { alive = false; };
  }, [retryCount]);

  if (overviewState.loading && !overview) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Ringkasan Pasar</h1>
        </div>
        <div className="panel">
          <div className="panel-body loading-state" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" /> Memuat overview pasar…
          </div>
        </div>
      </div>
    );
  }

  if (overviewState.error && !overview) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Ringkasan Pasar</h1>
        </div>
        <div className="alert alert-error" role="alert">
          <span>{overviewState.error}</span>
          <button type="button" className="btn btn-sm" onClick={() => setRetryCount((value) => value + 1)}>
            Coba lagi
          </button>
        </div>
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Ringkasan Pasar</h1>
        </div>
        <div className="empty-state">Data overview pasar belum tersedia.</div>
      </div>
    );
  }

  const { as_of_date, universe, ihsg, top_gainers, top_losers, most_active, sectors, signals_summary } = overview;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Ringkasan Pasar</h1>
          <p>{as_of_date ? `Data perdagangan ${as_of_date}` : "Tanggal data perdagangan belum tersedia"}</p>
        </div>
      </div>

      <DataStatusBanner meta={meta} />

      {overviewState.error && (
        <div className="alert alert-warn mb-3" role="status">
          Pembaruan overview gagal. Data terakhir yang berhasil dimuat tetap ditampilkan.
          <button type="button" className="btn btn-sm" onClick={() => setRetryCount((value) => value + 1)}>
            Coba lagi
          </button>
        </div>
      )}

      {/* IHSG */}
      {ihsg && (
        <div className="panel mb-4">
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">IHSG</div>
                <div className="kpi-value mono">{fmtNum(ihsg.close, 2)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Perubahan</div>
                <div className={`kpi-value mono ${ihsg.change_pct >= 0 ? "pos" : "neg"}`}>
                  {fmtSigned(ihsg.change_pct, 2, "%")} · {ihsg.date}
                </div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Universum</div>
                <div className="kpi-value mono">
                  Total {universe.total} · Naik {universe.advancers} · Turun {universe.decliners} · Netral {universe.unchanged}
                </div>
                {universe.no_previous_bar > 0 && (
                  <span className="field-hint">{universe.no_previous_bar} tanpa bar pembanding sebelumnya</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="split-grid">

        {/* Top Gainers */}
        <section className="panel" aria-label="Saham Naik Teratas">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Saham Naik Teratas</h3>
              <p className="panel-sub">{top_gainers.length} saham dengan perubahan positif</p>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "140px", render: (v, row) => (
                  <span className="ticker-with-logo">
                    <CompanyLogo ticker={String(v)} name={(row as { company_name?: string }).company_name} size={22} />
                    <span className="mono">{String(v)}</span>
                  </span>
                ) },
                { key: "change_pct", label: "Perubahan 1 hari", align: "right", render: (v) => {
                  const value = v as number;
                  return <span className={getMarketChangeClassName(value)}>{fmtSigned(value, 2)}%</span>;
                } },
                { key: "close", label: "Harga", align: "right", render: (v) => fmtIdr(v as number) },
              ]}
              data={top_gainers.slice(0, 10)}
              rowKey="ticker"
            />
          </div>
        </section>

        {/* Top Losers */}
        <section className="panel" aria-label="Saham Turun Teratas">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Saham Turun Teratas</h3>
              <p className="panel-sub">{top_losers.length} saham dengan perubahan negatif</p>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "140px", render: (v, row) => (
                  <span className="ticker-with-logo">
                    <CompanyLogo ticker={String(v)} name={(row as { company_name?: string }).company_name} size={22} />
                    <span className="mono">{String(v)}</span>
                  </span>
                ) },
                { key: "change_pct", label: "Perubahan 1 hari", align: "right", render: (v) => {
                  const value = v as number;
                  return <span className={getMarketChangeClassName(value)}>{fmtSigned(value, 2)}%</span>;
                } },
                { key: "close", label: "Harga", align: "right", render: (v) => fmtIdr(v as number) },
              ]}
              data={top_losers.slice(0, 10)}
              rowKey="ticker"
            />
          </div>
        </section>

      </div>

      <div className="split-grid">

        {/* Most Active */}
        <section className="panel" aria-label="Saham Aktif Terbanyak">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Saham Aktif Terbanyak</h3>
              <p className="panel-sub">{most_active.length} saham dengan volume tertinggi</p>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "140px", render: (v, row) => (
                  <span className="ticker-with-logo">
                    <CompanyLogo ticker={String(v)} name={(row as { company_name?: string }).company_name} size={22} />
                    <span className="mono">{String(v)}</span>
                  </span>
                ) },
                { key: "volume", label: "Volume (lembar)", align: "right", render: (v) => fmtNum(v as number, 0) },
                { key: "change_pct", label: "Perubahan 1 hari", align: "right", render: (v) => {
                  const value = v as number;
                  return <span className={getMarketChangeClassName(value)}>{fmtSigned(value, 2)}%</span>;
                } },
              ]}
              data={most_active.slice(0, 10)}
              rowKey="ticker"
            />
          </div>
        </section>

        {/* Sectors */}
        <section className="panel" aria-label="Breadth by Sector">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Breadth by Sector</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "sector", label: "Sektor" },
                { key: "count", label: "Emiten", align: "right", render: (v) => fmtNum(v as number, 0) },
                { key: "advancers", label: "Naik", align: "right", render: (v) => fmtNum(v as number, 0) },
                { key: "decliners", label: "Turun", align: "right", render: (v) => fmtNum(v as number, 0) },
                { key: "avg_change_pct", label: "Rata-rata 1H", align: "right", render: (v) => {
                  const value = v as number;
                  return <span className={getMarketChangeClassName(value)}>{fmtSigned(value, 2, "%")}</span>;
                } },
              ]}
              data={sectors}
              rowKey="sector"
            />
          </div>
        </section>

      </div>

      {/* Signals Summary */}
      {signals_summary && (
        <section className="panel" aria-label="Summary Sinyal">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Summary Sinyal</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">Lolos</div>
                <div className="kpi-value mono">{fmtNum(signals_summary.gate_counts.lolos ?? 0, 0)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Waspada</div>
                <div className="kpi-value mono">{fmtNum(signals_summary.gate_counts.waspada ?? 0, 0)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Diblokir</div>
                <div className="kpi-value mono">{fmtNum(signals_summary.gate_counts.diblokir ?? 0, 0)}</div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};