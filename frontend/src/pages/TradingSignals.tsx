import React, { useEffect, useMemo, useState } from "react";
import { useApp, api } from "../app-context";
import { Badge } from "../components/Badge";
import { Card } from "../components/Card";
import { Table } from "../components/Table";
import { CompanyLogo } from "../components/CompanyLogo";
import { fmtNum, fmtSigned, fmtIdr } from "../api";
import { BANK_CATEGORY_ORDER, classifyBankCategory, type BankCategory } from "../bank-picker-options";

export const TradingSignals: React.FC = () => {
  const { signalsData, selectedTicker, zBlock, ifBlock, riskMode } = useApp();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<"all" | "bank" | "lq45" | "nonbank">("all");
  const [bankCategory, setBankCategory] = useState<"all" | BankCategory>("all");
  const [sector, setSector] = useState("all");
  const [gate, setGate] = useState<"all" | "lolos" | "waspada" | "diblokir">("all");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "pred_return_pct", dir: "desc" });

  // Filter signals
  const filteredSignals = useMemo(() => {
    const list = signalsData?.signals ?? [];
    return list.filter((s) => {
      if (group === "bank" && !s.is_bank) return false;
      if (group === "lq45" && !s.is_lq45) return false;
      if (group === "nonbank" && s.is_bank) return false;
      if (bankCategory !== "all" && classifyBankCategory(s) !== bankCategory) return false;
      if (sector !== "all" && s.sector !== sector) return false;
      if (gate !== "all" && s.gate_status !== gate) return false;
      if (search && !`${s.ticker} ${s.company_name} ${s.sector}`.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [signalsData, search, group, sector, gate, bankCategory]);

  const sortedSignals = useMemo(() => {
    const list = filteredSignals;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const k = sort.key as keyof typeof a;
      if (k === "ticker") return a.ticker.localeCompare(b.ticker) * dir;
      return ((Number(a[k]) || 0) - (Number(b[k]) || 0)) * dir;
    });
  }, [filteredSignals, sort]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Sinyal Trading</h1>
          <p>Sinyal XGBoost + Conformal Prediction + Filter Anomali Volume</p>
        </div>
      </div>

      {/* Summary stats */}
      {signalsData && (
        <div className="kpi-strip">
          <div className="kpi-item">
            <div className="kpi-label">Total Sinyal</div>
            <div className="kpi-value mono">{fmtNum(signalsData.signals.length)}</div>
          </div>
          <div className="kpi-item">
            <div className="kpi-label">Lolos</div>
            <div className="kpi-value mono">{fmtNum(signalsData.counts.lolos)}</div>
          </div>
          <div className="kpi-item">
            <div className="kpi-label">Waspada</div>
            <div className="kpi-value mono warn-text">{fmtNum(signalsData.counts.waspada)}</div>
          </div>
          <div className="kpi-item">
            <div className="kpi-label">Diblokir</div>
            <div className="kpi-value mono neg">{fmtNum(signalsData.counts.diblokir)}</div>
          </div>
        </div>
      )}

      {/* Filter form */}
      <Card padded={false}>
        <div className="panel-head">
          <div className="filters-grid">
            <div className="field">
              <label className="field-label">Cari</label>
              <input
                type="search"
                className="input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Cari emiten atau sektor"
              />
            </div>
            <div className="field">
              <label className="field-label">Kelompok</label>
              <select className="select" value={group} onChange={(e) => setGroup(e.target.value as any)}>
                <option value="all">Semua emiten</option>
                <option value="bank">Bank BEI</option>
                <option value="lq45">LQ45</option>
                <option value="nonbank">Non-bank</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Kelompok bank</label>
              <select className="select" value={bankCategory} onChange={(e) => setBankCategory(e.target.value as any)}>
                <option value="all">Semua kelompok bank</option>
                {BANK_CATEGORY_ORDER.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Sektor</label>
              <select className="select" value={sector} onChange={(e) => setSector(e.target.value)}>
                <option value="all">Semua sektor</option>
                {(signalsData?.sectors ?? []).map((sec) => <option key={sec} value={sec}>{sec}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Gate</label>
              <select className="select" value={gate} onChange={(e) => setGate(e.target.value as any)}>
                <option value="all">Semua</option>
                <option value="lolos">Lolos</option>
                <option value="waspada">Waspada</option>
                <option value="diblokir">Diblokir</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">Urutkan</label>
              <select className="select" value={sort.key} onChange={(e) => setSort({ key: e.target.value, dir: e.target.value === "ticker" ? "asc" : "desc" })}>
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
              { key: "ticker", label: "Emiten", width: "100px", render: (v, row) => (
                <div className="ticker-with-logo" style={{ gap: 6 }}>
                  <CompanyLogo ticker={String(v)} name={row.company_name} size={22} />
                  <span className="mono font-semibold">{v}</span>
                  {row.is_bank === 1 && <Badge kind="neutral" label="Bank" className="text-[0.65em]" />}
                </div>
              )},
              { key: "company_name", label: "Perusahaan" },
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
            data={sortedSignals}
            rowKey="ticker"
          />
        </div>
      </Card>
    </div>
  );
};