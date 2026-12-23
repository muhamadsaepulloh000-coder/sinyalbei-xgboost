import React from "react";

type BadgeKind = "lolos" | "buy" | "waspada" | "diblokir" | "sell" | "no_trade" | "hold";

export const Badge: React.FC<{ kind: BadgeKind; label: string }> = ({ kind, label }) => {
  const cls =
    kind === "lolos" || kind === "buy"
      ? "badge badge-beli"
      : kind === "waspada"
      ? "badge badge-waspada"
      : kind === "diblokir" || kind === "sell" || kind === "no_trade"
      ? "badge badge-diblokir"
      : "badge badge-tahan";

  return (
    <span className={cls}>
      {kind === "lolos" || kind === "buy" ? (
        <svg className="badge-svg" viewBox="0 0 12 12" aria-hidden="true">
          <circle cx="6" cy="6" r="4.5" fill="currentColor" />
        </svg>
      ) : kind === "waspada" ? (
        <svg className="badge-svg" viewBox="0 0 12 12" aria-hidden="true">
          <polygon points="6,1 11,6 6,11 1,6" fill="currentColor" />
        </svg>
      ) : kind === "diblokir" || kind === "sell" || kind === "no_trade" ? (
        <svg className="badge-svg" viewBox="0 0 12 12" aria-hidden="true">
          <polygon points="6,1.5 11,10.5 1,10.5" fill="currentColor" />
        </svg>
      ) : (
        <svg className="badge-svg" viewBox="0 0 12 12" aria-hidden="true">
          <rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor" />
        </svg>
      )}
      {label}
    </span>
  );
};
