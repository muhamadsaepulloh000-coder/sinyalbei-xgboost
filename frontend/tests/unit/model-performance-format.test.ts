import assert from "node:assert/strict";
import test from "node:test";
import { getBootstrapSummary } from "../../src/model-performance-format.ts";

test("bootstrap summary reflects the backend count and available explanation", () => {
  assert.deepEqual(getBootstrapSummary({ count: 0, note: "Run lama tanpa hasil bootstrap." }), {
    summary: "Belum ada perbandingan bootstrap tersimpan.",
    note: "Run lama tanpa hasil bootstrap.",
  });
  assert.deepEqual(getBootstrapSummary({ count: 4, note: null }), {
    summary: "4 perbandingan bootstrap tersimpan.",
    note: null,
  });
});
