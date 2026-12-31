import type { DataManagementTicker, SignalItem } from "./types";

export type BankCategory =
  | "KBMI 4"
  | "KBMI 3"
  | "KBMI 2"
  | "KBMI 1"
  | "Bank Digital"
  | "Bank Syariah"
  | "BPD"
  | "Bank Lainnya";

export const BANK_CATEGORY_ORDER: readonly BankCategory[] = [
  "KBMI 4",
  "KBMI 3",
  "KBMI 2",
  "KBMI 1",
  "Bank Digital",
  "Bank Syariah",
  "BPD",
  "Bank Lainnya",
] as const;

/** Neon accent per bank group — used on glossy-black buttons (dark mode). */
export const BANK_CATEGORY_NEON: Record<BankCategory, string> = {
  "KBMI 4": "#00d5ff",
  "KBMI 3": "#a020f0",
  "KBMI 2": "#286bff",
  "KBMI 1": "#16c784",
  "Bank Digital": "#e000ff",
  "Bank Syariah": "#f0b90b",
  BPD: "#00d5ff",
  "Bank Lainnya": "#a1a8b3",
};

export const BANK_CATEGORY_DESC: Record<BankCategory, string> = {
  "KBMI 4": "Bank modal inti > Rp 70T",
  "KBMI 3": "Bank modal inti Rp 14T–70T",
  "KBMI 2": "Bank modal inti Rp 6T–14T",
  "KBMI 1": "Bank modal inti s/d Rp 6T",
  "Bank Digital": "Bank fokus layanan digital",
  "Bank Syariah": "Perbankan prinsip syariah",
  BPD: "Bank Pembangunan Daerah",
  "Bank Lainnya": "Emiten bank IDX lainnya",
};

const KNOWN_CATEGORY_BY_TICKER: Record<string, BankCategory> = {
  // KBMI 4
  BBCA: "KBMI 4",
  BBRI: "KBMI 4",
  BMRI: "KBMI 4",
  BBNI: "KBMI 4",
  // KBMI 3
  BBTN: "KBMI 3",
  BNGA: "KBMI 3",
  BDMN: "KBMI 3",
  BNLI: "KBMI 3",
  NISP: "KBMI 3",
  PNBN: "KBMI 3",
  MEGA: "KBMI 3",
  BTPN: "KBMI 3",
  // KBMI 2
  BNII: "KBMI 2",
  BBKP: "KBMI 2",
  BSIM: "KBMI 2",
  SDRA: "KBMI 2",
  // KBMI 1
  BABP: "KBMI 1",
  BACA: "KBMI 1",
  BBMD: "KBMI 1",
  BCIC: "KBMI 1",
  BGTG: "KBMI 1",
  BINA: "KBMI 1",
  BKSW: "KBMI 1",
  BMAS: "KBMI 1",
  BNBA: "KBMI 1",
  BSWD: "KBMI 1",
  BVIC: "KBMI 1",
  DNAR: "KBMI 1",
  INPC: "KBMI 1",
  MASB: "KBMI 1",
  MAYA: "KBMI 1",
  MCOR: "KBMI 1",
  NOBU: "KBMI 1",
  AGRS: "KBMI 1",
  // Bank Digital
  ARTO: "Bank Digital",
  BBYB: "Bank Digital",
  BBHI: "Bank Digital",
  AGRO: "Bank Digital",
  AMAR: "Bank Digital",
  BBSI: "Bank Digital",
  SUPA: "Bank Digital",
  // Bank Syariah
  BRIS: "Bank Syariah",
  BTPS: "Bank Syariah",
  PNBS: "Bank Syariah",
  BANK: "Bank Syariah",
  // BPD
  BJBR: "BPD",
  BJTM: "BPD",
  BEKS: "BPD",
};

export interface BankPickerOption {
  ticker: string;
  company_name: string;
  has_ohlcv: boolean;
  is_lq45?: boolean;
  category?: BankCategory;
  last_close?: number | null;
  row_count?: number;
  note?: string;
}

export interface BankCategoryGroup {
  category: BankCategory;
  description: string;
  members: BankPickerOption[];
}

export function classifyBankCategory(item: {
  ticker: string;
  company_name?: string;
  note?: string;
}): BankCategory {
  const ticker = item.ticker.replace(/\.JK$/i, "").toUpperCase();
  const mapped = KNOWN_CATEGORY_BY_TICKER[ticker];
  if (mapped) return mapped;

  const text = `${item.note ?? ""} ${item.company_name ?? ""}`.toLowerCase();
  if (text.includes("kbmi 4")) return "KBMI 4";
  if (text.includes("kbmi 3") || text.includes("smbc")) return "KBMI 3";
  if (text.includes("kbmi 2")) return "KBMI 2";
  if (text.includes("kbmi 1")) return "KBMI 1";
  if (text.includes("syariah")) return "Bank Syariah";
  if (text.includes("digital")) return "Bank Digital";
  if (text.includes("bpd") || text.includes("pembangunan daerah")) return "BPD";
  return "Bank Lainnya";
}

export function resolveBankPickerOptions(
  tickers: readonly DataManagementTicker[] | null,
  signals: readonly SignalItem[],
): BankPickerOption[] {
  const managedBanks = (tickers ?? [])
    .filter(
      (ticker) =>
        ticker.is_bank === 1 ||
        ticker.sector?.trim().toLocaleLowerCase() === "perbankan",
    )
    .map((ticker) => ({
      ticker: ticker.ticker,
      company_name: ticker.company_name,
      has_ohlcv: ticker.row_count > 0,
      is_lq45: Boolean(ticker.is_lq45),
      category: classifyBankCategory(ticker),
      last_close: ticker.last_close,
      row_count: ticker.row_count,
      note: ticker.note,
    }));

  const options =
    managedBanks.length > 0
      ? managedBanks
      : signals
          .filter((signal) => signal.is_bank === 1)
          .map((signal) => ({
            ticker: signal.ticker,
            company_name: signal.company_name,
            has_ohlcv: true,
            is_lq45: Boolean(signal.is_lq45),
            category: classifyBankCategory(signal),
            last_close: signal.spot_price,
            row_count: 1,
          }));

  return options.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

export function groupBanksByCategory(options: readonly BankPickerOption[]): BankCategoryGroup[] {
  const buckets = new Map<BankCategory, BankPickerOption[]>();
  BANK_CATEGORY_ORDER.forEach((category) => buckets.set(category, []));

  for (const option of options) {
    const category = option.category ?? classifyBankCategory(option);
    const list = buckets.get(category) ?? [];
    list.push({ ...option, category });
    buckets.set(category, list);
  }

  return BANK_CATEGORY_ORDER.map((category) => ({
    category,
    description: BANK_CATEGORY_DESC[category],
    members: (buckets.get(category) ?? []).sort((a, b) => a.ticker.localeCompare(b.ticker)),
  })).filter((group) => group.members.length > 0);
}
