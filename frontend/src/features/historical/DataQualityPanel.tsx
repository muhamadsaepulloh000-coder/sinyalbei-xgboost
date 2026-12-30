import React from "react";
import { AlertTriangle, CheckCircle2, CircleHelp, Database, Info } from "lucide-react";
import { fmtDateTime, fmtInt } from "../../api";
import type { HistoryQuality } from "../../types";

const STATUS_COPY = {
  verified: {
    label: "Verified",
    icon: <CheckCircle2 size={12} aria-hidden="true" />,
  },
  warning: {
    label: "Warning",
    icon: <AlertTriangle size={12} aria-hidden="true" />,
  },
  incomplete: {
    label: "Incomplete",
    icon: <CircleHelp size={12} aria-hidden="true" />,
  },
} as const;

interface DataQualityPanelProps {
  quality: HistoryQuality;
}

export const DataQualityPanel: React.FC<DataQualityPanelProps> = ({ quality }) => {
  const status = STATUS_COPY[quality.status];

  return (
    <section className="panel ss-side-card" aria-labelledby="data-quality-title">
      <div className="ss-side-card-head">
        <div className="ss-side-card-title">
          <span className="ss-side-icon is-blue" aria-hidden="true">
            <Database size={15} />
          </span>
          <h3 id="data-quality-title">Data Information</h3>
        </div>
        <span className="ss-info-icon" title={quality.adjustment_note} aria-label="Catatan penyesuaian data">
          <Info size={14} />
        </span>
      </div>

      <div className="ss-side-rows is-compact">
        <div className="ss-side-row">
          <span className="ss-side-label">Sumber Data</span>
          <strong className="ss-side-value">{quality.source || "Belum tercatat"}</strong>
        </div>
        <div className="ss-side-row">
          <span className="ss-side-label">Terakhir Update</span>
          <strong className="ss-side-value mono">
            {quality.last_synced_at ? fmtDateTime(quality.last_synced_at) : quality.last_date || "—"}
          </strong>
        </div>
        <div className="ss-side-row">
          <span className="ss-side-label">Frekuensi</span>
          <strong className="ss-side-value">{quality.frequency || "Harian"}</strong>
        </div>
        <div className="ss-side-row">
          <span className="ss-side-label">Jumlah Record</span>
          <strong className="ss-side-value mono">{fmtInt(quality.record_count)}</strong>
        </div>
        <div className="ss-side-row">
          <span className="ss-side-label">Missing Data</span>
          <strong className={`ss-side-value mono ${quality.missing_bars ? "warn-text" : ""}`}>
            {quality.missing_bars === null ? "Unknown" : fmtInt(quality.missing_bars)}
          </strong>
        </div>
        <div className="ss-side-row">
          <span className="ss-side-label">Duplicate Dates</span>
          <strong className={`ss-side-value mono ${quality.duplicate_dates ? "warn-text" : ""}`}>
            {quality.duplicate_dates === null ? "Unknown" : fmtInt(quality.duplicate_dates)}
          </strong>
        </div>
        <div className="ss-side-row">
          <span className="ss-side-label">Status</span>
          <span className={`ss-status-badge status-${quality.status}`}>
            {status.icon}
            {status.label}
          </span>
        </div>
      </div>

      {quality.reasons.length > 0 && (
        <div className="ss-side-alert">
          {quality.reasons.slice(0, 2).map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
        </div>
      )}
    </section>
  );
};
