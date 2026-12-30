import type { HistoryRecord } from "../../types";

export interface MaPoint {
  time: string;
  value: number;
}

/** Simple moving average over `window` closes; emits points only when the window is full. */
export function simpleMovingAverage(records: readonly HistoryRecord[], window: number): MaPoint[] {
  if (window <= 0 || records.length < window) return [];
  const points: MaPoint[] = [];
  let sum = 0;
  for (let i = 0; i < records.length; i += 1) {
    sum += records[i].close;
    if (i >= window) {
      sum -= records[i - window].close;
    }
    if (i >= window - 1) {
      points.push({ time: records[i].date, value: Math.round((sum / window) * 100) / 100 });
    }
  }
  return points;
}
