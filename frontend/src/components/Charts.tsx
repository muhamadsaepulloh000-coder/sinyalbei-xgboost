import React, { useEffect, useRef, useState } from "react";
import type { AnomalyRow, BacktestPoint, CalibrationResponse, OhlcvBar, SignalItem } from "../types";
import { fmtIdr, fmtNum, fmtShortDate, fmtSigned } from "../api";
import { THEME_CHANGE_EVENT } from "../theme";

interface ChartColors {
  ink: string;
  muted: string;
  grid: string;
  axis: string;
  surface: string;
  navy: string;
  navyFill: string;
  navyEdge: string;
  navyHatch: string;
  bull: string;
  bullSoft: string;
  bear: string;
  bearSoft: string;
  warn: string;
  slate: string;
  teal: string;
  forecastZone: string;
  hoverLine: string;
  bearZone: string;
  warnZone: string;
  barQ: string;
  barOther: string;
  dotNeutral: string;
}

const FALLBACK_COLORS: ChartColors = {
  ink: "#e9eff7",
  muted: "#9fb0c5",
  grid: "rgba(148, 163, 184, 0.16)",
  axis: "#3c4d66",
  surface: "#0e1522",
  navy: "#6ea8fe",
  navyFill: "rgba(110, 168, 254, 0.16)",
  navyEdge: "rgba(110, 168, 254, 0.5)",
  navyHatch: "rgba(110, 168, 254, 0.12)",
  bull: "#34d399",
  bullSoft: "rgba(52, 211, 153, 0.45)",
  bear: "#f87171",
  bearSoft: "rgba(248, 113, 113, 0.42)",
  warn: "#fbbf24",
  slate: "#94a3b8",
  teal: "#22d3ee",
  forecastZone: "rgba(148, 163, 184, 0.08)",
  hoverLine: "#94a3b8",
  bearZone: "rgba(248, 113, 113, 0.08)",
  warnZone: "rgba(251, 191, 36, 0.07)",
  barQ: "rgba(248, 113, 113, 0.6)",
  barOther: "rgba(110, 168, 254, 0.65)",
  dotNeutral: "rgba(148, 163, 184, 0.55)",
};

function readChartColors(): ChartColors {
  if (typeof window === "undefined") return FALLBACK_COLORS;
  const style = window.getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => {
    const value = style.getPropertyValue(name).trim();
    return value || fallback;
  };
  return {
    ink: read("--chart-ink", FALLBACK_COLORS.ink),
    muted: read("--chart-muted", FALLBACK_COLORS.muted),
    grid: read("--chart-grid", FALLBACK_COLORS.grid),
    axis: read("--chart-axis", FALLBACK_COLORS.axis),
    surface: read("--chart-surface", FALLBACK_COLORS.surface),
    navy: read("--chart-navy", FALLBACK_COLORS.navy),
    navyFill: read("--chart-navy-fill", FALLBACK_COLORS.navyFill),
    navyEdge: read("--chart-navy-edge", FALLBACK_COLORS.navyEdge),
    navyHatch: read("--chart-navy-hatch", FALLBACK_COLORS.navyHatch),
    bull: read("--chart-bull", FALLBACK_COLORS.bull),
    bullSoft: read("--chart-bull-soft", FALLBACK_COLORS.bullSoft),
    bear: read("--chart-bear", FALLBACK_COLORS.bear),
    bearSoft: read("--chart-bear-soft", FALLBACK_COLORS.bearSoft),
    warn: read("--chart-warn", FALLBACK_COLORS.warn),
    slate: read("--chart-slate", FALLBACK_COLORS.slate),
    teal: read("--chart-teal", FALLBACK_COLORS.teal),
    forecastZone: read("--chart-forecast-zone", FALLBACK_COLORS.forecastZone),
    hoverLine: read("--chart-hover-line", FALLBACK_COLORS.hoverLine),
    bearZone: read("--chart-bear-zone", FALLBACK_COLORS.bearZone),
    warnZone: read("--chart-warn-zone", FALLBACK_COLORS.warnZone),
    barQ: read("--chart-bar-q", FALLBACK_COLORS.barQ),
    barOther: read("--chart-bar-other", FALLBACK_COLORS.barOther),
    dotNeutral: read("--chart-dot-neutral", FALLBACK_COLORS.dotNeutral),
  };
}

function useChartColors(): ChartColors {
  const [colors, setColors] = useState<ChartColors>(() => readChartColors());
  useEffect(() => {
    const update = () => setColors(readChartColors());
    update();
    window.addEventListener(THEME_CHANGE_EVENT, update);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, update);
      observer.disconnect();
    };
  }, []);
  return colors;
}

const FONT_SANS = '12px "IBM Plex Sans", "Segoe UI", system-ui, sans-serif';
const FONT_MONO = '11px "IBM Plex Mono", "Cascadia Mono", Consolas, monospace';

function setupCanvas(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(240, Math.floor(rect.width));
  const height = Math.max(140, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
    canvas.width = width * dpr;
    canvas.height = height * dpr;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function niceSteps(min: number, max: number, count = 5) {
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = norm > 5 ? 10 * mag : norm > 2 ? 5 * mag : norm > 1 ? 2 * mag : mag;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.5; v += step) ticks.push(v);
  return { ticks, min: Math.min(min, ticks[0]), max: Math.max(max, ticks[ticks.length - 1]) };
}

function useResizeTick() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let t: number | undefined;
    const onResize = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setTick((v) => v + 1), 120);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.clearTimeout(t);
    };
  }, []);
  return tick;
}

export const PriceVolumeCpChart: React.FC<{
  ohlcv: OhlcvBar[];
  signal: SignalItem | null;
  windowBars: number;
  hollowMode: boolean;
  zBlock: number;
  zWarn: number;
}> = ({ ohlcv, signal, windowBars, hollowMode, zBlock, zWarn }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const resizeTick = useResizeTick();

  const colors = useChartColors();
  const history = ohlcv.slice(-windowBars);
  const horizon = signal ? signal.horizon_days : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || history.length === 0) return;
    const { ctx, width, height } = setupCanvas(canvas);

    const padL = width < 520 ? 52 : 68;
    const padR = 18;
    const padT = 18;
    const padB = 28;
    const splitGap = 30;
    const plotW = width - padL - padR;
    const usableH = height - padT - padB - splitGap;
    const priceH = Math.round(usableH * 0.7);
    const volTop = padT + priceH + splitGap;
    const volH = usableH - priceH;

    const totalSlots = history.length + horizon;
    const slotW = plotW / Math.max(1, totalSlots);
    const candleW = Math.max(2.5, Math.min(11, slotW * 0.64));
    const slotX = (i: number) => padL + i * slotW + slotW / 2;

    const spot = history[history.length - 1].close_price;
    const forecastPts = signal
      ? Array.from({ length: horizon }, (_, idx) => {
          const k = idx + 1;
          const t = Math.pow(k / horizon, 0.85);
          const bs = Math.pow(k / horizon, 0.58);
          const medPct = signal.pred_return_pct * t;
          const lowPct = medPct - (signal.pred_return_pct - signal.cp_lower_pct) * bs;
          const highPct = medPct + (signal.cp_upper_pct - signal.pred_return_pct) * bs;
          return {
            step: k,
            med: spot * (1 + medPct / 100),
            low: Math.max(50, spot * (1 + lowPct / 100)),
            high: spot * (1 + highPct / 100),
            medPct,
          };
        })
      : [];

    let pMin = Infinity;
    let pMax = -Infinity;
    history.forEach((b) => {
      if (b.low_price < pMin) pMin = b.low_price;
      if (b.high_price > pMax) pMax = b.high_price;
    });
    forecastPts.forEach((fp) => {
      if (fp.low < pMin) pMin = fp.low;
      if (fp.high > pMax) pMax = fp.high;
    });
    const padPrice = (pMax - pMin) * 0.14;
    const pScale = niceSteps(Math.max(50, pMin - padPrice), pMax + padPrice, 5);
    const priceY = (val: number) => padT + priceH - ((val - pScale.min) / (pScale.max - pScale.min)) * priceH;

    ctx.fillStyle = colors.surface;
    ctx.fillRect(0, 0, width, height);

    const forecastZoneX = padL + history.length * slotW;
    if (horizon > 0) {
      ctx.fillStyle = colors.forecastZone;
      ctx.fillRect(forecastZoneX, padT, width - padR - forecastZoneX, priceH);
    }

    // Price grid & Y ticks
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.font = FONT_MONO;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    pScale.ticks.forEach((tick) => {
      const y = Math.round(priceY(tick)) + 0.5;
      if (y < padT - 4 || y > padT + priceH + 4) return;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillText(fmtIdr(tick), padL - 8, y);
    });

    if (horizon > 0 && signal) {
      ctx.save();
      ctx.strokeStyle = colors.axis;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(forecastZoneX) + 0.5, padT);
      ctx.lineTo(Math.round(forecastZoneX) + 0.5, volTop + volH);
      ctx.stroke();
      ctx.restore();

      const lastX = slotX(history.length - 1);
      const lastY = priceY(spot);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      forecastPts.forEach((fp, i) => ctx.lineTo(slotX(history.length + i), priceY(fp.high)));
      for (let i = forecastPts.length - 1; i >= 0; i--) ctx.lineTo(slotX(history.length + i), priceY(forecastPts[i].low));
      ctx.closePath();
      ctx.fillStyle = colors.navyFill;
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.strokeStyle = colors.navyHatch;
      ctx.lineWidth = 1;
      for (let hx = forecastZoneX - priceH; hx < width; hx += 9) {
        ctx.beginPath();
        ctx.moveTo(hx, padT + priceH);
        ctx.lineTo(hx + priceH, padT);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = colors.navyEdge;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      forecastPts.forEach((fp, i) => ctx.lineTo(slotX(history.length + i), priceY(fp.high)));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      forecastPts.forEach((fp, i) => ctx.lineTo(slotX(history.length + i), priceY(fp.low)));
      ctx.stroke();

      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = colors.navy;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      forecastPts.forEach((fp, i) => ctx.lineTo(slotX(history.length + i), priceY(fp.med)));
      ctx.stroke();
      ctx.restore();

      const endFp = forecastPts[forecastPts.length - 1];
      ctx.fillStyle = colors.navy;
      ctx.beginPath();
      ctx.arc(slotX(history.length + horizon - 1), priceY(endFp.med), 3.5, 0, Math.PI * 2);
      ctx.fill();

      if (width >= 520) {
        ctx.font = FONT_SANS;
        ctx.fillStyle = colors.navy;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(`Proyeksi H+${horizon}`, width - padR - 4, padT + 14);
      }
    }

    // Candlesticks
    history.forEach((bar, i) => {
      const cx = Math.round(slotX(i)) + 0.5;
      const isUp = bar.close_price >= bar.open_price;
      const color = isUp ? colors.bull : colors.bear;
      const yH = priceY(bar.high_price);
      const yL = priceY(bar.low_price);
      const yO = priceY(bar.open_price);
      const yC = priceY(bar.close_price);
      const top = Math.min(yO, yC);
      const bh = Math.max(1.5, Math.abs(yC - yO));

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, yH);
      ctx.lineTo(cx, yL);
      ctx.stroke();

      if (hollowMode && isUp) {
        ctx.fillStyle = colors.surface;
        ctx.fillRect(cx - candleW / 2, top, candleW, bh);
        ctx.strokeRect(cx - candleW / 2, top, candleW, bh);
      } else {
        ctx.fillStyle = color;
        ctx.fillRect(cx - candleW / 2, top, candleW, bh);
      }
    });

    ctx.strokeStyle = colors.axis;
    ctx.beginPath();
    ctx.moveTo(padL, padT + priceH + 0.5);
    ctx.lineTo(width - padR, padT + priceH + 0.5);
    ctx.stroke();

    // Volume sub-chart (lembar -> displayed in jt/rb for IDX readability)
    const maxVol = Math.max(...history.map((b) => Math.max(b.volume, b.ma20_vol * 1.1)), 1);
    const volY = (v: number) => volTop + volH - (v / (maxVol * 1.12)) * volH;

    ctx.font = FONT_SANS;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText("Volume harian (lembar) dan deteksi anomali", padL, volTop - 4);

    ctx.font = FONT_MONO;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    [0, maxVol * 0.5, maxVol].forEach((val) => {
      const y = Math.round(volY(val)) + 0.5;
      ctx.strokeStyle = colors.grid;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillStyle = colors.muted;
      const lbl =
        val >= 1e9 ? `${fmtNum(val / 1e9, 1)} M` : val >= 1e6 ? `${fmtNum(val / 1e6, 0)} jt` : val >= 1e3 ? `${Math.round(val / 1e3)} rb` : "0";
      ctx.fillText(lbl, padL - 8, y);
    });

    history.forEach((bar, i) => {
      const cx = slotX(i);
      const yTop = volY(bar.volume);
      const hBar = Math.max(1, volTop + volH - yTop);
      const az = Math.abs(bar.vol_zscore);
      const isBlocked = az >= zBlock;
      const isWarn = !isBlocked && az >= zWarn;
      ctx.fillStyle = isBlocked ? colors.bear : isWarn ? colors.warn : bar.close_price >= bar.open_price ? colors.bullSoft : colors.bearSoft;
      ctx.fillRect(cx - candleW / 2, yTop, candleW, hBar);

      if (isBlocked || isWarn) {
        const ty = Math.max(volTop + 4, yTop - 6);
        ctx.fillStyle = isBlocked ? colors.bear : colors.warn;
        ctx.beginPath();
        ctx.moveTo(cx, ty - 4);
        ctx.lineTo(cx - 3.5, ty + 2);
        ctx.lineTo(cx + 3.5, ty + 2);
        ctx.closePath();
        ctx.fill();
      }
    });

    ctx.strokeStyle = colors.navy;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    history.forEach((bar, i) => {
      const x = slotX(i);
      const y = volY(bar.ma20_vol);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.strokeStyle = colors.axis;
    ctx.beginPath();
    ctx.moveTo(padL, volTop + volH + 0.5);
    ctx.lineTo(width - padR, volTop + volH + 0.5);
    ctx.stroke();

    ctx.font = FONT_MONO;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const stride = Math.max(6, Math.ceil(totalSlots / (width < 520 ? 4 : 7)));
    for (let i = 0; i < history.length; i += stride) {
      ctx.fillText(fmtShortDate(history[i].trade_date), slotX(i), volTop + volH + 8);
    }
    if (horizon > 0) {
      ctx.fillStyle = colors.navy;
      ctx.fillText(`H+${horizon}`, slotX(history.length + horizon - 1), volTop + volH + 8);
    }

    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < history.length) {
      const hx = Math.round(slotX(hoverIdx)) + 0.5;
      ctx.save();
      ctx.strokeStyle = colors.hoverLine;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, volTop + volH);
      ctx.stroke();
      ctx.restore();
    }
  }, [history, signal, horizon, hollowMode, zBlock, zWarn, hoverIdx, resizeTick, colors]);

  const activeBar = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < history.length ? history[hoverIdx] : null;

  return (
    <>
      <div className="chart-readout" id="chart-readout" aria-live="polite">
        {activeBar ? (
          <>
            <strong>{fmtShortDate(activeBar.trade_date)}</strong>
            <span>O {fmtIdr(activeBar.open_price)}</span>
            <span>H {fmtIdr(activeBar.high_price)}</span>
            <span>L {fmtIdr(activeBar.low_price)}</span>
            <span>C {fmtIdr(activeBar.close_price)}</span>
            <span>Vol {fmtIdr(activeBar.volume)}</span>
            <span>Z {fmtSigned(activeBar.vol_zscore)}σ</span>
          </>
        ) : (
          <span>Sorot grafik atau tekan panah kiri/kanan untuk menampilkan nilai OHLC, volume, dan Z-score aktual.</span>
        )}
      </div>
      <div className="canvas-wrap canvas-wrap-price">
        <canvas
          id="main-price-canvas"
          ref={canvasRef}
          className="canvas-price"
          tabIndex={0}
          aria-label="Grafik candlestick historis BEI, garis proyeksi XGBoost, pita interval Conformal Prediction, dan deteksi anomali volume."
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const padL = rect.width < 520 ? 52 : 68;
            const plotW = rect.width - padL - 18;
            const totalSlots = history.length + horizon;
            const idx = Math.floor(((e.clientX - rect.left) - padL) / (plotW / Math.max(1, totalSlots)));
            if (idx >= 0 && idx < history.length) setHoverIdx(idx);
          }}
          onMouseLeave={() => setHoverIdx(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              setHoverIdx((prev) => (prev === null ? history.length - 1 : Math.max(0, prev - 1)));
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              setHoverIdx((prev) => (prev === null ? history.length - 1 : Math.min(history.length - 1, prev + 1)));
            }
          }}
        />
      </div>
      <details className="chart-data-details">
        <summary>Lihat data OHLCV numerik (10 sesi terakhir)</summary>
        <div className="table-scroll">
          <table className="data-table">
            <caption className="sr-only">Data OHLCV dan anomali volume untuk sepuluh sesi perdagangan terakhir</caption>
            <thead>
              <tr>
                <th scope="col">Tanggal</th>
                <th scope="col" className="num">Buka</th>
                <th scope="col" className="num">Tertinggi</th>
                <th scope="col" className="num">Terendah</th>
                <th scope="col" className="num">Tutup</th>
                <th scope="col" className="num">Volume</th>
                <th scope="col" className="num">Z-score</th>
              </tr>
            </thead>
            <tbody>
              {history.slice(-10).reverse().map((bar) => (
                <tr key={bar.trade_date}>
                  <th scope="row">{fmtShortDate(bar.trade_date)}</th>
                  <td className="num">{fmtIdr(bar.open_price)}</td>
                  <td className="num">{fmtIdr(bar.high_price)}</td>
                  <td className="num">{fmtIdr(bar.low_price)}</td>
                  <td className="num">{fmtIdr(bar.close_price)}</td>
                  <td className="num">{fmtNum(bar.volume, 0)}</td>
                  <td className="num">{fmtSigned(bar.vol_zscore)}σ</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
};

export const CalibrationCurveChart: React.FC<{ data: CalibrationResponse }> = ({ data }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const resizeTick = useResizeTick();

  const colors = useChartColors();
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || data.points.length === 0) return;
    const { ctx, width, height } = setupCanvas(canvas);
    const padL = 52;
    const padR = 24;
    const padT = 20;
    const padB = 42;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const vals = data.points.flatMap((p) => [p.target_pct, p.split_cp_pct, p.sliding_cp_pct]);
    const minV = Math.max(40, Math.floor(Math.min(...vals) / 5) * 5 - 5);
    const maxV = Math.min(100, Math.ceil(Math.max(...vals) / 5) * 5 + 2);
    const xPos = (v: number) => padL + ((v - minV) / (maxV - minV)) * plotW;
    const yPos = (v: number) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

    ctx.strokeStyle = colors.grid;
    ctx.font = FONT_MONO;
    ctx.fillStyle = colors.muted;
    for (let v = minV; v <= maxV; v += 5) {
      const y = Math.round(yPos(v)) + 0.5;
      const x = Math.round(xPos(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(`${v}%`, padL - 8, y);
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(`${v}%`, x, padT + plotH + 8);
    }

    ctx.save();
    ctx.strokeStyle = colors.axis;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(xPos(minV), yPos(minV));
    ctx.lineTo(xPos(maxV), yPos(maxV));
    ctx.stroke();
    ctx.restore();

    // Split CP
    ctx.save();
    ctx.strokeStyle = colors.warn;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    data.points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xPos(p.target_pct), yPos(p.split_cp_pct));
      else ctx.lineTo(xPos(p.target_pct), yPos(p.split_cp_pct));
    });
    ctx.stroke();
    ctx.restore();
    data.points.forEach((p) => {
      const x = xPos(p.target_pct);
      const y = yPos(p.split_cp_pct);
      ctx.fillStyle = colors.surface;
      ctx.strokeStyle = colors.warn;
      ctx.lineWidth = 2;
      ctx.fillRect(x - 4, y - 4, 8, 8);
      ctx.strokeRect(x - 4, y - 4, 8, 8);
    });

    // Sliding-Window CP
    ctx.strokeStyle = colors.navy;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    data.points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xPos(p.target_pct), yPos(p.sliding_cp_pct));
      else ctx.lineTo(xPos(p.target_pct), yPos(p.sliding_cp_pct));
    });
    ctx.stroke();
    data.points.forEach((p) => {
      ctx.fillStyle = colors.navy;
      ctx.beginPath();
      ctx.arc(xPos(p.target_pct), yPos(p.sliding_cp_pct), 4.5, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.font = FONT_SANS;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "center";
    ctx.fillText("Target cakupan teoretis (1 − α)", padL + plotW / 2, height - 12);
  }, [data, resizeTick, colors]);

  return <canvas ref={ref} className="canvas-md" aria-label="Kurva kalibrasi cakupan empiris Split CP dan Sliding-Window CP" />;
};

export const NonconformityHistChart: React.FC<{ residuals: number[]; alpha: number }> = ({ residuals, alpha }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const resizeTick = useResizeTick();

  const colors = useChartColors();
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || residuals.length === 0) return;
    const { ctx, width, height } = setupCanvas(canvas);
    const padL = 46;
    const padR = 20;
    const padT = 26;
    const padB = 42;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const sorted = [...residuals].sort((a, b) => a - b);
    const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] || 12;
    const maxBin = Math.max(8, Math.ceil(p99));
    const numBins = 20;
    const binSize = maxBin / numBins;
    const counts = new Array(numBins).fill(0);
    residuals.forEach((s) => {
      counts[Math.min(numBins - 1, Math.floor(s / binSize))]++;
    });
    const maxCount = Math.max(...counts, 1);

    const qIdx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((1 - alpha) * (sorted.length + 1)) - 1));
    const qHat = sorted[qIdx];

    const xPos = (val: number) => padL + (Math.min(maxBin, val) / maxBin) * plotW;
    const yPos = (c: number) => padT + plotH - (c / (maxCount * 1.12)) * plotH;

    ctx.strokeStyle = colors.grid;
    ctx.font = FONT_MONO;
    ctx.fillStyle = colors.muted;
    [0, Math.round(maxCount / 2), maxCount].forEach((c) => {
      const y = Math.round(yPos(c)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(String(c), padL - 8, y);
    });

    const barW = plotW / numBins;
    counts.forEach((c, i) => {
      const start = i * binSize;
      const y = yPos(c);
      ctx.fillStyle = start >= qHat ? colors.barQ : colors.barOther;
      ctx.fillRect(padL + i * barW + 1, y, Math.max(1, barW - 2), Math.max(0, padT + plotH - y));
    });

    const qx = Math.round(xPos(qHat)) + 0.5;
    ctx.strokeStyle = colors.bear;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(qx, padT - 4);
    ctx.lineTo(qx, padT + plotH);
    ctx.stroke();

    ctx.font = FONT_SANS;
    ctx.fillStyle = colors.bear;
    ctx.textAlign = qx > width - 140 ? "right" : "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(`q̂(α=${fmtNum(alpha, 2)}) = ±${fmtNum(qHat, 2)}%`, qx + (qx > width - 140 ? -6 : 6), padT + 4);

    ctx.font = FONT_MONO;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = 0; i <= 4; i++) {
      const v = (maxBin * i) / 4;
      ctx.fillText(`${fmtNum(v, 1)}%`, xPos(v), padT + plotH + 8);
    }
    ctx.font = FONT_SANS;
    ctx.fillText("Skor nonconformity OOS |y − ŷ|", padL + plotW / 2, height - 12);
  }, [residuals, alpha, resizeTick, colors]);

  return <canvas ref={ref} className="canvas-md" aria-label="Histogram skor nonconformity residual model OOS" />;
};

export const AnomalyScatterChart: React.FC<{
  events: AnomalyRow[];
  zBlock: number;
  zWarn: number;
  ifBlock: number;
}> = ({ events, zBlock, zWarn, ifBlock }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const resizeTick = useResizeTick();

  const colors = useChartColors();
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || events.length === 0) return;
    const { ctx, width, height } = setupCanvas(canvas);
    const padL = 52;
    const padR = 24;
    const padT = 20;
    const padB = 42;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const zs = events.map((e) => e.vol_zscore_20);
    const rs = events.map((e) => Math.abs(e.change_pct));
    const xMin = Math.min(-1.5, Math.floor(Math.min(...zs)) - 0.3);
    const xMax = Math.max(zBlock + 1.5, Math.ceil(Math.max(...zs)) + 0.5);
    const yMax = Math.max(6, Math.ceil(Math.max(...rs)) + 1.5);

    const xPos = (v: number) => padL + ((v - xMin) / (xMax - xMin)) * plotW;
    const yPos = (v: number) => padT + plotH - (v / yMax) * plotH;

    const xb = xPos(Math.min(xMax, Math.max(xMin, zBlock)));
    const xw = xPos(Math.min(xMax, Math.max(xMin, zWarn)));
    ctx.fillStyle = colors.bearZone;
    ctx.fillRect(xb, padT, width - padR - xb, plotH);
    if (xb > xw) {
      ctx.fillStyle = colors.warnZone;
      ctx.fillRect(xw, padT, xb - xw, plotH);
    }

    ctx.strokeStyle = colors.grid;
    ctx.font = FONT_MONO;
    ctx.fillStyle = colors.muted;
    const yS = niceSteps(0, yMax, 4);
    yS.ticks.forEach((yv) => {
      if (yv < 0 || yv > yMax) return;
      const y = Math.round(yPos(yv)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(`${fmtNum(yv, 0)}%`, padL - 8, y);
    });
    const xS = niceSteps(xMin, xMax, 6);
    xS.ticks.forEach((xv) => {
      if (xv < xMin || xv > xMax) return;
      const x = Math.round(xPos(xv)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(`${fmtNum(xv, 1)}σ`, x, padT + plotH + 8);
    });

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = colors.warn;
    ctx.beginPath();
    ctx.moveTo(xw, padT);
    ctx.lineTo(xw, padT + plotH);
    ctx.stroke();
    ctx.strokeStyle = colors.bear;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(xb, padT);
    ctx.lineTo(xb, padT + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.font = FONT_SANS;
    ctx.fillStyle = colors.bear;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText(`Blokir ≥ ${fmtNum(zBlock, 1)}σ`, Math.max(xb - 4, padL + 72), padT + 4);

    let labeled = 0;
    events.forEach((ev) => {
      const x = xPos(ev.vol_zscore_20);
      const y = yPos(Math.abs(ev.change_pct));
      const blocked = Math.abs(ev.vol_zscore_20) >= zBlock || ev.iforest_score >= ifBlock;
      const warn = !blocked && (Math.abs(ev.vol_zscore_20) >= zWarn || ev.iforest_score >= Math.max(0.35, ifBlock - 0.15));

      if (blocked) {
        ctx.fillStyle = colors.bear;
        ctx.beginPath();
        ctx.moveTo(x, y - 5.5);
        ctx.lineTo(x - 5, y + 4);
        ctx.lineTo(x + 5, y + 4);
        ctx.closePath();
        ctx.fill();
      } else if (warn) {
        ctx.fillStyle = colors.warn;
        ctx.beginPath();
        ctx.moveTo(x, y - 4.5);
        ctx.lineTo(x + 4.5, y);
        ctx.lineTo(x, y + 4.5);
        ctx.lineTo(x - 4.5, y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = ev.is_bank ? colors.navy : colors.dotNeutral;
        ctx.beginPath();
        ctx.arc(x, y, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }

      if ((blocked || warn) && labeled < 14) {
        labeled++;
        ctx.font = FONT_MONO;
        ctx.fillStyle = colors.ink;
        ctx.textAlign = x > width - 85 ? "right" : "left";
        ctx.textBaseline = "middle";
        ctx.fillText(ev.ticker, x + (x > width - 85 ? -7 : 7), y - 2);
      }
    });

    ctx.font = FONT_SANS;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "center";
    ctx.fillText("Z-score volume harian (lagged MA20)", padL + plotW / 2, height - 12);
  }, [events, zBlock, zWarn, ifBlock, resizeTick, colors]);

  return <canvas ref={ref} className="canvas-md" aria-label="Diagram sebar Z-score volume vs perubahan harga harian" />;
};

export const EquityDrawdownCharts: React.FC<{
  series: BacktestPoint[];
  active: Record<string, boolean>;
}> = ({ series, active }) => {
  const eqRef = useRef<HTMLCanvasElement>(null);
  const ddRef = useRef<HTMLCanvasElement>(null);
  const resizeTick = useResizeTick();

  const colors = useChartColors();
  useEffect(() => {
    const eqC = eqRef.current;
    const ddC = ddRef.current;
    if (!eqC || !ddC || series.length === 0) return;

    const hasFullSys = series.some((p) => p.full_sys !== null && p.full_sys !== undefined);
    const meta = [
      ...(hasFullSys ? [{ key: "full_sys", color: colors.navy, w: 2.5, dash: [] as number[] }] : []),
      { key: "xgb_cp_vol", color: hasFullSys ? colors.hoverLine : colors.navy, w: hasFullSys ? 1.8 : 2.3, dash: hasFullSys ? [6, 2] : ([] as number[]) },
      { key: "xgb_cp", color: colors.bull, w: 1.7, dash: [] as number[] },
      { key: "xgb_vol", color: colors.teal, w: 1.5, dash: [4, 2] },
      { key: "xgb_only", color: colors.warn, w: 1.5, dash: [6, 3] },
      { key: "ihsg_idx", color: colors.slate, w: 1.4, dash: [2, 3] },
    ];

    const eq = setupCanvas(eqC);
    const padL = 52;
    const padR = 20;
    const padT = 16;
    const padB = 28;
    const plotW = eq.width - padL - padR;
    const plotH = eq.height - padT - padB;

    let minV = Infinity;
    let maxV = -Infinity;
    series.forEach((p) => {
      meta.forEach((m) => {
        if (!active[m.key]) return;
        const raw = (p as unknown as Record<string, number | null | undefined>)[m.key];
        if (raw === null || raw === undefined || !isFinite(Number(raw))) return;
        const v = Number(raw);
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      });
    });
    if (!isFinite(minV)) {
      minV = 85;
      maxV = 115;
    }
    const eScale = niceSteps(minV - 2, maxV + 2, 5);
    const xPos = (i: number) => padL + (i / Math.max(1, series.length - 1)) * plotW;
    const yPos = (v: number) => padT + plotH - ((v - eScale.min) / (eScale.max - eScale.min)) * plotH;

    eq.ctx.strokeStyle = colors.grid;
    eq.ctx.font = FONT_MONO;
    eq.ctx.fillStyle = colors.muted;
    eScale.ticks.forEach((t) => {
      const y = Math.round(yPos(t)) + 0.5;
      eq.ctx.beginPath();
      eq.ctx.moveTo(padL, y);
      eq.ctx.lineTo(eq.width - padR, y);
      eq.ctx.stroke();
      eq.ctx.textAlign = "right";
      eq.ctx.textBaseline = "middle";
      eq.ctx.fillText(String(Math.round(t)), padL - 8, y);
    });

    meta.forEach((m) => {
      if (!active[m.key]) return;
      eq.ctx.save();
      eq.ctx.strokeStyle = m.color;
      eq.ctx.lineWidth = m.w;
      eq.ctx.setLineDash(m.dash);
      eq.ctx.beginPath();
      series.forEach((p, i) => {
        const v = Number((p as unknown as Record<string, number>)[m.key]);
        if (i === 0) eq.ctx.moveTo(xPos(i), yPos(v));
        else eq.ctx.lineTo(xPos(i), yPos(v));
      });
      eq.ctx.stroke();
      eq.ctx.restore();
    });

    const stride = Math.max(1, Math.floor(series.length / 6));
    eq.ctx.textAlign = "center";
    eq.ctx.textBaseline = "top";
    for (let i = 0; i < series.length; i += stride) {
      eq.ctx.fillText(series[i].trade_date.slice(0, 7), xPos(i), padT + plotH + 8);
    }

    // Drawdown
    const dd = setupCanvas(ddC);
    const ddPadT = 12;
    const ddPadB = 26;
    const ddH = dd.height - ddPadT - ddPadB;
    const ddPlotW = dd.width - padL - padR;

    const ddMap: Record<string, number[]> = {};
    let minDd = -5;
    meta.forEach((m) => {
      let peak = -Infinity;
      ddMap[m.key] = series.map((p) => {
        const v = Number((p as unknown as Record<string, number>)[m.key]);
        if (v > peak) peak = v;
        const dVal = ((v - peak) / Math.max(peak, 1e-6)) * 100;
        if (active[m.key] && dVal < minDd) minDd = dVal;
        return dVal;
      });
    });

    const ddScale = niceSteps(minDd - 2, 0, 4);
    const ddx = (i: number) => padL + (i / Math.max(1, series.length - 1)) * ddPlotW;
    const ddy = (v: number) => ddPadT + ddH - ((v - ddScale.min) / (0 - ddScale.min)) * ddH;

    dd.ctx.strokeStyle = colors.grid;
    dd.ctx.font = FONT_MONO;
    dd.ctx.fillStyle = colors.muted;
    ddScale.ticks.filter((t) => t <= 0.1).forEach((t) => {
      const y = Math.round(ddy(t)) + 0.5;
      dd.ctx.beginPath();
      dd.ctx.moveTo(padL, y);
      dd.ctx.lineTo(dd.width - padR, y);
      dd.ctx.stroke();
      dd.ctx.textAlign = "right";
      dd.ctx.textBaseline = "middle";
      dd.ctx.fillText(`${Math.round(t)}%`, padL - 8, y);
    });

    meta.forEach((m) => {
      if (!active[m.key]) return;
      dd.ctx.save();
      dd.ctx.strokeStyle = m.color;
      dd.ctx.lineWidth = m.key === "full_sys" || m.key === "xgb_cp_vol" ? 2.1 : 1.4;
      dd.ctx.setLineDash(m.dash);
      dd.ctx.beginPath();
      ddMap[m.key].forEach((dv, i) => {
        if (i === 0) dd.ctx.moveTo(ddx(i), ddy(dv));
        else dd.ctx.lineTo(ddx(i), ddy(dv));
      });
      dd.ctx.stroke();
      dd.ctx.restore();
    });

    dd.ctx.textAlign = "center";
    dd.ctx.textBaseline = "top";
    for (let i = 0; i < series.length; i += stride) {
      dd.ctx.fillText(series[i].trade_date.slice(0, 7), ddx(i), ddPadT + ddH + 8);
    }
  }, [series, active, resizeTick, colors]);

  return (
    <>
      <div className="canvas-wrap canvas-wrap-eq">
        <canvas ref={eqRef} className="canvas-md" aria-label="Kurva ekuitas walk-forward ablation study" />
      </div>
      <div className="panel-head" style={{ borderTop: "1px solid var(--border)", paddingTop: 10, paddingBottom: 6 }}>
        <h3 className="panel-title" style={{ fontSize: 13 }}>Underwater drawdown (%)</h3>
      </div>
      <div className="canvas-wrap canvas-wrap-dd">
        <canvas ref={ddRef} className="canvas-sm" aria-label="Grafik drawdown kumulatif ablation study" />
      </div>
    </>
  );
};
