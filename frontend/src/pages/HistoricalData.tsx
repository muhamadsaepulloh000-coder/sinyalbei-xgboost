import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ChevronRight, Star } from "lucide-react";
import { api, errorMessage } from "../api";
import { useApp } from "../app-context";
import { resolveBankPickerOptions } from "../bank-picker-options";
import { BankDirectoryPanel } from "../features/historical/BankDirectoryPanel";
import { HistoricalChart, type ChartIndicators, type ChartType } from "../features/historical/HistoricalChart";
import { HistoricalTable } from "../features/historical/HistoricalTable";
import { DateRangeFilter, type CustomRangeValue } from "../features/historical/DateRangeFilter";
import { ExportManager } from "../features/historical/ExportManager";
import { MarketInsights } from "../features/historical/MarketInsights";
import { DataQualityPanel } from "../features/historical/DataQualityPanel";
import { StockHeader } from "../features/historical/StockHeader";
import { MultiStockComparison } from "../features/historical/MultiStockComparison";
import { presetRange, toIsoDate, type RangePreset } from "../features/historical/history-range";
import type { ViewId } from "../navigation";
import type { DataManagementResponse, HistoryInterval, StockHistoryResponse } from "../types";

const WATCHLIST_KEY = "stockscope-watchlist";
const DEFAULT_CUSTOM_RANGE: CustomRangeValue = { start: "", end: "" };

function normalizeTicker(value: string): string {
  const trimmed = value.trim().toUpperCase();
  return trimmed.endsWith(".JK") ? trimmed.slice(0, -3) : trimmed;
}

function loadWatchlist(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function LoadingSkeleton() {
  return (
    <div className="sinyalbei-loading-stack" role="status" aria-live="polite" aria-label="Memuat data historis">
      <span className="sinyalbei-skeleton ss-skel-hero" />
      <div className="ss-workspace-grid">
        <span className="sinyalbei-skeleton ss-skel-chart" />
        <div className="ss-side-stack">
          <span className="sinyalbei-skeleton ss-skel-side" />
          <span className="sinyalbei-skeleton ss-skel-side-sm" />
        </div>
      </div>
      <span className="sinyalbei-skeleton ss-skel-bar" />
      <span className="sinyalbei-skeleton ss-skel-table" />
      <span className="sr-only">Mengambil data historis dari server…</span>
    </div>
  );
}

const SUB_TABS: { id: ViewId; label: string }[] = [
  { id: "dashboard", label: "Overview" },
  { id: "historical", label: "Historical Data" },
  { id: "stock", label: "Riset Emiten" },
  { id: "prediction", label: "Analitik" },
  { id: "performance", label: "Performa Model" },
  { id: "backtest", label: "Backtest" },
];

export const HistoricalData: React.FC = () => {
  const { selectedTicker, selectTicker, signalsData, showToast, navigate } = useApp();
  const activeTicker = normalizeTicker(selectedTicker || "BBCA");
  const [preset, setPreset] = useState<RangePreset>("1Y");
  const [customRange, setCustomRange] = useState<CustomRangeValue>(DEFAULT_CUSTOM_RANGE);
  const [interval, setInterval] = useState<HistoryInterval>("daily");
  const [history, setHistory] = useState<StockHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestVersion, setRequestVersion] = useState(0);
  const [chartType, setChartType] = useState<ChartType>("area");
  const [indicators, setIndicators] = useState<ChartIndicators>({
    volume: true,
    ma20: false,
    ma50: false,
    ma200: false,
  });
  const [fullscreen, setFullscreen] = useState(false);
  const [watchlist, setWatchlist] = useState<string[]>(() => loadWatchlist());
  const [bankUniverse, setBankUniverse] = useState<DataManagementResponse | null>(null);
  const [bankUniverseLoading, setBankUniverseLoading] = useState(true);
  const filterBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    setBankUniverseLoading(true);
    api
      .getDataManagement()
      .then((result) => {
        if (alive) {
          setBankUniverse(result);
          setBankUniverseLoading(false);
        }
      })
      .catch(() => {
        if (alive) setBankUniverseLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const bankOptions = useMemo(
    () => resolveBankPickerOptions(bankUniverse?.tickers ?? null, signalsData?.signals ?? []),
    [bankUniverse?.tickers, signalsData?.signals],
  );

  const range = useMemo(
    () => presetRange(preset, new Date(), customRange),
    [customRange, preset],
  );

  const queryError = useMemo(() => {
    if (preset === "CUSTOM") {
      if (!customRange.start || !customRange.end) return "Pilih tanggal mulai dan tanggal akhir.";
      if (customRange.start > customRange.end) return "Tanggal mulai tidak boleh setelah tanggal akhir.";
    }
    return null;
  }, [customRange, preset]);

  useEffect(() => {
    if (queryError) {
      setHistory(null);
      setError(queryError);
      setLoading(false);
      return;
    }

    let alive = true;
    setLoading(true);
    setError(null);

    api
      .getStockHistory(activeTicker, {
        start: range.start,
        end: range.end,
        interval,
      })
      .then((response) => {
        if (!alive) return;
        setHistory(response);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (!alive) return;
        setHistory(null);
        setError(errorMessage(reason, `Data historis ${activeTicker} gagal dimuat.`));
        setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [activeTicker, interval, queryError, range.end, range.start, requestVersion]);

  const handleRefresh = useCallback(() => {
    setRequestVersion((version) => version + 1);
  }, []);

  const isWatchlisted = watchlist.includes(activeTicker);
  const toggleWatchlist = useCallback(() => {
    setWatchlist((current) => {
      const exists = current.includes(activeTicker);
      const next = exists ? current.filter((t) => t !== activeTicker) : [...current, activeTicker];
      try {
        window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      showToast(
        exists
          ? `${activeTicker}.JK dihapus dari watchlist lokal.`
          : `${activeTicker}.JK ditambahkan ke watchlist lokal.`,
      );
      return next;
    });
  }, [activeTicker, showToast]);

  const handleOpenCustomRange = useCallback(() => {
    filterBarRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    const startInput = filterBarRef.current?.querySelector('input[type="date"]') as HTMLInputElement | null;
    startInput?.focus();
  }, []);

  const lastDate = history?.quality.last_date || history?.quote.as_of_date || toIsoDate(new Date());

  return (
    <div className="ss-page">
      <div className="ss-breadcrumb-row">
        <nav className="ss-breadcrumb" aria-label="Breadcrumb">
          <button type="button" onClick={() => navigate("dashboard")}>Home</button>
          <ChevronRight size={13} aria-hidden="true" />
          <span>Data Historis</span>
          <ChevronRight size={13} aria-hidden="true" />
          <strong className="mono">{activeTicker}.JK</strong>
        </nav>

        <button
          type="button"
          className={`ss-watchlist-btn ${isWatchlisted ? "is-saved" : ""}`}
          onClick={toggleWatchlist}
          aria-pressed={isWatchlisted}
        >
          <Star size={14} fill={isWatchlisted ? "currentColor" : "none"} aria-hidden="true" />
          <span>{isWatchlisted ? "Di Watchlist" : "Tambah ke Watchlist"}</span>
        </button>
      </div>

      <BankDirectoryPanel
        banks={bankOptions}
        activeTicker={activeTicker}
        loading={bankUniverseLoading}
        onSelectTicker={(ticker) => {
          selectTicker(ticker);
          navigate("historical", undefined, ticker);
        }}
      />

      {loading && !history && <LoadingSkeleton />}

      {!loading && error && (
        <div className="sinyalbei-error panel" role="alert">
          <div className="sinyalbei-error-icon">
            <AlertCircle size={20} aria-hidden="true" />
          </div>
          <div>
            <strong>Gagal memuat data historis {activeTicker}.JK</strong>
            <p>{error}</p>
            <button type="button" className="btn btn-sm" onClick={handleRefresh}>
              Coba lagi
            </button>
          </div>
        </div>
      )}

      {history && (
        <div className="ss-workspace">
          <StockHeader history={history} refreshing={loading} onRefresh={handleRefresh} />

          <nav className="ss-subtabs" aria-label="Tab analisis emiten">
            {SUB_TABS.map((tab) => {
              const active = tab.id === "historical";
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`ss-subtab ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => navigate(tab.id, undefined, activeTicker)}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="ss-workspace-grid">
            <section className="panel ss-chart-panel" aria-label="Grafik harga historis">
              <HistoricalChart
                records={history.records}
                preset={preset}
                onPresetChange={setPreset}
                onOpenCustomRange={handleOpenCustomRange}
                chartType={chartType}
                indicators={indicators}
                fullscreen={fullscreen}
                onChartTypeChange={setChartType}
                onIndicatorsChange={setIndicators}
                onToggleFullscreen={() => setFullscreen((value) => !value)}
              />
            </section>

            <div className="ss-side-stack">
              <MarketInsights insights={history.insights} />
              <DataQualityPanel quality={history.quality} />
            </div>
          </div>

          <div className="panel ss-action-strip" ref={filterBarRef}>
            <DateRangeFilter
              preset={preset}
              custom={customRange}
              effectiveStart={range.start ?? history.records[0]?.date ?? null}
              effectiveEnd={range.end ?? history.records[history.records.length - 1]?.date ?? null}
              interval={interval}
              onPresetChange={setPreset}
              onCustomChange={setCustomRange}
              onIntervalChange={setInterval}
              maxDate={lastDate}
            />
            <ExportManager
              history={history}
              onExported={showToast}
              onRefresh={handleRefresh}
              refreshing={loading}
            />
          </div>

          <div className="ss-bottom-grid">
            <HistoricalTable records={history.records} />
            <MultiStockComparison
              baseTicker={activeTicker}
              baseRecords={history.records}
              start={range.start}
              end={range.end}
              interval={interval}
              bankOptions={bankOptions}
              onOpenScreener={() => navigate("screener")}
            />
          </div>
        </div>
      )}
    </div>
  );
};
