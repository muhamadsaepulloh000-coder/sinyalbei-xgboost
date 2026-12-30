import assert from "node:assert/strict";
import test from "node:test";
import { historyToCsv, historyToExcelXml, historyToJson } from "../../src/features/historical/export-utils.ts";
import type { HistoryRecord } from "../../src/types.ts";

const records: HistoryRecord[] = [
  {
    date: "2026-01-02",
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    adj_close: 105,
    volume: 1200,
    change_pct: 5,
  },
  {
    date: "2026-01-05",
    open: 105,
    high: 107,
    low: 101,
    close: 102,
    adj_close: 102,
    volume: 900,
    change_pct: -2.86,
  },
];

const meta = {
  ticker: "BBCA",
  company_name: "Bank Central Asia, Tbk.",
  interval: "daily",
  start: "2026-01-01",
  end: "2026-01-31",
  source: "Yahoo Finance",
  adjustment_note: "Adj Close equals Close.",
};

test("CSV export preserves metadata and signed numeric values", () => {
  const csv = historyToCsv(records, meta);
  assert.match(csv, /# SinyalBEI export — BBCA/);
  assert.match(csv, /Date,Open,High,Low,Close,Adj Close,Volume,Change %/);
  assert.match(csv, /2026-01-05,105,107,101,102,102,900,-2\.86/);
});

test("JSON export keeps the same records and declares the record count", () => {
  const parsed = JSON.parse(historyToJson(records, meta)) as {
    meta: { record_count: number };
    records: HistoryRecord[];
  };
  assert.equal(parsed.meta.record_count, 2);
  assert.deepEqual(parsed.records, records);
});

test("Excel-compatible export escapes XML metadata", () => {
  const xml = historyToExcelXml(records, { ...meta, company_name: "A < B & C" });
  assert.match(xml, /A &lt; B &amp; C/);
  assert.match(xml, /<Worksheet ss:Name="Historical">/);
});
