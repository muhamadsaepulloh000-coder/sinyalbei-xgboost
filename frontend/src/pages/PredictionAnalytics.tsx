import React, { useEffect, useState } from "react";
import { useApp, api } from "../app-context";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { fmtNum, fmtSigned, fmtIdr } from "../api";
import { AnomalyDailyChart } from "../components/AnomalyDailyChart";

export const PredictionAnalytics: React.FC = () => {
  const { selectedTicker, signalsData, zBlock, setZBlock, ifBlock, setIfBlock, alpha, setAlpha, showToast, navigate } = useApp();
  const [calibration, setCalibration] = useState<any>(null);
  const [anomalies, setAnomalies] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setCalibration(null);
    setAnomalies(null);

    (async () => {
      try {
        const [cal, anon] = await Promise.all([
          api.getCalibration(),
          api.getAnomalies(zBlock, ifBlock),
        ]);
        if (!alive) return;
        setCalibration(cal);
        setAnomalies(anon);
        setLoading(false);
      } catch (err) {
        if (!alive) return;
        setError("Gagal memuat prediksi analitik.");
        setLoading(false);
      }
    })();

    return () => { alive = false; };
  }, [zBlock, ifBlock, alpha]);

  if (loading) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Analitik Prediksi</h1>
        </div>
        <div className="panel">
          <div className="panel-body loading-state" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" /> Memuat prediksi analitik…
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Analitik Prediksi</h1>
        </div>
        <div className="alert alert-error" role="alert">
          <strong>Gagal memuat data:</strong> {error}
        </div>
      </div>
    );
  }

  if (!calibration && !anomalies) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Analitik Prediksi</h1>
        </div>
        <div className="empty-state">Data prediksi analitik belum tersedia.</div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Analitik Prediksi</h1>
          <p>Diagnostik kalibrasi Conformal Prediction dan monitor anomali volume</p>
        </div>
      </div>

      {/* Calibration Section */}
      {calibration && (
        <section className="panel" aria-label="Diagnostik kalibrasi Conformal Prediction" id="calibration-section">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Diagnostik kalibrasi Conformal Prediction</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="form-grid">
              <div className="field">
                <label className="form-label">Tingkat signifikansi alpha</label>
                <select
                  className="select"
                  value={alpha.toFixed(2)}
                  aria-label="Pilih tingkat signifikansi alpha Conformal Prediction"
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setAlpha(val);
                    showToast(`Alpha diubah menjadi ${val} · ${Math.round((1 - val) * 100)}%.`);
                  }}
                >
                  <option value="0.05">0.05 · 95%</option>
                  <option value="0.10">0.10 · 90%</option>
                  <option value="0.15">0.15 · 85%</option>
                  <option value="0.20">0.20 · 80%</option>
                </select>
              </div>
            </div>
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">Cakupan Conformal (1 − α)</div>
                <div className="kpi-value mono">{fmtNum(calibration.summary?.empirical_coverage_sliding_pct ?? 0, 1)}%</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Lebar Interval CP</div>
                <div className="kpi-value mono">{fmtNum(calibration.summary?.mean_width_pct ?? 0, 2)}%</div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Anomaly Section */}
      {anomalies && (
        <section className="panel" aria-label="Monitor dan simulasi filter anomali volume" id="anomaly-section">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Monitor dan simulasi filter anomali volume</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="form-grid">
              <div className="field">
                <label className="form-label">Ambang Blokir Z-score</label>
                <div className="input-with-unit">
                  <input
                    id="slider-z-block"
                    type="range"
                    min="1.5"
                    max="4.0"
                    step="0.1"
                    value={zBlock}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setZBlock(val);
                    }}
                  />
                  <span className="mono text-xs font-semibold range-value">{fmtNum(zBlock, 1)}σ</span>
                </div>
              </div>
              <div className="field">
                <label className="form-label">Ambang Isolation Forest</label>
                <div className="input-with-unit">
                  <input
                    id="slider-if-block"
                    type="range"
                    min="0.40"
                    max="0.90"
                    step="0.05"
                    value={ifBlock}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setIfBlock(val);
                    }}
                  />
                  <span className="mono text-xs font-semibold range-value">{fmtNum(ifBlock, 2)}</span>
                </div>
              </div>
            </div>

            {/* Anomaly Impact Summary */}
            <div className="inline-note">
              <strong>Anomali Impact Summary:</strong> {formatImpactSummary(zBlock, ifBlock, anomalies?.events ?? [])}
            </div>
            <div className="mb-3">
              <h4 className="section-title">Anomali terdeteksi per tanggal</h4>
              <AnomalyDailyChart events={anomalies.events} />
            </div>

            {/* Default button */}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setZBlock(2.0);
                setIfBlock(0.65);
                showToast("Diperbaiki ke default: zBlock=2.0, ifBlock=0.65");
              }}
            >
              Kembalikan default
            </button>
          </div>
        </section>
      )}

      {/* Events Table */}
      {anomalies && anomalies.events && anomalies.events.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Event Terfilter</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "120px" },
                { key: "vol_zscore_20", label: "Z-vol", align: "right", render: (v) => fmtNum(v as number, 2) + "σ" },
                { key: "change_pct", label: "1H Change", align: "right", render: (v) => fmtSigned(v as number, 2) + "%" },
                { key: "anomaly_type", label: "Tipe Anomali", width: "150px" },
                { key: "rationale", label: "Alasan", width: "300px" },
              ]}
              data={anomalies.events.slice(0, 20)}
              rowKey="ticker"
            />
          </div>
        </section>
      )}

      {/* Baseline Comparison */}
      {calibration && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Baseline Comparison</h3>
            </div>
          </div>
          <div className="panel-body">
            <p className="prose">
              Baseline deterministik dari OOS signal_history latest run. 
              Models: naive, xgb_only, xgb_cp, xgb_vol, xgb_cp_vol.
            </p>
          </div>
        </section>
      )}
    </div>
  );
};

function formatImpactSummary(zBlock: number, ifBlock: number, events: any[]): string {
  const filtered = events.filter((e: any) => e.vol_zscore_20 >= zBlock || e.iforest_score >= ifBlock);
  const total = events.length;
  const filteredCount = filtered.length;
  return `${fmtNum(filteredCount, 0)} dari ${fmtNum(total, 0)} event terfilter (zBlock: ${fmtNum(zBlock, 1)}σ, ifBlock: ${fmtNum(ifBlock, 2)})`;
}