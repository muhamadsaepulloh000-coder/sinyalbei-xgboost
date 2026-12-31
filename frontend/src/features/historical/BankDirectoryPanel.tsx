import React, { useMemo, useState } from "react";
import { Building2, ChevronDown, ChevronUp, Search } from "lucide-react";
import { fmtPrice } from "../../api";
import { CompanyLogo } from "../../components/CompanyLogo";
import {
  BANK_CATEGORY_NEON,
  groupBanksByCategory,
  type BankCategory,
  type BankPickerOption,
} from "../../bank-picker-options";

interface BankDirectoryPanelProps {
  banks: BankPickerOption[];
  activeTicker: string;
  onSelectTicker: (ticker: string) => void;
  loading?: boolean;
}

function shortBankName(name: string): string {
  return name
    .replace(/^PT\s+/i, "")
    .replace(/\s*\(Persero\)\s*/gi, " ")
    .replace(/\s*Tbk\.?$/i, "")
    .replace(/^Bank\s+/i, "")
    .trim();
}

export const BankDirectoryPanel: React.FC<BankDirectoryPanelProps> = ({
  banks,
  activeTicker,
  onSelectTicker,
  loading = false,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<BankCategory | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(true);

  const normalizedActive = activeTicker.replace(/\.JK$/i, "").toUpperCase();

  const groups = useMemo(() => groupBanksByCategory(banks), [banks]);
  const lq45Count = useMemo(() => banks.filter((b) => b.is_lq45).length, [banks]);
  const withDataCount = useMemo(() => banks.filter((b) => b.has_ohlcv).length, [banks]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\.jk$/i, "");
    return groups
      .filter((group) => selectedCategory === "ALL" || group.category === selectedCategory)
      .map((group) => ({
        ...group,
        members: group.members.filter((bank) => {
          if (!q) return true;
          return (
            bank.ticker.toLowerCase().includes(q) ||
            bank.company_name.toLowerCase().includes(q) ||
            group.category.toLowerCase().includes(q)
          );
        }),
      }))
      .filter((group) => group.members.length > 0);
  }, [groups, query, selectedCategory]);

  const visibleBankCount = filteredGroups.reduce((sum, g) => sum + g.members.length, 0);

  return (
    <section className="panel ss-bank-dir" aria-label="Direktori seluruh bank terdaftar di BEI">
      <div className="ss-bank-dir-head">
        <div className="ss-bank-dir-title-wrap">
          <span className="ss-side-icon is-blue" aria-hidden="true">
            <Building2 size={15} />
          </span>
          <div>
            <h2>Anggota Bank BEI / IDX</h2>
            <p>
              <strong>{banks.length}</strong> bank terdaftar ({withDataCount} memiliki OHLCV •{" "}
              {lq45Count} LQ45 • {Math.max(0, banks.length - lq45Count)} non-LQ45)
            </p>
          </div>
        </div>

        <div className="ss-bank-dir-actions">
          <label className="ss-bank-search">
            <Search size={13} aria-hidden="true" />
            <span className="sr-only">Cari bank BEI</span>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                if (!expanded) setExpanded(true);
              }}
              placeholder="Cari kode / nama bank..."
            />
          </label>
          <button
            type="button"
            className="ss-bank-toggle-btn"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            <span>{expanded ? "Ringkas" : "Tampilkan Semua"}</span>
            {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div className="ss-bank-cat-tabs" role="tablist" aria-label="Filter kelompok bank BEI">
        <button
          type="button"
          role="tab"
          aria-selected={selectedCategory === "ALL"}
          className={`ss-bank-cat-pill ${selectedCategory === "ALL" ? "is-active" : ""}`}
          style={{ "--neon": "#00d5ff" } as React.CSSProperties}
          onClick={() => {
            setSelectedCategory("ALL");
            setExpanded(true);
          }}
        >
          Semua <span>{banks.length}</span>
        </button>
        {groups.map((group) => (
          <button
            key={group.category}
            type="button"
            role="tab"
            aria-selected={selectedCategory === group.category}
            className={`ss-bank-cat-pill ${selectedCategory === group.category ? "is-active" : ""}`}
            style={{ "--neon": BANK_CATEGORY_NEON[group.category] } as React.CSSProperties}
            title={group.description}
            onClick={() => {
              setSelectedCategory(group.category);
              setExpanded(true);
            }}
          >
            {group.category} <span>{group.members.length}</span>
          </button>
        ))}
      </div>

      {expanded && (
        <div className="ss-bank-groups-body">
          {loading && banks.length === 0 ? (
            <div className="ss-bank-empty">Memuat seluruh daftar bank BEI…</div>
          ) : visibleBankCount === 0 ? (
            <div className="ss-bank-empty">Tidak ada bank BEI yang cocok dengan pencarian.</div>
          ) : (
            filteredGroups.map((group) => (
              <div
                key={group.category}
                className="ss-bank-group-block"
                style={{ "--neon": BANK_CATEGORY_NEON[group.category] } as React.CSSProperties}
              >
                <div className="ss-bank-group-head">
                  <strong>{group.category}</strong>
                  <span className="ss-bank-group-desc">{group.description}</span>
                  <span className="ss-bank-group-count">{group.members.length} bank</span>
                </div>

                <div className="ss-bank-grid">
                  {group.members.map((bank) => {
                    const active = bank.ticker === normalizedActive;
                    return (
                      <button
                        key={bank.ticker}
                        type="button"
                        className={`ss-bank-chip ${active ? "is-active" : ""} ${!bank.has_ohlcv ? "is-empty" : ""}`}
                        aria-pressed={active}
                        title={`${bank.ticker}.JK — ${bank.company_name}${bank.has_ohlcv ? "" : " (Data OHLCV belum tersinkronisasi)"}`}
                        onClick={() => onSelectTicker(bank.ticker)}
                      >
                        <div className="ss-bank-chip-top">
                          <span className="ticker-with-logo" style={{ gap: 6 }}>
                            <CompanyLogo ticker={bank.ticker} name={bank.company_name} size={20} />
                            <span className="mono ss-bank-chip-ticker">{bank.ticker}</span>
                          </span>
                          <span className="ss-bank-chip-tags">
                            {bank.is_lq45 && <i className="ss-mini-tag is-lq45">LQ45</i>}
                            {!bank.has_ohlcv && <i className="ss-mini-tag is-nodata">No OHLCV</i>}
                          </span>
                        </div>
                        <span className="ss-bank-chip-name">{shortBankName(bank.company_name)}</span>
                        <span className="mono ss-bank-chip-price">
                          {bank.has_ohlcv && bank.last_close
                            ? fmtPrice(bank.last_close)
                            : "Belum tersedia"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
};
