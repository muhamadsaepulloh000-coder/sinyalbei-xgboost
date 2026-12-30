import React, { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { AppShell } from "./components/Shell/AppShell";
import { AppContext } from "./app-context";
import { VIEW_COMPONENTS } from "./pages";
import { parseRouteHash, type ViewId } from "./navigation";
import {
  beginResourceRequest,
  failResourceRequest,
  initialResourceState,
  succeedResourceRequest,
} from "./resource-state";
import type { ResourceState } from "./resource-state";
import type { AblationResponse, MetaResponse, RiskMode, SignalsResponse } from "./types";

export default function App() {
  const [view, setView] = useState<ViewId>("historical");
  const [selectedTicker, setSelectedTicker] = useState("BBCA");
  const [riskMode, setRiskMode] = useState<RiskMode>("konservatif");
  const [alpha, setAlpha] = useState(0.1);
  const [horizon, setHorizon] = useState(5);
  const [zBlock, setZBlock] = useState(2);
  const [ifBlock, setIfBlock] = useState(0.65);
  const [stockVersion, setStockVersion] = useState(0);
  const [metaResource, setMetaResource] = useState<ResourceState<MetaResponse>>(
    () => initialResourceState<MetaResponse>(),
  );
  const [signalsResource, setSignalsResource] = useState<ResourceState<SignalsResponse>>(
    () => initialResourceState<SignalsResponse>(),
  );
  const meta = metaResource.data;
  const signalsData = signalsResource.data;
  const [ablation, setAblation] = useState<AblationResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => current === message ? null : current), 2800);
  }, []);

  const refreshMeta = useCallback(async () => {
    setMetaResource((current) => beginResourceRequest(current));
    try {
      const nextMeta = await api.getMeta();
      setMetaResource((current) => succeedResourceRequest(current, nextMeta));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal memuat status sistem.";
      setMetaResource((current) => failResourceRequest(current, message));
      throw error;
    }
  }, []);

  const refreshSignals = useCallback(async () => {
    setSignalsResource((current) => beginResourceRequest(current));
    try {
      const nextSignals = await api.getSignals({ z_block: zBlock, if_block: ifBlock, risk_mode: riskMode });
      setSignalsResource((current) => succeedResourceRequest(current, nextSignals));
      if (nextSignals.signals.length > 0 && !nextSignals.signals.some((signal) => signal.ticker === selectedTicker)) {
        setSelectedTicker(nextSignals.signals[0].ticker);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal memuat sinyal.";
      setSignalsResource((current) => failResourceRequest(current, message));
      throw error;
    }
  }, [ifBlock, riskMode, selectedTicker, zBlock]);

  useEffect(() => {
    const loadRoute = () => {
      const route = parseRouteHash(window.location.hash);
      setView(route.view);
      if (route.ticker) setSelectedTicker(route.ticker);
    };
    loadRoute();
    window.addEventListener("hashchange", loadRoute);
    return () => window.removeEventListener("hashchange", loadRoute);
  }, []);

  useEffect(() => {
    void refreshMeta().catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : "Gagal memuat status sistem.");
    });
  }, [refreshMeta, showToast]);

  useEffect(() => {
    void refreshSignals().catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : "Gagal memuat sinyal.");
    });
  }, [refreshSignals, showToast]);

  useEffect(() => {
    if (view !== "backtest") return;
    void api.getAblation().then(setAblation).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : "Gagal memuat hasil backtest.");
    });
  }, [view, showToast]);

  useEffect(() => {
    if (!meta?.task.running) return;
    const timer = window.setInterval(() => {
      void Promise.all([refreshMeta(), refreshSignals()]).catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : "Gagal memperbarui status pipeline.");
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [meta?.task.running, refreshMeta, refreshSignals, showToast]);

  const navigate = useCallback((nextView: ViewId, anchor?: string, ticker?: string) => {
    if (ticker) setSelectedTicker(ticker);
    const query = ticker ? `?ticker=${encodeURIComponent(ticker)}` : "";
    window.location.hash = `#/${nextView}${query}`;
    setView(nextView);
    if (anchor) window.requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth" }));
  }, []);

  const selectTicker = useCallback((ticker: string) => setSelectedTicker(ticker), []);
  const bumpStockVersion = useCallback(() => setStockVersion((value) => value + 1), []);

  const context = useMemo(() => ({
    api,
    meta,
    metaError: metaResource.error,
    metaLoading: metaResource.loading,
    refreshMeta,
    signalsData,
    signalsLoading: signalsResource.loading,
    signalsError: signalsResource.error,
    refreshSignals,
    selectedTicker,
    selectTicker,
    riskMode,
    setRiskMode,
    alpha,
    setAlpha,
    horizon,
    setHorizon,
    zBlock,
    setZBlock,
    ifBlock,
    setIfBlock,
    stockVersion,
    bumpStockVersion,
    showToast,
    navigate,
    ablation,
  }), [
    meta, metaResource.error, metaResource.loading, refreshMeta, signalsData, refreshSignals,
    signalsResource.error, signalsResource.loading, selectedTicker, selectTicker,
    riskMode, alpha, horizon, zBlock, ifBlock, stockVersion, bumpStockVersion,
    showToast, navigate, ablation,
  ]);

  const Page = VIEW_COMPONENTS[view];
  const refreshQuote = useCallback(async () => {
    try {
      await api.refreshQuote(selectedTicker);
      bumpStockVersion();
      await Promise.all([refreshMeta(), refreshSignals()]);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal memperbarui harga.");
    }
  }, [bumpStockVersion, refreshMeta, refreshSignals, selectedTicker, showToast]);

  const syncMarket = useCallback(async () => {
    setSyncing(true);
    try {
      await api.triggerSync("all", 5, false);
      await refreshMeta();
      showToast("Sinkronisasi data dimulai.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Gagal memulai sinkronisasi.");
    } finally {
      setSyncing(false);
    }
  }, [refreshMeta, showToast]);

  return (
    <AppContext.Provider value={context}>
      <AppShell
        activeView={view}
        onNavigate={navigate}
        headerProps={{
          meta,
          ihsg: meta?.ihsg ?? null,
          onSyncClick: syncMarket,
          onRefreshClick: refreshQuote,
          refreshingQuote: false,
          syncing,
          showToast,
          onPipelineTriggered: () => void refreshMeta(),
        }}
      >
        <div className="app-page-host">
          {(metaResource.loading || signalsResource.loading || metaResource.error || signalsResource.error) && (
            <div className="page page-status">
              {(metaResource.loading || signalsResource.loading) && (
                <p className="app-data-status" role="status" aria-live="polite">
                  Memuat status pasar dan sinyal…
                </p>
              )}
              {metaResource.error && (
                <div className="alert alert-error app-data-error" role="alert">
                  <span>
                    Status sistem gagal dimuat. {meta ? "Data terakhir yang berhasil dimuat tetap ditampilkan." : "Status pasar belum tersedia."}
                  </span>
                  <button type="button" className="btn btn-sm" onClick={() => void refreshMeta().catch(() => undefined)}>
                    Coba lagi
                  </button>
                </div>
              )}
              {signalsResource.error && (
                <div className="alert alert-error app-data-error" role="alert">
                  <span>
                    Sinyal gagal dimuat. {signalsData ? "Hasil terakhir yang berhasil dimuat tetap ditampilkan." : "Daftar sinyal belum tersedia."}
                  </span>
                  <button type="button" className="btn btn-sm" onClick={() => void refreshSignals().catch(() => undefined)}>
                    Coba lagi
                  </button>
                </div>
              )}
            </div>
          )}
          <Page />
          {toast && <div className="toast" role="status">{toast}</div>}
        </div>
      </AppShell>
    </AppContext.Provider>
  );
}
