import React, { useEffect, useMemo, useRef, useState } from "react";
import { Bell, Menu, RefreshCw, Search } from "lucide-react";
import { fmtNum, fmtSigned } from "../../api";
import { useApp } from "../../app-context";
import type { MetaResponse } from "../../types";
import type { ViewId } from "../../navigation";
import { ThemeToggle } from "../ThemeToggle";
import { CompanyLogo } from "../CompanyLogo";
import { StockScopeMark } from "./Sidebar";

export interface HeaderProps {
  activeView?: ViewId;
  ihsg?: { close: number; change_pct: number } | null;
  meta?: MetaResponse | null;
  onToggleSidebar?: () => void;
  onOpenPipeline?: () => void;
  onNavigate?: (view: ViewId, anchor?: string, ticker?: string) => void;
  onSyncClick?: () => void;
  onRefreshClick?: () => void;
  refreshingQuote?: boolean;
  syncing?: boolean;
  onPipelineTriggered?: () => void;
  showToast?: (message: string) => void;
}

const DEFAULT_SUGGESTIONS: { ticker: string; company: string }[] = [
  { ticker: "BBCA", company: "Bank Central Asia Tbk." },
  { ticker: "BBRI", company: "Bank Rakyat Indonesia (Persero) Tbk." },
  { ticker: "BMRI", company: "Bank Mandiri (Persero) Tbk." },
  { ticker: "BBNI", company: "Bank Negara Indonesia (Persero) Tbk." },
  { ticker: "TLKM", company: "Telkom Indonesia (Persero) Tbk." },
  { ticker: "ASII", company: "Astra International Tbk." },
  { ticker: "ANTM", company: "Aneka Tambang Tbk." },
  { ticker: "GOTO", company: "GoTo Gojek Tokopedia Tbk." },
];

function normalizeTicker(value: string): string {
  const ticker = value.trim().toUpperCase();
  return ticker.endsWith(".JK") ? ticker.slice(0, -3) : ticker;
}

export const Header: React.FC<HeaderProps> = ({
  ihsg,
  meta,
  onToggleSidebar,
  onOpenPipeline,
  onNavigate,
  onRefreshClick,
  refreshingQuote,
  showToast,
}) => {
  const { signalsData } = useApp();
  const [tickerQuery, setTickerQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const taskRunning = Boolean(meta?.task?.running);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const suggestions = useMemo(() => {
    const source =
      signalsData?.signals && signalsData.signals.length > 0
        ? signalsData.signals.map((s) => ({ ticker: s.ticker, company: s.company_name }))
        : DEFAULT_SUGGESTIONS;
    const q = tickerQuery.trim().toLowerCase().replace(/\.jk$/i, "");
    if (!q) return source.slice(0, 6);
    return source
      .filter((item) => item.ticker.toLowerCase().includes(q) || item.company.toLowerCase().includes(q))
      .slice(0, 6);
  }, [signalsData?.signals, tickerQuery]);

  const selectSymbol = (raw: string) => {
    const ticker = normalizeTicker(raw);
    if (!/^[A-Z0-9-]{2,12}$/.test(ticker)) {
      showToast?.("Masukkan ticker IDX yang valid, misalnya BBCA.JK.");
      return;
    }
    setTickerQuery("");
    setFocused(false);
    inputRef.current?.blur();
    onNavigate?.("historical", undefined, ticker);
  };

  const submitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    selectSymbol(tickerQuery);
  };

  return (
    <header className="app-shell-header">
      <div className="header-left">
        <button
          type="button"
          className="btn btn-icon btn-ghost mobile-menu-btn"
          aria-label="Buka navigasi"
          onClick={onToggleSidebar}
        >
          <Menu size={20} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="header-mobile-brand"
          onClick={() => onNavigate?.("historical")}
          aria-label="SinyalBEI"
        >
          <StockScopeMark size={28} />
          <span className="ss-brand-title">SinyalBEI</span>
        </button>
      </div>

      <div className="header-search-wrap">
        <form className="ss-header-search" onSubmit={submitSearch} role="search">
          <Search size={16} className="ss-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={tickerQuery}
            onFocus={() => setFocused(true)}
            onBlur={() => window.setTimeout(() => setFocused(false), 160)}
            onChange={(event) => setTickerQuery(event.target.value)}
            placeholder="Cari ticker (BBCA.JK, BBRI.JK...)"
            aria-label="Cari ticker saham"
            autoComplete="off"
          />
          <kbd className="ss-search-kbd">/</kbd>
        </form>

        {focused && suggestions.length > 0 && (
          <div className="ss-search-dropdown" role="listbox" aria-label="Rekomendasi ticker">
            {suggestions.map((item) => (
              <button
                key={item.ticker}
                type="button"
                role="option"
                className="ss-search-option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  selectSymbol(item.ticker);
                }}
              >
                <CompanyLogo ticker={item.ticker} name={item.company} size={24} />
                <span className="mono ss-search-ticker">{item.ticker}.JK</span>
                <span className="ss-search-company">{item.company}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="header-right">
        {ihsg && (
          <button
            type="button"
            className="header-ihsg"
            onClick={() => onNavigate?.("market")}
            title="Lihat ringkasan pasar"
          >
            <strong>IHSG</strong>
            <span className="mono">{fmtNum(ihsg.close, 2)}</span>
            <span className={`mono ${ihsg.change_pct >= 0 ? "pos" : "neg"}`}>
              {fmtSigned(ihsg.change_pct, 2, "%")}
            </span>
          </button>
        )}

        <ThemeToggle compact />

        <button
          type="button"
          className="header-icon-btn"
          aria-label="Buka panel pipeline dan status tugas"
          title={taskRunning ? "Pipeline sedang berjalan" : "Status pipeline & model"}
          onClick={onOpenPipeline}
        >
          <Bell size={17} aria-hidden="true" />
          {taskRunning && <span className="header-badge-dot" aria-hidden="true" />}
        </button>

        <button
          type="button"
          className="header-icon-btn header-optional"
          aria-label="Perbarui kutipan terpilih"
          title="Perbarui kutipan terpilih"
          onClick={onRefreshClick}
          disabled={refreshingQuote}
        >
          <RefreshCw size={16} aria-hidden="true" className={refreshingQuote ? "spin" : undefined} />
        </button>
      </div>
    </header>
  );
};
