/**
 * Centralised company/bank logo mapping for SinyalBEI.
 *
 * Official brand logo assets (PNG, original colors) live in
 * `frontend/public/logos/<TICKER>.png` and are served from `/logos/...`.
 * Reuse these helpers everywhere instead of hardcoding logo URLs per component.
 */

const LOGO_BASE_PATH = "/logos";

/** Tickers that have a bundled official logo asset in `public/logos`. */
const LOGO_TICKERS: readonly string[] = [
  "ACES", "ADRO", "AGRO", "AKRA", "AMAR", "AMMN", "AMRT", "ANTM", "ARTO", "ASII",
  "BABP", "BACA", "BANK", "BBCA", "BBHI", "BBKP", "BBMD", "BBNI", "BBRI", "BBTN",
  "BBYB", "BCIC", "BDMN", "BEKS", "BGTG", "BINA", "BJBR", "BJTM", "BKSW", "BMAS",
  "BMRI", "BNBA", "BNGA", "BNII", "BNLI", "BREN", "BRIS", "BRPT", "BSDE", "BSIM",
  "BSSR", "BSWD", "BTPN", "BTPS", "BUKA", "BVIC", "CPIN", "CTRA", "CUAN", "DNAR",
  "EMTK", "EXCL", "GOTO", "ICBP", "INCO", "INDF", "INKP", "INPC", "INTP", "ISAT",
  "ITMG", "JPFA", "JSMR", "KLBF", "MAPI", "MASB", "MAYA", "MCOR", "MDKA", "MEDC",
  "MEGA", "MIKA", "MTEL", "MYOR", "NCKL", "NISP", "NOBU", "PGAS", "PGEO", "PNBN",
  "PNBS", "PTBA", "PWON", "SDRA", "SMGR", "SMRA", "TBIG", "TKIM", "TLKM", "TOWR",
  "TPIA", "UNTR", "UNVR", "WIKA",
];

const LOGO_TICKER_SET = new Set(LOGO_TICKERS);

/** Normalizes an IDX ticker (strips `.JK`, upper-cases, trims). */
export function normalizeLogoTicker(ticker?: string | null): string {
  const raw = (ticker ?? "").trim().toUpperCase();
  return raw.endsWith(".JK") ? raw.slice(0, -3) : raw;
}

/** Returns the central logo URL for a ticker, or `null` when no asset exists. */
export function getCompanyLogoUrl(ticker?: string | null): string | null {
  const code = normalizeLogoTicker(ticker);
  if (!code || !LOGO_TICKER_SET.has(code)) return null;
  return `${LOGO_BASE_PATH}/${code}.png`;
}

/** Whether an official logo asset is mapped for this ticker. */
export function hasCompanyLogo(ticker?: string | null): boolean {
  return getCompanyLogoUrl(ticker) !== null;
}

const CLEAN_NAME_NOISE = /^(pt|persero|tbk|tbk\.|indonesia|indonesian|the|and|dan|of)$/i;

/** Builds a clean 2-letter fallback from the company name (or ticker). */
export function getCompanyInitials(name?: string | null, ticker?: string | null): string {
  const code = normalizeLogoTicker(ticker);
  const cleaned = (name ?? "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .replace(/\btbk\.?\b/gi, " ")
    .trim();
  const words = cleaned
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word && !CLEAN_NAME_NOISE.test(word));
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return (code || "?").slice(0, 2).toUpperCase();
}

/** Display label for a ticker: `BBCA.JK` style used in search & headers. */
export function displayYahooTicker(ticker?: string | null): string {
  const code = normalizeLogoTicker(ticker);
  return code ? `${code}.JK` : "";
}