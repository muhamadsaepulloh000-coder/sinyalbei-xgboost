import type {
  AblationResponse,
  AnomaliesResponse,
  CalibrationResponse,
  MetaResponse,
  PipelineTask,
  PortfolioEntry,
  PortfolioEntryPayload,
  PortfolioResponse,
  PositionSizeResult,
  QuoteRefreshResponse,
  SignalsResponse,
  StockDetailResponse,
} from "./types";

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getMeta: () => reqJson<MetaResponse>("/api/meta"),
  getSignals: (params: {
    search?: string;
    sector?: string;
    group?: string;
    gate?: string;
    risk_mode?: string;
    z_block?: number;
    if_block?: number;
  }) => {
    const q = new URLSearchParams();
    if (params.search) q.set("search", params.search);
    if (params.sector && params.sector !== "all") q.set("sector", params.sector);
    if (params.group && params.group !== "all") q.set("group", params.group);
    if (params.gate && params.gate !== "all") q.set("gate", params.gate);
    if (params.risk_mode) q.set("risk_mode", params.risk_mode);
    if (params.z_block !== undefined) q.set("z_block", String(params.z_block));
    if (params.if_block !== undefined) q.set("if_block", String(params.if_block));
    return reqJson<SignalsResponse>(`/api/signals?${q.toString()}`);
  },
  getStock: (ticker: string, bars = 160, riskMode = "konservatif", capitalIdr = 100_000_000) =>
    reqJson<StockDetailResponse>(
      `/api/stocks/${encodeURIComponent(ticker)}?bars=${bars}&risk_mode=${encodeURIComponent(riskMode)}&capital_idr=${Math.round(capitalIdr)}`
    ),
  refreshQuote: (ticker: string) =>
    reqJson<QuoteRefreshResponse>(`/api/stocks/${encodeURIComponent(ticker)}/quote`),
  getPortfolio: () => reqJson<PortfolioResponse>("/api/portfolio"),
  createPortfolioEntry: (payload: PortfolioEntryPayload) =>
    reqJson<PortfolioEntry>("/api/portfolio/entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updatePortfolioEntry: (entryId: number, payload: PortfolioEntryPayload) =>
    reqJson<PortfolioEntry>(`/api/portfolio/entries/${entryId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deletePortfolioEntry: (entryId: number) =>
    reqJson<{ deleted: boolean }>(`/api/portfolio/entries/${entryId}`, { method: "DELETE" }),
  calcSize: (payload: {
    capital_idr: number;
    max_risk_pct: number;
    entry_price: number;
    stop_loss_price: number;
    size_multiplier: number;
  }) =>
    reqJson<PositionSizeResult>("/api/position-size", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getCalibration: () => reqJson<CalibrationResponse>("/api/calibration"),
  getAnomalies: (zBlock?: number, ifBlock?: number) => {
    const q = new URLSearchParams();
    if (zBlock !== undefined) q.set("z_block", String(zBlock));
    if (ifBlock !== undefined) q.set("if_block", String(ifBlock));
    return reqJson<AnomaliesResponse>(`/api/anomalies?${q.toString()}`);
  },
  getAblation: () => reqJson<AblationResponse>("/api/ablation"),
  getPipelineStatus: () => reqJson<PipelineTask>("/api/pipeline/status"),
  triggerSync: (scope: "all" | "banks" | "lq45", years: number, tryPublicIdx: boolean) =>
    reqJson<{ started: boolean }>("/api/pipeline/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope, years, try_public_idx: tryPublicIdx }),
    }),
  triggerTrain: (payload: {
    horizon: number;
    alpha: number;
    cp_method: "sliding_cp" | "split_cp";
    z_block: number;
    if_block: number;
    train_window: number;
    cp_window: number;
  }) =>
    reqJson<{ started: boolean }>("/api/pipeline/train", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
};

export function fmtIdr(val: number): string {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.round(val));
}

export function fmtPrice(val: number): string {
  return `Rp ${fmtIdr(val)}`;
}

export function fmtNum(val: number, decimals = 2): string {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

export function fmtSigned(val: number, decimals = 2, suffix = ""): string {
  const sign = val > 0 ? "+" : val < 0 ? "−" : "";
  return `${sign}${fmtNum(Math.abs(val), decimals)}${suffix}`;
}

export function fmtShortDate(iso: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const parts = iso.slice(0, 10).split("-").map(Number);
  if (parts.length < 3) return iso;
  return `${parts[2]} ${months[(parts[1] || 1) - 1]}`;
}

export function fmtFullDate(iso: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const parts = iso.slice(0, 10).split("-").map(Number);
  if (parts.length < 3) return iso;
  return `${parts[2]} ${months[(parts[1] || 1) - 1]} ${parts[0]}`;
}
