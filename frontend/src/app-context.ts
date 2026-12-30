import { createContext, useContext } from "react";
import { api } from "./api";
import type { ViewId } from "./navigation";
import type { AblationResponse, MetaResponse, RiskMode, SignalsResponse } from "./types";

export { api };

export interface AppContextValue {
  api: typeof api;
  meta: MetaResponse | null;
  metaError: string | null;
  metaLoading: boolean;
  refreshMeta: () => Promise<void>;
  signalsData: SignalsResponse | null;
  signalsLoading: boolean;
  signalsError: string | null;
  refreshSignals: () => Promise<void>;
  selectedTicker: string;
  selectTicker: (ticker: string) => void;
  riskMode: RiskMode;
  setRiskMode: (mode: RiskMode) => void;
  alpha: number;
  setAlpha: (value: number) => void;
  horizon: number;
  setHorizon: (value: number) => void;
  zBlock: number;
  setZBlock: (value: number) => void;
  ifBlock: number;
  setIfBlock: (value: number) => void;
  stockVersion: number;
  bumpStockVersion: () => void;
  showToast: (message: string) => void;
  navigate: (view: ViewId, anchor?: string, ticker?: string) => void;
  ablation: AblationResponse | null;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp harus dipakai di dalam AppContext.Provider.");
  return ctx;
}
