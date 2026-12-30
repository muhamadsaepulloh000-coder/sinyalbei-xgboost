import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BarChart3, Plus, X } from "lucide-react";
import {
  ColorType,
  LineSeries,
  LineStyle,
  createChart,
  type Time,
} from "lightweight-charts";
import { api } from "../../api";
import { groupBanksByCategory, type BankPickerOption } from "../../bank-picker-options";
import { THEME_CHANGE_EVENT } from "../../theme";
import type { HistoryInterval, HistoryRecord } from "../../types";

const DEFAULT_PEERS = ["BBCA", "BBRI", "BMRI", "BBNI", "BRIS", "BNGA"] as const;
const SERIES_COLORS = ["#3b82f6", "#f59e0b", "#10b981", "#a78bfa", "#f43f5e"];

interface MultiStockComparisonProps {
  baseTicker: string;
  baseRecords: HistoryRecord[];
  start: string | null;
  end: string | null;
  interval: HistoryInterval;
  bankOptions?: BankPickerOption[];
  onOpenScreener: () => void;
}

export const MultiStockComparison: React.FC<MultiStockComparisonProps> = ({
  baseTicker,
  baseRecords,
  start,
  end,
  interval,
  bankOptions = [],
  onOpenScreener,
}) => {
  const cleanBase = baseTicker.replace(/\.JK$/i, "").toUpperCase();
  const initialPeers = useMemo(() => {
    const others = DEFAULT_PEERS.filter((t) => t !== cleanBase);
    return [cleanBase, ...others.slice(0, 2)];
  }, [cleanBase]);

  const [selectedTickers, setSelectedTickers] = useState<string[]>(initialPeers);
  const [seriesMap, setSeriesMap] = useState<Record<string, HistoryRecord[]>>({});
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"pct" | "price">("pct");
  const [themeVersion, setThemeVersion] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const groupedBanks = useMemo(
    () => groupBanksByCategory(bankOptions.filter((b) => b.has_ohlcv)),
    [bankOptions],
  );

  useEffect(() => {
    setSelectedTickers((current) => {
      if (current.includes(cleanBase)) return current;
      return [cleanBase, ...current.filter((t) => t !== cleanBase).slice(0, 4)];
    });
  }, [cleanBase]);

  useEffect(() => {
    const handler = () => setThemeVersion((v) => v + 1);
    window.addEventListener(THEME_CHANGE_EVENT, handler);
    const observer = new MutationObserver(handler);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handler);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const peersToFetch = selectedTickers.filter((t) => t !== cleanBase);
    if (peersToFetch.length === 0) {
      setSeriesMap({ [cleanBase]: baseRecords });
      return undefined;
    }

    setLoading(true);
    Promise.allSettled(
      peersToFetch.map((ticker) => api.getStockHistory(ticker, { start, end, interval })),
    ).then((results) => {
      if (!alive) return;
      const next: Record<string, HistoryRecord[]> = { [cleanBase]: baseRecords };
      results.forEach((result, idx) => {
        if (result.status === "fulfilled") {
          next[peersToFetch[idx]] = result.value.records;
        }
      });
      setSeriesMap(next);
      setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [baseRecords, cleanBase, end, interval, selectedTickers, start]);

  const removeTicker = (ticker: string) => {
    setSelectedTickers((current) => (current.length <= 1 ? current : current.filter((t) => t !== ticker)));
  };

  const addTicker = (ticker: string) => {
    if (!ticker) return;
    setSelectedTickers((current) => {
      if (current.includes(ticker) || current.length >= 5) return current;
      return [...current, ticker];
    });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const styles = getComputedStyle(document.documentElement);
    const bg = styles.getPropertyValue("--surface").trim() || "#10192b";
    const text = styles.getPropertyValue("--chart-muted").trim() || "#8496b0";
    const border = styles.getPropertyValue("--border").trim() || "#1e2d47";

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight || 220,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor: text,
        fontFamily: '"JetBrains Mono", "Inter", sans-serif',
        fontSize: 10,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: border, style: LineStyle.Dashed },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
      localization: {
        locale: "id-ID",
        priceFormatter: (value: number) =>
          mode === "pct"
            ? `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`
            : Math.round(value).toLocaleString("id-ID"),
      },
    });

    let hasAnyPoint = false;
    selectedTickers.forEach((ticker, idx) => {
      const records = seriesMap[ticker] ?? [];
      if (records.length === 0) return;
      const firstClose = records[0].close;
      if (mode === "pct" && (!Number.isFinite(firstClose) || firstClose <= 0)) return;
      hasAnyPoint = true;
      const line = chart.addSeries(LineSeries, {
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      line.setData(
        records.map((r) => ({
          time: r.date as Time,
          value: mode === "pct" ? ((r.close - firstClose) / firstClose) * 100 : r.close,
        })),
      );
    });

    if (hasAnyPoint) chart.timeScale().fitContent();

    const observer = new ResizeObserver(() => {
      chart.applyOptions({
        width: container.clientWidth,
        height: container.clientHeight,
      });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, [mode, selectedTickers, seriesMap, themeVersion]);

  return (
    <section className="panel ss-compare-card" aria-label="Perbandingan Multi-Bank">
      <div className="ss-compare-head">
        <div>
          <div className="ss-compare-title-row">
            <BarChart3 size={16} className="ss-compare-icon" aria-hidden="true" />
            <h3>Multi-Stock Comparison</h3>
          </div>
          <p className="ss-compare-sub">Bandingkan hingga 5 bank BEI sekaligus pada rentang aktif</p>
        </div>

        <button type="button" className="ss-compare-cta" onClick={onOpenScreener}>
          <span>Screener</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </div>

      <div className="ss-compare-controls">
        <div className="ss-compare-chips" role="group" aria-label="Bank pembanding aktif">
          {selectedTickers.map((ticker, idx) => (
            <button
              key={ticker}
              type="button"
              className="ss-compare-chip is-active"
              title={selectedTickers.length > 1 ? `Hapus ${ticker}.JK` : "Minimal 1 saham"}
              onClick={() => removeTicker(ticker)}
            >
              <i
                className="ss-dot"
                style={{ background: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                aria-hidden="true"
              />
              <span className="mono">{ticker}</span>
              {selectedTickers.length > 1 && <X size={11} aria-hidden="true" />}
            </button>
          ))}

          {selectedTickers.length < 5 && groupedBanks.length > 0 && (
            <label className="ss-compare-add">
              <Plus size={12} aria-hidden="true" />
              <span className="sr-only">Tambah bank pembanding</span>
              <select
                value=""
                aria-label="Tambah bank pembanding dari seluruh bank BEI"
                onChange={(event) => addTicker(event.target.value)}
              >
                <option value="">Tambah bank…</option>
                {groupedBanks.map((group) => (
                  <optgroup key={group.category} label={`${group.category} (${group.members.length})`}>
                    {group.members
                      .filter((b) => !selectedTickers.includes(b.ticker))
                      .map((bank) => (
                        <option key={bank.ticker} value={bank.ticker}>
                          {bank.ticker} — {bank.company_name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="ss-compare-mode" role="group" aria-label="Skala perbandingan">
          <button
            type="button"
            className={mode === "pct" ? "is-active" : undefined}
            aria-pressed={mode === "pct"}
            onClick={() => setMode("pct")}
          >
            % Return
          </button>
          <button
            type="button"
            className={mode === "price" ? "is-active" : undefined}
            aria-pressed={mode === "price"}
            onClick={() => setMode("price")}
          >
            Harga
          </button>
        </div>
      </div>

      <div className="ss-compare-canvas-wrap">
        <div className="ss-compare-canvas" ref={containerRef} />
        {loading && <div className="ss-compare-loading">Memuat pembanding…</div>}
      </div>
    </section>
  );
};
