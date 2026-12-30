import assert from "node:assert/strict";
import test from "node:test";
import { presetRange, subtractMonths } from "../../src/features/historical/history-range.ts";

function localIsoDate(day: Date): string {
  const year = day.getFullYear();
  const month = String(day.getMonth() + 1).padStart(2, "0");
  const dom = String(day.getDate()).padStart(2, "0");
  return `${year}-${month}-${dom}`;
}

test("subtractMonths clamps dates at the end of shorter months", () => {
  assert.equal(localIsoDate(subtractMonths(new Date(2026, 2, 31), 1)), "2026-02-28");
  assert.equal(localIsoDate(subtractMonths(new Date(2026, 0, 31), 12)), "2025-01-31");
});

test("presetRange keeps custom ranges explicit and ordered by caller validation", () => {
  assert.deepEqual(
    presetRange("CUSTOM", new Date(2026, 11, 30), { start: "2026-01-02", end: "2026-03-04" }),
    { start: "2026-01-02", end: "2026-03-04" },
  );
  assert.deepEqual(presetRange("ALL", new Date(2026, 11, 30)), { start: null, end: null });
});

test("presetRange uses a calendar-month range for a fixed reference date", () => {
  assert.deepEqual(
    presetRange("1Y", new Date(2026, 11, 30)),
    { start: "2025-12-30", end: "2026-12-30" },
  );
});
