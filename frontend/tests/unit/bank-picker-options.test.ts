import assert from "node:assert/strict";
import test from "node:test";
import { groupBanksByCategory, resolveBankPickerOptions } from "../../src/bank-picker-options.ts";
import type { DataManagementTicker, SignalItem } from "../../src/types.ts";

const managedBank = (ticker: string): DataManagementTicker =>
  ({
    ticker,
    company_name: `${ticker} Bank`,
    sector: "Perbankan",
    trading_status: "aktif",
    is_bank: 1,
    is_lq45: 0,
    row_count: 0,
    last_date: null,
    last_synced_at: null,
    last_close: null,
    quality_valid: null,
    quality_reasons: [],
    missing_bars: null,
    outliers: null,
    duplicate_dates: null,
    quality_latest_date: null,
    stale_minutes: null,
    quality_checked_at: null,
    source: null,
  }) as DataManagementTicker;

const bankSignal = (ticker: string): SignalItem =>
  ({ ticker, company_name: `${ticker} Bank`, is_bank: 1 }) as SignalItem;

test("uses every managed bank issuer, including issuers without OHLCV", () => {
  const result = resolveBankPickerOptions(
    [managedBank("BBCA"), managedBank("AGRS")],
    [bankSignal("BBCA")],
  );

  assert.deepEqual(
    result.map(({ ticker, company_name, has_ohlcv }) => ({ ticker, company_name, has_ohlcv })),
    [
      { ticker: "AGRS", company_name: "AGRS Bank", has_ohlcv: false },
      { ticker: "BBCA", company_name: "BBCA Bank", has_ohlcv: false },
    ],
  );
});

test("separates every listed bank into KBMI / Digital / Syariah / BPD groups", () => {
  const tickers = ["BBCA", "BBTN", "BNII", "BINA", "ARTO", "BRIS", "BJBR", "AGRS", "BSIM"];
  const result = resolveBankPickerOptions(
    tickers.map((ticker) => managedBank(ticker)),
    [],
  );
  const groups = groupBanksByCategory(result);

  assert.deepEqual(
    groups.map((group) => [group.category, group.members.map((member) => member.ticker)]),
    [
      ["KBMI 4", ["BBCA"]],
      ["KBMI 3", ["BBTN"]],
      ["KBMI 2", ["BNII", "BSIM"]],
      ["KBMI 1", ["AGRS", "BINA"]],
      ["Bank Digital", ["ARTO"]],
      ["Bank Syariah", ["BRIS"]],
      ["BPD", ["BJBR"]],
    ],
  );
});

test("falls back to bank signals when an older backend omits is_bank", () => {
  const staleBackendTicker = {
    ticker: "BBCA",
    company_name: "BBCA Bank",
  } as DataManagementTicker;

  const result = resolveBankPickerOptions(
    [staleBackendTicker],
    [bankSignal("BBCA"), bankSignal("BMRI")],
  );

  assert.deepEqual(result.map((item) => item.ticker), ["BBCA", "BMRI"]);
});

test("recognizes bank issuers from the master sector when an older API omits is_bank", () => {
  const staleBackendTicker = {
    ...managedBank("BNGA"),
    is_bank: undefined,
  } as unknown as DataManagementTicker;

  const result = resolveBankPickerOptions(
    [staleBackendTicker],
    [bankSignal("BBCA")],
  );

  assert.deepEqual(result.map((item) => item.ticker), ["BNGA"]);
});
