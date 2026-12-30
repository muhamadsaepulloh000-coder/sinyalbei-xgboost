export type ViewId =
  | "dashboard"
  | "market"
  | "historical"
  | "screener"
  | "stock"
  | "signals"
  | "prediction"
  | "performance"
  | "backtest"
  | "portfolio"
  | "data"
  | "monitoring"
  | "settings";

export const VIEW_IDS: ViewId[] = [
  "dashboard",
  "market",
  "historical",
  "screener",
  "stock",
  "signals",
  "prediction",
  "performance",
  "backtest",
  "portfolio",
  "data",
  "monitoring",
  "settings",
];

export const VIEW_LABELS: Record<ViewId, string> = {
  dashboard: "Meja Keputusan",
  market: "Ringkasan Pasar",
  historical: "Data Historis",
  screener: "Screener",
  stock: "Riset Emiten",
  signals: "Sinyal Trading",
  prediction: "Analitik",
  performance: "Performa Model",
  backtest: "Backtest",
  portfolio: "Risiko Portofolio",
  data: "Manajemen Data",
  monitoring: "Monitoring Sistem",
  settings: "Pengaturan",
};

export function isViewId(value: string): value is ViewId {
  return (VIEW_IDS as string[]).includes(value);
}

export interface ParsedRoute {
  view: ViewId;
  ticker?: string;
}

export function parseRouteHash(hash: string): ParsedRoute {
  const raw = hash.replace(/^#\/?/, "");
  const [pathPart, queryPart] = raw.split("?");
  const view = isViewId(pathPart) ? pathPart : "historical";
  let ticker: string | undefined;
  if (queryPart) {
    const params = new URLSearchParams(queryPart);
    const rawTicker = (params.get("ticker") ?? "").trim().toUpperCase();
    if (/^[A-Z0-9.\-]{1,12}$/.test(rawTicker)) ticker = rawTicker;
  }
  return { view, ticker };
}
