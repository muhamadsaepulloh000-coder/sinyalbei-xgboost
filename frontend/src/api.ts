import type {
  AblationResponse,
  AnomaliesResponse,
  BaselineResponse,
  CalibrationResponse,
  DataManagementResponse,
  DecisionConfig,
  HistoryInterval,
  InferResponse,
  MarketOverviewResponse,
  MetaResponse,
  ModelPerformanceResponse,
  MonitoringResponse,
  PipelineTask,
  PipelineTriggerResponse,
  PortfolioEntry,
  PortfolioEntryPayload,
  PortfolioResponse,
  PositionSizeResult,
  QuoteRefreshResponse,
  SettingsResponse,
  SignalsResponse,
  StockDetailResponse,
  StockHistoryResponse,
} from "./types";

export const TOKEN_STORAGE_KEY = "sinyalbei-token";
const THEME_STORAGE_KEY = "sinyalbei-theme";

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setToken(token: string): void {
  if (typeof window === "undefined") return;
  const trimmed = token.trim();
  try {
    if (trimmed) window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
    else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Storage can be disabled in hardened browsers; token stays session-only.
  }
}

export function clearToken(): void {
  setToken("");
}

export function getThemePreference(): "light" | "dark" | "system" {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // ignore
  }
  return "system";
}

export function setThemePreference(value: "light" | "dark" | "system"): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, value);
  } catch {
    // ignore
  }
}

function authHeaders(): Record<string, string> {
  const token = getToken().trim();
  if (!token) return {};
  return {
    Authorization: `Bearer ${token}`,
    "X-Internal-Token": token,
  };
}

function extractErrorMessage(raw: unknown, status: number): { message: string; code?: string; details?: unknown } {
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.detail === "string") return { message: obj.detail };
    if (Array.isArray(obj.detail)) {
      const parts = obj.detail.map((item) => {
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          const loc = Array.isArray(rec.loc) ? rec.loc.join(".") : "";
          const msg = typeof rec.msg === "string" ? rec.msg : JSON.stringify(rec);
          return loc ? `${loc}: ${msg}` : msg;
        }
        return String(item);
      });
      return { message: parts.join("; "), details: obj.detail };
    }
    if (obj.error && typeof obj.error === "object") {
      const err = obj.error as Record<string, unknown>;
      const msg = typeof err.message === "string" ? err.message : `HTTP ${status}`;
      return {
        message: msg,
        code: typeof err.code === "string" ? err.code : undefined,
        details: err.details,
      };
    }
    if (typeof obj.message === "string") return { message: obj.message };
  }
  if (typeof raw === "string" && raw.trim()) return { message: raw.trim().slice(0, 400) };
  return { message: `Permintaan gagal (HTTP ${status}).` };
}

function friendlyStatusMessage(status: number, fallback: string): string {
  if (status === 401) return `Autentikasi diperlukan atau token tidak valid. Periksa token di halaman Settings. (${fallback})`;
  if (status === 403) return `Akses ditolak: peran token Anda tidak cukup untuk aksi ini. (${fallback})`;
  if (status === 429) return `Batas laju permintaan tercapai. Coba lagi beberapa saat. (${fallback})`;
  if (status === 503) return `Layanan belum siap atau token server belum dikonfigurasi. (${fallback})`;
  return fallback;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || {});
  const auth = authHeaders();
  Object.entries(auth).forEach(([k, v]) => {
    if (!headers.has(k)) headers.set(k, v);
  });
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let parsed: unknown = null;
    const text = await res.text();
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    const extracted = extractErrorMessage(parsed, res.status);
    const message = friendlyStatusMessage(res.status, extracted.message);
    throw new ApiError(message, res.status, extracted.code, extracted.details);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export const api = {
  getMeta: () => reqJson<MetaResponse>("/api/meta"),
  getHealth: () => reqJson<Record<string, unknown>>("/api/health"),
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
  getStockHistory: (
    ticker: string,
    params: { start?: string | null; end?: string | null; interval?: HistoryInterval } = {},
  ) => {
    const q = new URLSearchParams();
    if (params.interval) q.set("interval", params.interval);
    if (params.start) q.set("start", params.start);
    if (params.end) q.set("end", params.end);
    const query = q.toString();
    return reqJson<StockHistoryResponse>(
      `/api/stocks/${encodeURIComponent(ticker)}/history${query ? `?${query}` : ""}`
    );
  },
  refreshQuote: (ticker: string) =>
    reqJson<QuoteRefreshResponse>(`/api/stocks/${encodeURIComponent(ticker)}/quote`),
  getPortfolio: () => reqJson<PortfolioResponse>("/api/portfolio"),
  createPortfolioEntry: (payload: PortfolioEntryPayload) =>
    reqJson<PortfolioEntry>("/api/portfolio/entries", jsonInit("POST", payload)),
  updatePortfolioEntry: (entryId: number, payload: PortfolioEntryPayload) =>
    reqJson<PortfolioEntry>(`/api/portfolio/entries/${entryId}`, jsonInit("PUT", payload)),
  deletePortfolioEntry: (entryId: number) =>
    reqJson<{ deleted: boolean }>(`/api/portfolio/entries/${entryId}`, { method: "DELETE" }),
  calcSize: (payload: {
    capital_idr: number;
    max_risk_pct: number;
    entry_price: number;
    stop_loss_price: number;
    size_multiplier: number;
  }) => reqJson<PositionSizeResult>("/api/position-size", jsonInit("POST", payload)),
  getCalibration: () => reqJson<CalibrationResponse>("/api/calibration"),
  getAnomalies: (zBlock?: number, ifBlock?: number) => {
    const q = new URLSearchParams();
    if (zBlock !== undefined) q.set("z_block", String(zBlock));
    if (ifBlock !== undefined) q.set("if_block", String(ifBlock));
    const qs = q.toString();
    return reqJson<AnomaliesResponse>(`/api/anomalies${qs ? `?${qs}` : ""}`);
  },
  getAblation: () => reqJson<AblationResponse>("/api/ablation"),
  getPipelineStatus: () => reqJson<PipelineTask>("/api/pipeline/status"),
  getJob: (jobId: string) => reqJson<Record<string, unknown>>(`/api/jobs/${encodeURIComponent(jobId)}`),
  triggerSync: (scope: "all" | "banks" | "lq45", years: number, tryPublicIdx: boolean) =>
    reqJson<PipelineTriggerResponse>("/api/pipeline/sync", jsonInit("POST", { scope, years, try_public_idx: tryPublicIdx })),
  triggerTrain: (payload: {
    horizon: number;
    alpha: number;
    cp_method: "sliding_cp" | "split_cp";
    z_block: number;
    if_block: number;
    train_window: number;
    cp_window: number;
  }) => reqJson<PipelineTriggerResponse>("/api/pipeline/train", jsonInit("POST", payload)),
  triggerEnrich: () => reqJson<PipelineTriggerResponse>("/api/pipeline/enrich", jsonInit("POST")),
  getMarketOverview: (limit = 10) =>
    reqJson<MarketOverviewResponse>(`/api/market/overview?limit=${Math.max(1, Math.min(50, limit))}`),
  getMonitoring: () => reqJson<MonitoringResponse>("/api/monitoring"),
  getDataManagement: () => reqJson<DataManagementResponse>("/api/data-management"),
  runQualityAudit: () =>
    reqJson<{ started: boolean; kind: string; result: { checked: number; valid: number; invalid: number; invalid_tickers: string[] } }>(
      "/api/data-management/quality-audit",
      jsonInit("POST"),
    ),
  getSettings: () => reqJson<SettingsResponse>("/api/settings"),
  updateDecisionConfig: (payload: DecisionConfig) =>
    reqJson<{ saved: boolean; active_decision_config: DecisionConfig }>(
      "/api/settings/decision-config",
      jsonInit("PUT", payload),
    ),
  getModelPerformance: () => reqJson<ModelPerformanceResponse>("/api/model-performance"),
  getBaseline: () => reqJson<BaselineResponse>("/api/baseline"),
  inferModel: (
    ticker: string,
    params: { run_id: string; horizon: number; alpha?: number },
    features: number[][],
  ) => {
    const q = new URLSearchParams({ run_id: params.run_id, horizon: String(params.horizon) });
    if (params.alpha !== undefined) q.set("alpha", String(params.alpha));
    return reqJson<InferResponse>(
      `/api/models/${encodeURIComponent(ticker)}/infer?${q.toString()}`,
      jsonInit("POST", features),
    );
  },
};

export function errorMessage(err: unknown, fallback = "Permintaan gagal."): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return fallback;
}

export function fmtIdr(val: number): string {
  if (!Number.isFinite(val)) return "-";
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.round(val));
}

export function fmtInt(val: number): string {
  return fmtIdr(val);
}

export function fmtPrice(val: number): string {
  if (!Number.isFinite(val)) return "-";
  return `Rp ${fmtIdr(val)}`;
}

export function fmtNum(val: number | null | undefined, decimals = 2): string {
  if (val == null || !Number.isFinite(val)) return "-";
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

export function fmtCompact(val: number): string {
  if (!Number.isFinite(val)) return "-";
  const abs = Math.abs(val);
  if (abs >= 1e12) return `${fmtNum(val / 1e12, 2)} T`;
  if (abs >= 1e9) return `${fmtNum(val / 1e9, 2)} M`;
  if (abs >= 1e6) return `${fmtNum(val / 1e6, 1)} jt`;
  if (abs >= 1e3) return `${fmtNum(val / 1e3, 1)} rb`;
  return fmtNum(val, 0);
}

export function fmtSigned(val: number, decimals = 2, suffix = ""): string {
  if (!Number.isFinite(val)) return "-";
  const sign = val > 0 ? "+" : val < 0 ? "−" : "";
  return `${sign}${fmtNum(Math.abs(val), decimals)}${suffix}`;
}

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "-";
  if (bytes >= 1024 ** 3) return `${fmtNum(bytes / 1024 ** 3, 2)} GiB`;
  if (bytes >= 1024 ** 2) return `${fmtNum(bytes / 1024 ** 2, 2)} MiB`;
  if (bytes >= 1024) return `${fmtNum(bytes / 1024, 1)} KiB`;
  return `${bytes} B`;
}

export function fmtDateTime(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(d);
}

export function fmtShortDate(iso?: string | null): string {
  if (!iso) return "-";
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const parts = iso.slice(0, 10).split("-").map(Number);
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  return `${parts[2]} ${months[(parts[1] || 1) - 1]}`;
}

export function fmtFullDate(iso?: string | null): string {
  if (!iso) return "-";
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const parts = iso.slice(0, 10).split("-").map(Number);
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  return `${parts[2]} ${months[(parts[1] || 1) - 1]} ${parts[0]}`;
}

export function fmtAgeMinutes(minutes?: number | null): string {
  if (minutes === null || minutes === undefined) return "tidak diketahui";
  if (minutes < 60) return `${Math.round(minutes)} menit`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} jam`;
  return `${Math.floor(hours / 24)} hari`;
}

export function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, header: string[], rows: unknown[][]): void {
  const lines = [header.map(csvEscape).join(","), ...rows.map((r) => r.map(csvEscape).join(","))];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
