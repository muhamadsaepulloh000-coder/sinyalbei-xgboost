export type RangePreset = "1M" | "3M" | "6M" | "1Y" | "2Y" | "5Y" | "ALL" | "CUSTOM";

export interface HistoryRange {
  start: string | null;
  end: string | null;
}

const PRESET_MONTHS: Partial<Record<RangePreset, number>> = {
  "1M": 1,
  "3M": 3,
  "6M": 6,
  "1Y": 12,
  "2Y": 24,
  "5Y": 60,
};

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** Subtract calendar months without spilling into the next month (e.g. Mar 31 - 1M -> Feb 28). */
export function subtractMonths(day: Date, months: number): Date {
  const year = day.getFullYear();
  const monthIndex = day.getMonth();
  const targetMonthIndex = monthIndex - months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonthIndex = ((targetMonthIndex % 12) + 12) % 12;
  const clampedDay = Math.min(day.getDate(), daysInMonth(targetYear, normalizedMonthIndex));
  return new Date(targetYear, normalizedMonthIndex, clampedDay);
}

export function toIsoDate(day: Date): string {
  const year = day.getFullYear();
  const month = String(day.getMonth() + 1).padStart(2, "0");
  const dom = String(day.getDate()).padStart(2, "0");
  return `${year}-${month}-${dom}`;
}

export function presetRange(
  preset: RangePreset,
  today: Date = new Date(),
  custom: { start?: string; end?: string } = {},
): HistoryRange {
  if (preset === "ALL") {
    return { start: null, end: null };
  }
  if (preset === "CUSTOM") {
    return { start: custom.start || null, end: custom.end || null };
  }
  const months = PRESET_MONTHS[preset];
  if (months === undefined) {
    throw new Error(`Preset rentang tidak dikenal: ${preset}`);
  }
  return {
    start: toIsoDate(subtractMonths(today, months)),
    end: toIsoDate(today),
  };
}

export const PRESET_LABELS: { key: RangePreset; label: string }[] = [
  { key: "1M", label: "1 Bulan" },
  { key: "3M", label: "3 Bulan" },
  { key: "6M", label: "6 Bulan" },
  { key: "1Y", label: "1 Tahun" },
  { key: "2Y", label: "2 Tahun" },
  { key: "5Y", label: "5 Tahun" },
  { key: "ALL", label: "Semua" },
];
