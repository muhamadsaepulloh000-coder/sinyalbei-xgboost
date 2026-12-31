import type { HistoryRecord } from "../../types";

/**
 * Volume anomaly statistics computed from stored OHLCV bars.
 *
 * For each bar the volume is compared with the trailing window of the
 * `VOLUME_ANOMALY_WINDOW` previous bars (the current bar is excluded):
 * - volZ20: (volume - mean) / population std of the window
 * - volRatioMa20: volume / mean of the window
 *
 * Bars inside the first `VOLUME_ANOMALY_WINDOW` bars have no usable window,
 * so their statistics are null. A window with zero std also yields a null
 * z-score (a constant-volume history cannot produce a meaningful z).
 *
 * Isolation Forest scores are NOT computed here: they only exist for the
 * latest model run, never per historical bar. This module never fabricates
 * them.
 */

export const VOLUME_ANOMALY_WINDOW = 20;

export interface VolumeAnomalyStat {
  date: string;
  volZ20: number | null;
  volRatioMa20: number | null;
}

/** HistoryRecord enriched with the computed z-score for table display. */
export type HistoryTableRow = HistoryRecord & { vol_z20?: number | null };

export interface AnomalyMarker {
  date: string;
  direction: "high" | "low";
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function populationStd(values: number[], avg: number): number {
  const variance =
    values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function computeVolumeAnomalyStats(
  records: readonly HistoryRecord[],
): VolumeAnomalyStat[] {
  const volumes = records.map((record) => record.volume);
  const stats: VolumeAnomalyStat[] = [];

  for (let i = 0; i < records.length; i += 1) {
    if (i < VOLUME_ANOMALY_WINDOW) {
      stats.push({ date: records[i].date, volZ20: null, volRatioMa20: null });
      continue;
    }
    const window = volumes.slice(i - VOLUME_ANOMALY_WINDOW, i);
    const avg = mean(window);
    const std = populationStd(window, avg);
    const volZ20 = std > 0 ? (volumes[i] - avg) / std : null;
    const volRatioMa20 = avg > 0 ? volumes[i] / avg : null;
    stats.push({ date: records[i].date, volZ20, volRatioMa20 });
  }

  return stats;
}

export function isVolumeAnomaly(stat: VolumeAnomalyStat, threshold: number): boolean {
  return stat.volZ20 !== null && Math.abs(stat.volZ20) >= threshold;
}

export function countVolumeAnomalies(
  stats: readonly VolumeAnomalyStat[],
  threshold: number,
): number {
  return stats.reduce(
    (count, stat) => count + (isVolumeAnomaly(stat, threshold) ? 1 : 0),
    0,
  );
}

export function latestAnomalyDate(
  stats: readonly VolumeAnomalyStat[],
  threshold: number,
): string | null {
  for (let i = stats.length - 1; i >= 0; i -= 1) {
    if (isVolumeAnomaly(stats[i], threshold)) return stats[i].date;
  }
  return null;
}

export function buildAnomalyMarkers(
  stats: readonly VolumeAnomalyStat[],
  threshold: number,
): AnomalyMarker[] {
  return stats
    .filter((stat) => isVolumeAnomaly(stat, threshold))
    .map((stat) => ({
      date: stat.date,
      direction: (stat.volZ20 as number) >= 0 ? ("high" as const) : ("low" as const),
    }));
}

export function toTableRows(
  records: readonly HistoryRecord[],
  stats: readonly VolumeAnomalyStat[],
): HistoryTableRow[] {
  const statByDate = new Map(stats.map((stat) => [stat.date, stat]));
  return records.map((record) => ({
    ...record,
    vol_z20: statByDate.get(record.date)?.volZ20 ?? null,
  }));
}

export function isAnomalyRow(row: HistoryTableRow, threshold: number): boolean {
  return row.vol_z20 !== null && row.vol_z20 !== undefined && Math.abs(row.vol_z20) >= threshold;
}
