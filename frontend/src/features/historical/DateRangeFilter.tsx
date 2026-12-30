import React, { useEffect, useState } from "react";
import { ArrowRight, Calendar } from "lucide-react";
import type { HistoryInterval } from "../../types";
import type { RangePreset } from "./history-range";

export interface CustomRangeValue {
  start: string;
  end: string;
}

interface DateRangeFilterProps {
  preset: RangePreset;
  custom: CustomRangeValue;
  effectiveStart: string | null;
  effectiveEnd: string | null;
  interval: HistoryInterval;
  onPresetChange: (preset: RangePreset) => void;
  onCustomChange: (custom: CustomRangeValue) => void;
  onIntervalChange: (interval: HistoryInterval) => void;
  maxDate: string;
}

export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({
  custom,
  effectiveStart,
  effectiveEnd,
  interval,
  onPresetChange,
  onCustomChange,
  onIntervalChange,
  maxDate,
}) => {
  const [startDraft, setStartDraft] = useState(custom.start || effectiveStart || "");
  const [endDraft, setEndDraft] = useState(custom.end || effectiveEnd || "");

  useEffect(() => {
    setStartDraft(custom.start || effectiveStart || "");
    setEndDraft(custom.end || effectiveEnd || "");
  }, [custom.end, custom.start, effectiveEnd, effectiveStart]);

  const applyDates = (nextStart: string, nextEnd: string) => {
    setStartDraft(nextStart);
    setEndDraft(nextEnd);
    if (nextStart && nextEnd && nextStart <= nextEnd) {
      onCustomChange({ start: nextStart, end: nextEnd });
      onPresetChange("CUSTOM");
    }
  };

  return (
    <div className="ss-filter-controls">
      <div className="ss-date-range-pill" aria-label="Rentang tanggal kustom">
        <Calendar size={14} className="ss-date-icon" aria-hidden="true" />
        <input
          type="date"
          aria-label="Tanggal mulai"
          max={endDraft || maxDate}
          value={startDraft}
          onChange={(event) => applyDates(event.target.value, endDraft)}
        />
        <ArrowRight size={13} className="ss-date-arrow" aria-hidden="true" />
        <input
          type="date"
          aria-label="Tanggal akhir"
          min={startDraft || undefined}
          max={maxDate}
          value={endDraft}
          onChange={(event) => applyDates(startDraft, event.target.value)}
        />
      </div>

      <label className="ss-interval-select" htmlFor="history-interval">
        <span>Interval:</span>
        <select
          id="history-interval"
          value={interval}
          onChange={(event) => onIntervalChange(event.target.value as HistoryInterval)}
        >
          <option value="daily">Harian</option>
          <option value="weekly">Mingguan</option>
          <option value="monthly">Bulanan</option>
        </select>
      </label>
    </div>
  );
};
