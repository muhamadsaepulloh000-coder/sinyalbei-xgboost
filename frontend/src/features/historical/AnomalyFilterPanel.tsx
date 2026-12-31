import React from "react";
import { Activity, BarChart3 } from "lucide-react";
import { fmtShortDate } from "../../api";

export type AnomalyFilterMode = "all" | "anomalies";

interface AnomalyFilterPanelProps {
  threshold: number;
  onThresholdChange: (value: number) => void;
  mode: AnomalyFilterMode;
  onModeChange: (mode: AnomalyFilterMode) => void;
  totalBars: number;
  anomalyCount: number;
  latestAnomalyDate: string | null;
  windowBars: number;
}

const MIN_THRESHOLD = 1;
const MAX_THRESHOLD = 6;

export const AnomalyFilterPanel: React.FC<AnomalyFilterPanelProps> = ({
  threshold,
  onThresholdChange,
  mode,
  onModeChange,
  totalBars,
  anomalyCount,
  latestAnomalyDate,
  windowBars,
}) => {
  const sharePct = totalBars > 0 ? Math.round((anomalyCount / totalBars) * 100) : 0;

  const handleThresholdChange = (raw: string) => {
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, parsed));
    onThresholdChange(Math.round(clamped * 10) / 10);
  };

  return (
    <section className="panel ss-anomaly-panel" aria-labelledby="ss-anomaly-heading">
      <div className="panel-head">
        <div>
          <h3 className="panel-title" id="ss-anomaly-heading">
            <Activity size={15} aria-hidden="true" /> Filter Anomali Volume
          </h3>
          <p className="panel-sub">
            Z-score volume terhadap {windowBars} bar sebelumnya, dihitung dari data OHLCV tersimpan.
          </p>
        </div>
      </div>
      <div className="panel-body ss-anomaly-body">
        <div className="ss-anomaly-mode" role="group" aria-label="Mode tampilan bar">
          <button
            type="button"
            className={`ss-mode-btn ${mode === "all" ? "is-active" : ""}`}
            aria-pressed={mode === "all"}
            onClick={() => onModeChange("all")}
          >
            Semua bar
          </button>
          <button
            type="button"
            className={`ss-mode-btn ${mode === "anomalies" ? "is-active" : ""}`}
            aria-pressed={mode === "anomalies"}
            onClick={() => onModeChange("anomalies")}
          >
            <BarChart3 size={13} aria-hidden="true" /> Hanya anomali
          </button>
        </div>

        <label className="ss-anomaly-threshold">
          <span>Ambang |z|</span>
          <input
            type="number"
            className="input ss-anomaly-input"
            min={MIN_THRESHOLD}
            max={MAX_THRESHOLD}
            step={0.1}
            value={threshold}
            onChange={(event) => handleThresholdChange(event.target.value)}
            aria-describedby="ss-anomaly-summary"
          />
        </label>

        <p className="ss-anomaly-summary" id="ss-anomaly-summary">
          <strong className="mono">{anomalyCount.toLocaleString("id-ID")}</strong>{" "}
          dari <strong className="mono">{totalBars.toLocaleString("id-ID")}</strong> bar
          menyimpang ({sharePct}%). Anomali terakhir:{" "}
          <strong className="mono">{latestAnomalyDate ? fmtShortDate(latestAnomalyDate) : "—"}</strong>.
        </p>

        <p className="ss-anomaly-note">
          Bar ditandai saat |z| ≥ ambang: z positif berarti lonjakan volume, z negatif
          berarti volume jauh di bawah normal. Skor Isolation Forest hanya tersimpan untuk
          run model terakhir, sehingga tidak ditampilkan per bar historis.
        </p>
      </div>
    </section>
  );
};
