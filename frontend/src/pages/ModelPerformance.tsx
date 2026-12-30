import React from "react";
import { useApp, api } from "../app-context";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { fmtNum, fmtSigned, fmtIdr } from "../api";
import { EmptyPanel, ErrorPanel, LoadingPanel, useApiData } from "./shared";
import { getBootstrapSummary } from "../model-performance-format";

export const ModelPerformance: React.FC = () => {
  const { latest_run } = useApp().meta ?? {};
  const { data: performance, loading, error, reload } = useApiData(
    () => api.getModelPerformance(),
    [],
  );

  if (error) {
    return <ErrorPanel message={error} onRetry={reload} />;
  }

  if (!performance) {
    return loading
      ? <LoadingPanel label="Memuat evaluasi model…" />
      : <EmptyPanel>Data performa model belum tersedia.</EmptyPanel>;
  }

  const { runs: runsData, artifacts, residual_stats, calibration_points, bootstrap, provenance } = performance;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Performa Model</h1>
          <p>Evaluasi model XGBoost + Conformal Prediction</p>
        </div>
      </div>

      {/* Latest run info */}
      {latest_run && (
        <div className="inline-note" style={{ marginBottom: 16 }}>
          <strong>Run Terbaru:</strong> {latest_run.run_id} | Horizon: {latest_run.horizon_days}H | Alpha: {fmtNum(latest_run.alpha, 2)}
        </div>
      )}

      {/* Runs list */}
      <section className="panel" aria-label="Runs Model">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">Runs Model</h3>
          </div>
        </div>
        <div className="panel-body">
          <Table
            columns={[
              { key: "run_id", label: "Run ID" },
              { key: "horizon_days", label: "Horizon", align: "center" },
              { key: "alpha", label: "Alpha", align: "center" },
              { key: "status", label: "Status", align: "center" },
              { key: "total_oos_preds", label: "Prediksi OOS", align: "center" },
            ]}
            data={runsData}
            rowKey="run_id"
          />
        </div>
      </section>

      {/* Residual Statistics */}
      {residual_stats && residual_stats.length > 0 && (
        <section className="panel" aria-label="Residual Statistics">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Residual Statistics</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "run_id", label: "Run", align: "center" },
                { key: "count", label: "Sampel", align: "center" },
                { key: "mean_abs_err_pct", label: "MAE %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "max_abs_err_pct", label: "Max AE %", align: "right", render: (v) => fmtNum(v as number, 1) },
              ]}
              data={residual_stats}
              rowKey="run_id"
            />
          </div>
        </section>
      )}

      {/* Calibration Points */}
      {calibration_points && calibration_points.length > 0 && (
        <section className="panel" aria-label="Calibration Points">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Calibration Points (1 − α)</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "alpha", label: "Alpha", align: "center" },
                { key: "target_pct", label: "Target CP %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "split_cp_pct", label: "Split CP %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "sliding_cp_pct", label: "Sliding CP %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "mean_width_pct", label: "Lebar Mean %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "q_hat_pct", label: "Q-hat %", align: "right", render: (v) => fmtNum(v as number, 1) },
              ]}
              data={calibration_points}
              rowKey="alpha"
            />
          </div>
        </section>
      )}

      {/* Bootstrap Comparisons */}
      {bootstrap && (
        <section className="panel" aria-label="Bootstrap Comparisons">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Bootstrap Comparisons</h3>
              <p className="panel-sub">Moving Block Bootstrap dengan Holm-Bonferroni</p>
            </div>
          </div>
          <div className="panel-body">
            {(() => {
              const summary = getBootstrapSummary(bootstrap);
              return (
                <>
                  <p>{summary.summary}</p>
                  {summary.note && <p className="muted">{summary.note}</p>}
                </>
              );
            })()}
          </div>
        </section>
      )}

      {/* Artifacts */}
      {artifacts && artifacts.total > 0 && (
        <section className="panel" aria-label="Artifacts">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Artifacts</h3>
              <p className="panel-sub">Total: {artifacts.total}, Missing: {artifacts.missing_files}</p>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "run_id", label: "Run", align: "center" },
                { key: "count", label: "Jumlah", align: "center" },
                { key: "missing_files", label: "Missing", align: "center" },
              ]}
              data={artifacts.by_run}
              rowKey="run_id"
            />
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
            <p><strong>Sumber:</strong> {provenance.source}</p>
            <p><strong>Catatan:</strong> {provenance.note ?? "—"}</p>
          </div>
        </section>
      )}
    </div>
  );
};