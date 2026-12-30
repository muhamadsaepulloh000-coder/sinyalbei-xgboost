import assert from "node:assert/strict";
import test from "node:test";
import { countDetectedAnomaliesByDate } from "../../src/anomaly-summary.ts";

const event = (as_of_date: string, anomaly_type: string) => ({
  ticker: "BBCA",
  company_name: "Bank Central Asia Tbk.",
  is_bank: 1,
  sector: "Perbankan",
  as_of_date,
  vol_ratio_ma20: 1,
  vol_zscore_20: 0,
  iforest_score: 0,
  change_pct: 0,
  anomaly_type,
  rationale: "",
  pred_return_pct: 0,
});

test("daily anomaly counts exclude normal rows and sort dates chronologically", () => {
  assert.deepEqual(
    countDetectedAnomaliesByDate([
      event("2026-12-23", "Volume meningkat"),
      event("2026-12-23", "Normal"),
      event("2026-12-22", "Normal"),
      event("2026-12-22", "Lonjakan harga"),
      event("2026-12-22", "Volume meningkat"),
    ]),
    [
      { date: "2026-12-22", count: 2 },
      { date: "2026-12-23", count: 1 },
    ],
  );
});

test("daily anomaly counts include dates with zero detected anomalies", () => {
  assert.deepEqual(
    countDetectedAnomaliesByDate([
      event("2026-12-23", "Normal"),
      event("2026-12-22", "Normal"),
    ]),
    [
      { date: "2026-12-22", count: 0 },
      { date: "2026-12-23", count: 0 },
    ],
  );
});
