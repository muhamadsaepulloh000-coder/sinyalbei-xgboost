import React, { useEffect, useState } from "react";
import {
  getCompanyInitials,
  getCompanyLogoUrl,
  normalizeLogoTicker,
} from "../company-logos";

interface CompanyLogoProps {
  /** IDX ticker, e.g. `BBCA` or `BBCA.JK`. */
  ticker?: string | null;
  /** Company / bank name used for alt text and fallback initials. */
  name?: string | null;
  /** Rendered box size in px (square). */
  size?: number;
  /** Container shape; defaults to rounded square. */
  shape?: "square" | "circle";
  /** Image loading strategy; list defaults to lazy. */
  loading?: "lazy" | "eager";
  className?: string;
}

/**
 * Reusable official company logo with graceful initials fallback.
 * - Uses centrally mapped assets from `src/company-logos.ts`.
 * - Never renders a broken image (falls back to initials on error).
 * - Preserves original brand colors inside a white rounded container.
 */
export const CompanyLogo: React.FC<CompanyLogoProps> = ({
  ticker,
  name,
  size = 24,
  shape = "square",
  loading = "lazy",
  className = "",
}) => {
  const code = normalizeLogoTicker(ticker);
  const url = getCompanyLogoUrl(code);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const initials = getCompanyInitials(name, code);
  const boxStyle: React.CSSProperties = { width: size, height: size };
  const baseClass = [
    "company-logo",
    shape === "circle" ? "is-circle" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (!url || failed) {
    return (
      <span
        className={`${baseClass} company-logo-fallback`}
        style={boxStyle}
        role="img"
        aria-label={name ? `Logo ${name} (inisial ${initials})` : `Logo ${code || "emiten"}`}
        title={name ?? code}
      >
        <span
          className="company-logo-initials"
          style={{ fontSize: Math.max(8, Math.round(size * 0.36)) }}
        >
          {initials}
        </span>
      </span>
    );
  }

  return (
    <span className={baseClass} style={boxStyle} title={name ?? code}>
      <img
        src={url}
        alt={name ? `Logo ${name}` : `Logo ${code}`}
        width={size}
        height={size}
        loading={loading}
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
      />
    </span>
  );
};

export default CompanyLogo;