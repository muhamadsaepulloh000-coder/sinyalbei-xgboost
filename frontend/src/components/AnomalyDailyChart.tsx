import React from "react";
import type { AnomalyRow } from "../types";
import { countDetectedAnomaliesByDate } from "../anomaly-summary";

interface Props {
  events: AnomalyRow[];
}

export const AnomalyDailyChart: React.FC<Props> = ({ events }) => {
  const days = countDetectedAnomaliesByDate(events);
  const maxCount = Math.max(...days.map((day) => day.count), 1);

  if (days.length === 0) {
    return (
      <div className="empty-state" role="status">
        Tidak ada anomali terdeteksi pada tanggal yang tersedia.
      </div>
    );
  }

  return (
    <div className="anomaly-daily-chart" role="img" aria-label={`Jumlah anomali terdeteksi pada ${days.length} tanggal`}>
      <p className="text-sm muted">
        Jumlah emiten dengan label anomali (tidak termasuk Normal) per tanggal data.
      </p>
      <div className="anomaly-daily-bars">
        {days.map((day) => (
          <div className="anomaly-daily-column" key={day.date}>
            <span className="anomaly-daily-count">{day.count}</span>
            <div className="anomaly-daily-track" aria-hidden="true">
              <div
                className="anomaly-daily-bar"
                style={{ height: `${Math.max((day.count / maxCount) * 100, 4)}%` }}
              />
            </div>
            <span className="anomaly-daily-date">{day.date}</span>
          </div>
        ))}
      </div>
      <p className="sr-only">
        {days.map((day) => `${day.date}: ${day.count} anomali`).join(". ")}
      </p>
    </div>
  );
};
