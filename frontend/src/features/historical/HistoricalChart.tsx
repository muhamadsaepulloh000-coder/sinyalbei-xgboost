import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart2,
  Calendar,
  CandlestickChart,
  Maximize2,
  Minimize2,
  TrendingUp,
} from "lucide-react";
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type MouseEventParams,
  type Time,
} from "lightweight-charts";
import { fmtIdr, fmtInt, fmtSigned } from "../../api";
import { THEME_CHANGE_EVENT } from "../../theme";
import type { HistoryRecord } from "../../types";
import type { AnomalyMarker } from "./volume-anomaly";
import type { RangePreset } from "./history-range";
import { simpleMovingAverage } from "./moving-average";

export type ChartType = "candlestick" | "line" | "area" | "bar";

export interface ChartIndicators {
  volume: boolean;
  ma20: boolean;
  ma50: boolean;
  ma200: boolean;
}

interface ChartThemeColors {
  paper: string;
  ink: string;
  border: string;
  bull: string;
  bear: string;
  blue: string;
  warn: string;
  muted: string;
  violet: string;
}

function readChartColors(): ChartThemeColors {
  const fallback: ChartThemeColors = {
    paper: "#0a0d12",
    ink: "#a1a8b3",
    border: "#1c2330",
    bull: "#16c784",
    bear: "#ea3943",
    blue: "#00d5ff",
    warn: "#f0b90b",
    muted: "#a1a8b3",
    violet: "#a020f0",
  };
  if (typeof document === "undefined") return fallback;
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, key: keyof ChartThemeColors) =>
    styles.getPropertyValue(name).trim() || fallback[key];
  return {
    paper: read("--surface", "paper"),
    ink: read("--chart-muted", "ink"),
    border: read("--border", "border"),
    bull: read("--chart-bull", "bull"),
    bear: read("--chart-bear", "bear"),
    blue: read("--chart-navy", "blue"),
    warn: read("--chart-warn", "warn"),
    muted: read("--chart-slate", "muted"),
    violet: read("--violet", "violet"),
  };
}

function withAlpha(hex: string, alpha: number): string {
  const trimmed = hex.replace("#", "");
  if (trimmed.length !== 6) return hex;
  const r = parseInt(trimmed.slice(0, 2), 16);
  const g = parseInt(trimmed.slice(2, 4), 16);
  const b = parseInt(trimmed.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

interface TooltipState {
  x: number;
  y: number;
  record: HistoryRecord;
}

const CHART_PRESETS: { key: RangePreset; label: string }[] = [
  { key: "1M", label: "1M" },
  { key: "3M", label: "3M" },
  { key: "6M", label: "6M" },
  { key: "1Y", label: "1Y" },
  { key: "2Y", label: "2Y" },
  { key: "5Y", label: "5Y" },
  { key: "ALL", label: "All" },
];

interface HistoricalChartProps {
  records: HistoryRecord[];
  preset: RangePreset;
  onPresetChange: (preset: RangePreset) => void;
  onOpenCustomRange?: () => void;
  chartType: ChartType;
  indicators: ChartIndicators;
  fullscreen: boolean;
  onChartTypeChange: (type: ChartType) => void;
  onIndicatorsChange: (next: ChartIndicators) => void;
  onToggleFullscreen: () => void;
  anomalyMarkers?: AnomalyMarker[];
}

export const HistoricalChart: React.FC<HistoricalChartProps> = ({
  records,
  preset,
  onPresetChange,
  onOpenCustomRange,
  chartType,
  indicators,
  fullscreen,
  onChartTypeChange,
  onIndicatorsChange,
  onToggleFullscreen,
  anomalyMarkers,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [themeVersion, setThemeVersion] = useState(0);

  useEffect(() => {
    const handler = () => setThemeVersion((version) => version + 1);
    window.addEventListener(THEME_CHANGE_EVENT, handler);
    const observer = new MutationObserver(handler);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handler);
      observer.disconnect();
    };
  }, []);

  const maData = useMemo(
    () => ({
      ma20: simpleMovingAverage(records, 20),
      ma50: simpleMovingAverage(records, 50),
      ma200: simpleMovingAverage(records, 200),
    }),
    [records],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container || records.length === 0) return undefined;

    const colors = readChartColors();
    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight || 400,
      layout: {
        background: { type: ColorType.Solid, color: colors.paper },
        textColor: colors.ink,
        fontFamily: '"JetBrains Mono", "Inter", sans-serif',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: withAlpha(colors.border, 0.28), style: LineStyle.Dotted },
        horzLines: { color: withAlpha(colors.border, 0.55), style: LineStyle.Dashed },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: withAlpha(colors.blue, 0.55),
          labelBackgroundColor: colors.blue,
        },
        horzLine: {
          color: withAlpha(colors.blue, 0.55),
          labelBackgroundColor: colors.blue,
        },
      },
      rightPriceScale: {
        borderColor: withAlpha(colors.border, 0.65),
        scaleMargins: { top: 0.08, bottom: indicators.volume ? 0.24 : 0.08 },
      },
      timeScale: {
        borderColor: withAlpha(colors.border, 0.65),
        timeVisible: false,
        rightOffset: 2,
      },
      localization: {
        locale: "id-ID",
        priceFormatter: (price: number) => Math.round(price).toLocaleString("id-ID"),
      },
    });

    const mainOptions =
      chartType === "candlestick"
        ? ({
            upColor: colors.bull,
            downColor: colors.bear,
            borderUpColor: colors.bull,
            borderDownColor: colors.bear,
            wickUpColor: withAlpha(colors.bull, 0.85),
            wickDownColor: withAlpha(colors.bear, 0.85),
          } as const)
        : chartType === "bar"
          ? ({ upColor: colors.bull, downColor: colors.bear, thinBars: false } as const)
          : chartType === "area"
            ? ({
                lineColor: colors.blue,
                topColor: withAlpha(colors.blue, 0.3),
                bottomColor: withAlpha(colors.blue, 0.01),
                lineWidth: 2,
                priceLineColor: colors.blue,
                lastValueVisible: true,
              } as const)
            : ({
                color: colors.blue,
                lineWidth: 2,
                priceLineColor: colors.blue,
                lastValueVisible: true,
              } as const);

    const main =
      chartType === "candlestick"
        ? chart.addSeries(CandlestickSeries, mainOptions)
        : chartType === "bar"
          ? chart.addSeries(BarSeries, mainOptions)
          : chartType === "area"
            ? chart.addSeries(AreaSeries, mainOptions)
            : chart.addSeries(LineSeries, mainOptions);

    if (chartType === "candlestick" || chartType === "bar") {
      main.setData(
        records.map((record) => ({
          time: record.date as Time,
          open: record.open,
          high: record.high,
          low: record.low,
          close: record.close,
        })),
      );
    } else {
      main.setData(records.map((record) => ({ time: record.date as Time, value: record.close })));
    }

    if (anomalyMarkers && anomalyMarkers.length > 0) {
      createSeriesMarkers(
        main,
        anomalyMarkers.map((marker) => ({
          time: marker.date as Time,
          position: marker.direction === "high" ? ("aboveBar" as const) : ("belowBar" as const),
          color: marker.direction === "high" ? colors.warn : colors.muted,
          shape: "circle" as const,
          size: 1.2,
        })),
      );
    }

    if (indicators.volume) {
      const volume = chart.addSeries(HistogramSeries, {
        priceScaleId: "volume",
        priceFormat: { type: "volume" },
        lastValueVisible: false,
        priceLineVisible: false,
      });
      volume.setData(
        records.map((record) => ({
          time: record.date as Time,
          value: record.volume,
          color:
            record.close >= record.open
              ? withAlpha(colors.bull, 0.42)
              : withAlpha(colors.bear, 0.42),
        })),
      );
      chart.priceScale("volume").applyOptions({
        scaleMargins: { top: 0.78, bottom: 0 },
      });
    }

    const maDefinitions: { points: { time: string; value: number }[]; color: string }[] = [];
    if (indicators.ma20) maDefinitions.push({ points: maData.ma20, color: colors.warn });
    if (indicators.ma50) maDefinitions.push({ points: maData.ma50, color: colors.violet });
    if (indicators.ma200) maDefinitions.push({ points: maData.ma200, color: colors.muted });
    maDefinitions.forEach((definition) => {
      if (definition.points.length === 0) return;
      const line = chart.addSeries(LineSeries, {
        color: definition.color,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      line.setData(definition.points.map((point) => ({ time: point.time as Time, value: point.value })));
    });

    const recordMap = new Map(records.map((r) => [r.date, r]));
    const onCrosshairMove = (param: MouseEventParams) => {
      if (!param.time || !param.point) {
        setTooltip(null);
        return;
      }
      const record = recordMap.get(String(param.time));
      if (!record) {
        setTooltip(null);
        return;
      }
      setTooltip({ x: param.point.x, y: param.point.y, record });
    };
    chart.subscribeCrosshairMove(onCrosshairMove);

    const resizeObserver = new ResizeObserver(() => {
      chart.applyOptions({
        width: container.clientWidth,
        height: container.clientHeight,
      });
    });
    resizeObserver.observe(container);
    chart.timeScale().fitContent();

    return () => {
      resizeObserver.disconnect();
      chart.unsubscribeCrosshairMove(onCrosshairMove);
      chart.remove();
    };
  }, [records, chartType, indicators, maData, themeVersion]);

  const lastRecord = records[records.length - 1] ?? null;

  return (
    <div className={`ss-chart-card ${fullscreen ? "history-chart-fullscreen" : ""}`}>
      <div className="ss-chart-toolbar">
        <div className="ss-timeframe-group" role="group" aria-label="Pilih rentang waktu grafik">
          {CHART_PRESETS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`ss-tf-btn ${preset === item.key ? "is-active" : ""}`}
              aria-pressed={preset === item.key}
              onClick={() => onPresetChange(item.key)}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            className={`ss-tf-btn is-custom ${preset === "CUSTOM" ? "is-active" : ""}`}
            aria-pressed={preset === "CUSTOM"}
            onClick={() => onOpenCustomRange?.()}
          >
            <Calendar size={13} aria-hidden="true" />
            <span>Custom Range</span>
          </button>
        </div>

        <div className="ss-chart-actions">
          <div className="ss-chart-type-group" role="group" aria-label="Jenis grafik">
            {([
              ["line", "Line", <TrendingUp size={13} key="l" aria-hidden="true" />],
              ["candlestick", "Candlestick", <CandlestickChart size={13} key="c" aria-hidden="true" />],
              ["area", "Area", <Activity size={13} key="a" aria-hidden="true" />],
              ["bar", "Bar", <BarChart2 size={13} key="b" aria-hidden="true" />],
            ] as [ChartType, string, React.ReactNode][]).map(([type, label, icon]) => (
              <button
                key={type}
                type="button"
                className={`ss-type-btn ${chartType === type ? "is-active" : ""}`}
                aria-pressed={chartType === type}
                onClick={() => onChartTypeChange(type)}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className="ss-icon-square-btn"
            aria-label={fullscreen ? "Keluar layar penuh" : "Grafik layar penuh"}
            title={fullscreen ? "Keluar layar penuh" : "Grafik layar penuh"}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      <div className="ss-chart-legend-bar">
        <div className="ss-indicator-toggles" role="group" aria-label="Indikator grafik">
          <span className="ss-legend-static">
            <i className="ss-dot is-blue" aria-hidden="true" />
            Close Price
          </span>
          <button
            type="button"
            className={`ss-indicator-chip ${indicators.volume ? "is-on" : ""}`}
            aria-pressed={indicators.volume}
            onClick={() => onIndicatorsChange({ ...indicators, volume: !indicators.volume })}
          >
            <i className="ss-dot is-bull" aria-hidden="true" />
            Volume
          </button>
          <button
            type="button"
            className={`ss-indicator-chip ${indicators.ma20 ? "is-on" : ""}`}
            aria-pressed={indicators.ma20}
            onClick={() => onIndicatorsChange({ ...indicators, ma20: !indicators.ma20 })}
          >
            <i className="ss-dot is-amber" aria-hidden="true" />
            MA20
          </button>
          <button
            type="button"
            className={`ss-indicator-chip ${indicators.ma50 ? "is-on" : ""}`}
            aria-pressed={indicators.ma50}
            onClick={() => onIndicatorsChange({ ...indicators, ma50: !indicators.ma50 })}
          >
            <i className="ss-dot is-violet" aria-hidden="true" />
            MA50
          </button>
          <button
            type="button"
            className={`ss-indicator-chip ${indicators.ma200 ? "is-on" : ""}`}
            aria-pressed={indicators.ma200}
            onClick={() => onIndicatorsChange({ ...indicators, ma200: !indicators.ma200 })}
          >
            <i className="ss-dot is-slate" aria-hidden="true" />
            MA200
          </button>
        </div>

        {(tooltip?.record ?? lastRecord) && (
          <div className="ss-chart-mini-ohlc mono">
            {(() => {
              const bar = tooltip?.record ?? lastRecord;
              if (!bar) return null;
              return (
                <>
                  <span>O {fmtIdr(bar.open)}</span>
                  <span>H {fmtIdr(bar.high)}</span>
                  <span>L {fmtIdr(bar.low)}</span>
                  <span>C {fmtIdr(bar.close)}</span>
                </>
              );
            })()}
          </div>
        )}
      </div>

      <div className="ss-chart-canvas" ref={containerRef}>
        {records.length === 0 && (
          <div className="history-chart-empty">Tidak ada bar data pada rentang ini.</div>
        )}
        {tooltip && (
          <div
            className="ss-chart-tooltip mono"
            style={{
              left: Math.min(
                Math.max(tooltip.x + 14, 10),
                Math.max((containerRef.current?.clientWidth ?? 420) - 200, 10),
              ),
              top: Math.max(tooltip.y - 12, 10),
            }}
            role="status"
          >
            <strong>{tooltip.record.date}</strong>
            <div><span>O</span>{fmtIdr(tooltip.record.open)}</div>
            <div><span>H</span>{fmtIdr(tooltip.record.high)}</div>
            <div><span>L</span>{fmtIdr(tooltip.record.low)}</div>
            <div><span>C</span>{fmtIdr(tooltip.record.close)}</div>
            <div><span>Vol</span>{fmtInt(tooltip.record.volume)}</div>
            <div>
              <span>Δ</span>
              <b
                className={
                  tooltip.record.change_pct === null
                    ? ""
                    : tooltip.record.change_pct >= 0
                      ? "pos"
                      : "neg"
                }
              >
                {tooltip.record.change_pct === null ? "—" : fmtSigned(tooltip.record.change_pct, 2, "%")}
              </b>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
