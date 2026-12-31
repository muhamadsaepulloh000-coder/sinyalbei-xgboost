import React, { useMemo, useState } from "react";
import { useApp, api } from "../app-context";
import { Badge } from "../components/Badge";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Table } from "../components/Table";
import { CompanyLogo } from "../components/CompanyLogo";
import { fmtNum, fmtSigned, fmtIdr, fmtPrice } from "../api";
import { ErrorPanel, LoadingPanel } from "./shared";
import { BANK_CATEGORY_ORDER, classifyBankCategory, type BankCategory } from "../bank-picker-options";

export const StockScreener: React.FC = () => {
  const { signalsData, signalsLoading, signalsError, refreshSignals, showToast, navigate } = useApp();
  const [scrSearch, setScrSearch] = useState("");
  const [scrGroup, setScrGroup] = useState<"all" | "bank" | "lq45" | "nonbank">("all");
  const [scrSector, setScrSector] = useState("all");
  const [scrBankCategory, setScrBankCategory] = useState<"all" | BankCategory>("all");
  const [scrSort, setScrSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "pred_return_pct", dir: "desc" });

  // Filter watchlist
  const filteredWatchlist = useMemo(() => {
    const list = signalsData?.signals ?? [];
    const q = scrSearch.trim().toLowerCase();
    return list.filter((s) => {
      if (scrGroup === "bank" && !s.is_bank) return false;
      if (scrGroup === "lq45" && !s.is_lq45) return false;
      if (scrGroup === "nonbank" && s.is_bank) return false;
      if (scrBankCategory !== "all" && classifyBankCategory(s) !== scrBankCategory) return false;
      if (scrSector !== "all" && s.sector !== scrSector) return false;
      if (q && !`${s.ticker} ${s.company_name} ${s.sector}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [signalsData, scrSearch, scrGroup, scrSector, scrBankCategory]);

  const screenerRows = useMemo(() => {
    const list = filteredWatchlist;
    const q = scrSearch.trim().toLowerCase();
    const out = list.filter((s) => {
      if (scrGroup === "bank" && !s.is_bank) return false;
      if (scrGroup === "lq45" && !s.is_lq45) return false;
      if (scrGroup === "nonbank" && s.is_bank) return false;
      if (scrBankCategory !== "all" && classifyBankCategory(s) !== scrBankCategory) return false;
      if (scrSector !== "all" && s.sector !== scrSector) return false;
      if (q && !`${s.ticker} ${s.company_name} ${s.sector}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = scrSort.dir === "asc" ? 1 : -1;
    return [...out].sort((a, b) => {
      const k = scrSort.key as keyof typeof a;
      if (k === "ticker") return a.ticker.localeCompare(b.ticker) * dir;
      return ((Number(a[k]) || 0) - (Number(b[k]) || 0)) * dir;
    });
  }, [filteredWatchlist, scrSort, scrGroup, scrBankCategory, scrSector, scrSearch]);

  if (!signalsData && signalsLoading) {
    return <LoadingPanel label="Memuat sinyal untuk screener…" />;
  }
  if (!signalsData && signalsError) {
    return <ErrorPanel message={signalsError} onRetry={() => void refreshSignals().catch(() => undefined)} />;
  }

  const exportCsv = () => {
    const headers = ["ticker", "perusahaan", "bank", "sektor", "harga", "pred_return_pct", "cp_bawah_pct", "cp_atas_pct", "lebar_cp_pct", "z_score", "iforest", "keputusan"];
    const rows = screenerRows.map((signal) => [
      signal.ticker,
      `"${signal.company_name.replaceAll('"', '""')}"`,
      signal.is_bank,
      `"${signal.sector.replaceAll('"', '""')}"`,
      signal.spot_price,
      signal.pred_return_pct,
      signal.cp_lower_pct,
      signal.cp_upper_pct,
      signal.cp_width_pct,
      signal.vol_zscore_20,
      signal.iforest_score,
      `"${signal.decision_label.replaceAll('"', '""')}"`,
    ].join(","));
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sinyalbei-real-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(`CSV diunduh (${screenerRows.length} emiten).`);
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Screener Harian Emiten BEI</h1>
          <p>Filter dan urutkan emiten berdasarkan sinyal XGBoost + Conformal Prediction</p>
        </div>
      </div>

      {/* Filter form */}
      <Card padded={false}>
        <div className="panel-head">
          <div className="filters-grid">
            <div className="field">
              <label htmlFor="screener-search" className="field-label">Cari emiten</label>
              <input
                id="screener-search"
                type="search"
                className="input"
                value={scrSearch}
                onChange={(e) => setScrSearch(e.target.value)}
                aria-label="Cari emiten"
              />
            </div>
            <div className="field">
              <label className="field-label">Kelompok</label>
              <select className="select" value={scrGroup} onChange={(e) => setScrGroup(e.target.value as any)}>
                <option value="all">Semua emiten</option>
                <option value="bank">Bank BEI</option>
                <option value="lq45">LQ45</option>
                <option value="nonbank">Non-bank</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Kelompok bank</label>
              <select className="select" value={scrBankCategory} onChange={(e) => setScrBankCategory(e.target.value as any)}>
                <option value="all">Semua kelompok bank</option>
                {BANK_CATEGORY_ORDER.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Sektor</label>
              <select className="select" value={scrSector} onChange={(e) => setScrSector(e.target.value)}>
                <option value="all">Semua sektor</option>
                {(signalsData?.sectors ?? []).map((sec) => <option key={sec} value={sec}>{sec}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Urutkan</label>
              <select className="select" value={scrSort.key} onChange={(e) => setScrSort({ key: e.target.value, dir: e.target.value === "ticker" ? "asc" : "desc" })}>
                <option value="pred_return_pct">Prediksi Tertinggi</option>
                <option value="vol_zscore_20">Z-volume Tertinggi</option>
                <option value="cp_width_pct">Lebar CP Terbesar</option>
                <option value="oos_coverage_pct">Cakupan OOS Terbaik</option>
                <option value="ticker">Kode (A–Z)</option>
              </select>
            </div>
          </div>
        </div>
        <div className="panel-body flush">
          <Table
            columns={[
              { key: "ticker", label: "Emiten", width: "120px", render: (v, row) => (
                <div className="ticker-with-logo" style={{ gap: 6 }}>
                  <CompanyLogo ticker={String(v)} name={row.company_name} size={22} />
                  <span className="mono font-semibold">{v}</span>
                  {row.is_bank === 1 && <Badge kind="neutral" label="Bank" className="text-[10px]" />}
                </div>
              )},
              { key: "company_name", label: "Perusahaan", width: "200px" },
              { key: "sector", label: "Sektor" },
              { key: "spot_price", label: "Harga", align: "right", render: (v) => fmtIdr(v as number) },
              { key: "change_pct", label: "1H", align: "right", render: (v) => <span className={`mono ${(v as number) >= 0 ? "pos" : "neg"}`}>{fmtSigned(v as number, 2)}%</span> },
              { key: "pred_return_pct", label: "Prediksi", align: "right", render: (v) => <span className={`mono ${(v as number) >= 0 ? "pos" : "neg"}`}>{fmtSigned(v as number, 2)}%</span> },
              { key: "cp_width_pct", label: "Lebar CP", align: "right", render: (v) => <span className="mono">{fmtNum(v as number, 1)}%</span> },
              { key: "vol_zscore_20", label: "Z-vol", align: "right", render: (v) => <span className={`mono ${Math.abs(v as number) >= 2 ? "neg" : ""}`}>{fmtSigned(v as number, 2)}σ</span> },
              { key: "iforest_score", label: "IF", align: "right", render: (v) => <span className="mono">{fmtNum(v as number, 2)}</span> },
              { key: "oos_coverage_pct", label: "OOS Cov", align: "right", render: (v) => <span className="mono">{fmtNum((v as number) ?? 0, 1)}%</span> },
              { key: "decision", label: "Keputusan", render: (v, row) => <Badge kind={row.decision as any} label={row.decision_label} /> },
            ]}
            data={screenerRows}
            onRowClick={(row) => navigate("stock", undefined, row.ticker)}
            rowKey="ticker"
            emptyMessage="Tidak ada emiten yang cocok dengan filter aktif."
          />
        </div>
      </Card>

      {/* CSV Export */}
      <div className="form-actions">
        <Button
          variant="primary"
          size="sm"
          onClick={() => exportCsv()}
        >
          Ekspor CSV
        </Button>
      </div>
    </div>
  );
};