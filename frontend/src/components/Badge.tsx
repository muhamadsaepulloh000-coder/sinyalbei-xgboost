import React from "react";

type BadgeKind = "lolos" | "buy" | "waspada" | "diblokir" | "sell" | "no_trade" | "hold" | "neutral" | "bull" | "bear";

interface BadgeProps {
  kind: BadgeKind;
  label: string;
  className?: string;
}

const DOT = (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <circle cx="6" cy="6" r="4" fill="currentColor" />
  </svg>
);

const TRIANGLE = (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <polygon points="6,1.5 11,10.5 1,10.5" fill="currentColor" />
  </svg>
);

const ICONS: Record<BadgeKind, React.ReactNode> = {
  lolos: DOT,
  buy: DOT,
  sell: TRIANGLE,
  hold: <svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor" /></svg>,
  waspada: <svg viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,1 11,6 6,11 1,6" fill="currentColor" /></svg>,
  diblokir: TRIANGLE,
  no_trade: TRIANGLE,
  neutral: DOT,
  bull: DOT,
  bear: TRIANGLE,
};

export const Badge: React.FC<BadgeProps> = ({ kind, label, className }) => {
  const classes = ["badge", `badge-${kind}`, className ?? ""].filter(Boolean).join(" ");
  return (
    <span className={classes}>
      {ICONS[kind] ?? DOT}
      {label}
    </span>
  );
};
