import React from "react";
import { api } from "../app-context";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { fmtNum, fmtIdr, fmtDateTime, fmtShortDate } from "../api";
import { EmptyPanel, ErrorPanel, LoadingPanel, useApiData } from "./shared";

export const SystemMonitoring: React.FC = () => {
  const { data: monitoring, loading, error, reload } = useApiData(
    () => api.getMonitoring(),
    [],
  );

  if (error) {
    return <ErrorPanel message={error} onRetry={reload} />;
  }

  if (!monitoring) {
    return loading
      ? <LoadingPanel label="Memuat monitoring sistem…" />
      : <EmptyPanel>Data monitoring belum tersedia.</EmptyPanel>;
  }

  const { time, database, freshness, pipeline, observability: obs, latest_run, drift, coverage } = monitoring;
  const progressPct = pipeline?.task_state && pipeline.task_state.total > 0
    ? Math.min(100, Math.round((pipeline.task_state.progress / pipeline.task_state.total) * 100))
    : 0;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Monitoring Sistem</h1>
          <p>Waktu: {fmtDateTime(time)}</p>
        </div>
      </div>

      {database && (
        <section className="panel" aria-label="Database Status">
          <div className="panel-head"><div><h3 className="panel-title">Status Database</h3></div></div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item"><div className="kpi-label">Path</div><div className="kpi-value mono">{database.path_name}</div></div>
              <div className="kpi-item"><div className="kpi-label">Ukuran</div><div className="kpi-value mono">{fmtIdr(database.size_bytes)}</div></div>
              <div className="kpi-item"><div className="kpi-label">Integrity</div><div className={`kpi-value mono ${database.integrity === "ok" ? "" : "neg"}`}>{database.integrity}</div></div>
              <div className="kpi-item"><div className="kpi-label">FK Violations</div><div className="kpi-value mono">{database.foreign_key_violations}</div></div>
              <div className="kpi-item"><div className="kpi-label">Migration Version</div><div className="kpi-value mono">{database.migration_version}</div></div>
              <div className="kpi-item"><div className="kpi-label">Table Counts</div><div className="kpi-value mono">{Object.keys(database.table_counts).length} tables</div></div>
            </div>
          </div>
        </section>
      )}

      {freshness && (
        <section className="panel" aria-label="Freshness">
          <div className="panel-head"><div><h3 className="panel-title">Freshness</h3></div></div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item"><div className="kpi-label">Latest Trade Date</div><div className="kpi-value mono">{freshness.latest_trade_date || "—"}</div></div>
              <div className="kpi-item"><div className="kpi-label">Stale Menit</div><div className="kpi-value mono">{fmtNum(freshness.stale_minutes ?? 0)}</div></div>
              <div className="kpi-item"><div className="kpi-label">Status</div><div className={`kpi-value mono ${freshness.freshness_status === "fresh" ? "" : freshness.freshness_status === "stale" ? "neg" : "warn-text"}`}>{freshness.freshness_status}</div></div>
              <div className="kpi-item"><div className="kpi-label">Market Session</div><div className="kpi-value mono">{freshness.market_status?.session || "—"}</div></div>
              <div className="kpi-item"><div className="kpi-label">WIB Time</div><div className="kpi-value mono">{freshness.market_status?.wib_time || "—"}</div></div>
              <div className="kpi-item"><div className="kpi-label">Market Open</div><div className={`kpi-value mono ${freshness.market_status?.is_open === true ? "" : "neg"}`}>{freshness.market_status?.is_open ? "Buka" : "Tutup"}</div></div>
            </div>
          </div>
        </section>
      )}

      {pipeline && (
        <section className="panel" aria-label="Pipeline">
          <div className="panel-head"><div><h3 className="panel-title">Pipeline</h3></div></div>
          <div className="panel-body">
            <div className="flex items-center gap-3">
              {pipeline.task_state && (
                <strong>{pipeline.task_state.kind === "sync" ? "Sinkronisasi data" : "Pelatihan model"}</strong>
              )}
              {pipeline.task_state && (
                <span className="badge badge-waspada">aktif</span>
              )}
            </div>
            {pipeline.task_state && (
              <>
                <div className="progress-track" aria-label="Progres tugas">
                  <div className="progress-bar" style={{ width: `${progressPct}%` }} />
                </div>
                <p className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                  {pipeline.task_state.total > 0 ? `${pipeline.task_state.progress}/${pipeline.task_state.total}` : "menyiapkan..."}
                </p>
              </>
            )}
            {pipeline.recent_jobs && pipeline.recent_jobs.length > 0 && (
              <div className="inline-note">
                <strong>Recent Jobs:</strong>
                {pipeline.recent_jobs.slice(0, 5).map((job) => (
                  <div key={job.job_id}>{job.job_id}: {job.status ?? "idle"} — {job.progress ?? 0}% ({job.attempts ?? 0} attempts)</div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {obs && obs.audit_logs && obs.audit_logs.length > 0 && (
        <section className="panel" aria-label="Audit Logs">
          <div className="panel-head"><div><h3 className="panel-title">Audit Logs</h3></div></div>
          <div className="panel-body">
            <Table columns={[{ key: "action", label: "Aksi", width: "150px" }, { key: "actor", label: "Actor", width: "100px" }, { key: "resource", label: "Resource", width: "200px" }, { key: "outcome", label: "Outcome", width: "100px" }, { key: "created_at", label: "Waktu", width: "140px", render: (v) => fmtShortDate(v) }]} data={obs.audit_logs.slice(0, 20)} rowKey="action" />
          </div>
        </section>
      )}

      {drift && (
        <section className="panel" aria-label="Drift Detection">
          <div className="panel-head"><div><h3 className="panel-title">Drift Detection</h3></div></div>
          <div className="panel-body">
            {drift.summary && (
              <div className="kpi-strip">
                <div className="kpi-item"><div className="kpi-label">Events</div><div className="kpi-value mono">{fmtNum(drift.summary.events)}</div></div>
                <div className="kpi-item"><div className="kpi-label">Affected Tickers</div><div className="kpi-value mono">{fmtNum(drift.summary.tickers)}</div></div>
                <div className="kpi-item"><div className="kpi-label">First Date</div><div className="kpi-value mono">{drift.summary.first_date || "—"}</div></div>
                <div className="kpi-item"><div className="kpi-label">Last Date</div><div className="kpi-value mono">{drift.summary.last_date || "—"}</div></div>
              </div>
            )}
            {drift.recent_events.length > 0 && (
              <div className="inline-note">
                <strong>Recent Drift Events:</strong>
                {drift.recent_events.slice(0, 5).map((event) => (
                  <div key={event.event_date}>{event.event_date}: {event.old_mean} &rarr; {event.new_mean} ({event.window_len} hari)</div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {coverage && (
        <section className="panel" aria-label="Coverage">
          <div className="panel-head"><div><h3 className="panel-title">Coverage</h3></div></div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item"><div className="kpi-label">Target %</div><div className="kpi-value mono">{fmtNum(coverage.target_pct)}%</div></div>
              <div className="kpi-item"><div className="kpi-label">Rolling Coverage %</div><div className="kpi-value mono">{fmtNum(coverage.rolling_coverage_pct)}%</div></div>
              <div className="kpi-item"><div className="kpi-label">Calibration Gap pp</div><div className="kpi-value mono">{fmtNum(coverage.calibration_gap_pp)}</div></div>
              <div className="kpi-item"><div className="kpi-label">Sample Count</div><div className="kpi-value mono">{fmtNum(coverage.sample_count)}</div></div>
              <div className="kpi-item"><div className="kpi-label">Alarm Status</div><div className={`kpi-value mono ${coverage.alarm_status === "stabil" ? "" : coverage.alarm_status === "waspada" ? "warn-text" : "neg"}`}>{coverage.alarm_status}</div></div>
            </div>
          </div>
        </section>
      )}

      {latest_run && (
        <section className="panel" aria-label="Latest Run">
          <div className="panel-head"><div><h3 className="panel-title">Latest Run</h3></div></div>
          <div className="panel-body">
            <div className="inline-note">
              <strong>Run ID:</strong> {latest_run.run_id}<br />
              <strong>Horizon:</strong> {latest_run.horizon_days}H<br />
              <strong>Alpha:</strong> {fmtNum(latest_run.alpha, 2)}<br />
              <strong>Status:</strong> {latest_run.status}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};