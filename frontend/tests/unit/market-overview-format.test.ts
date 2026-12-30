import assert from "node:assert/strict";
import test from "node:test";
import { getMarketChangeClassName } from "../../src/market-overview-format.ts";

test("market change presentation labels positive, negative, and unchanged values", () => {
  assert.equal(getMarketChangeClassName(1.25), "pos");
  assert.equal(getMarketChangeClassName(-0.5), "neg");
  assert.equal(getMarketChangeClassName(0), "neutral");
});
