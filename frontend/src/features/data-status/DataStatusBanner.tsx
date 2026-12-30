import React from "react";
import type { MetaResponse } from "../../types";
import { fmtFullDate } from "../../api";

function formatAge(staleMinutes?: number | null): string {
  if (staleMinutes === null || staleMinutes === undefined) return "tidak diketahui";
  if (staleMinutes < 60) return `${staleMinutes} menit lalu`;
  const hours = Math.floor(staleMinutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

export const DataStatusBanner: React.FC<{ meta: MetaResponse | null }> = ({ meta }) => {
  if (!meta) return null;
  const freshness = meta.data?.freshness_status ?? "unknown";
  const latestDate = meta.data?.latest_trade_date;
  const staleMin = meta.data?.stale_minutes;
  const sessionLabel = meta.market_status?.label ?? "Status bursa tidak tersedia";
  const wibTime = meta.market_status?.wib_time;
  const isDegraded = meta.data?.degraded === true;
  const degradedReason = meta.data?.sync?.provider_fallback
    ? `fallback provider ${meta.data.sync.requested_provider} → ${meta.data.source ?? "sumber tidak tercatat"}`
    : meta.data?.sync_status ?? "status tidak diketahui";

  const isStale = freshness === "stale" || freshness === "missing" || isDegraded;
  const isDelayed = freshness === "delayed_or_weekend";

  return (
    <div
      className="progress-strip"
      role="status"
      aria-live="polite"
      style={{
        background: isStale ? "var(--bear-bg)" : isDelayed ? "var(--warn-bg)" : "var(--surface)",
        borderColor: isStale
          ? "var(--bear-border)"
          : isDelayed
          ? "var(--warn-border)"
          : "var(--border)",
        color: isStale ? "var(--bear)" : isDelayed ? "var(--warn)" : "var(--ink-secondary)",
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "space-between",
        alignItems: "center",
        fontSize: 12,
        padding: "8px 14px",
      }}
    >
      <span>
        <strong>{sessionLabel}</strong>
        {wibTime ? ` (${wibTime})` : ""} | Sumber: {meta.data?.source ?? "Belum tercatat"} (tanpa Level-2/orderbook resmi BEI)
      </span>
      <span className="mono">
        {latestDate ? `Data terakhir: ${fmtFullDate(latestDate)} (${formatAge(staleMin)})` : "Data belum disinkronkan"}
        {isDegraded
          ? ` — DATA TERDEGRADASI (${degradedReason})`
          : isStale
          ? " — DATA STALE"
          : isDelayed
          ? " — DELAYED / AKHIR PEKAN"
          : " — EOD TERKINI"}
      </span>
    </div>
  );
};
