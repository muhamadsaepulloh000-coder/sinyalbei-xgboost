import type { AnomalyRow } from "./types";

export interface DailyAnomalyCount {
  date: string;
  count: number;
}

export function countDetectedAnomaliesByDate(events: AnomalyRow[]): DailyAnomalyCount[] {
  const counts = new Map<string, number>();

  for (const event of events) {
    const currentCount = counts.get(event.as_of_date) ?? 0;
    counts.set(
      event.as_of_date,
      currentCount + (event.anomaly_type === "Normal" ? 0 : 1),
    );
  }

  return [...counts.entries()]
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
