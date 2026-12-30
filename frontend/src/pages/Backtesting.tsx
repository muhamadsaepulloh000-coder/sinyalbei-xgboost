import React, { useEffect, useMemo, useState } from "react";
import { useApp, api } from "../app-context";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { fmtNum, fmtSigned, fmtIdr } from "../api";

export const Backtesting: React.FC = () => {
  const { ablation, signalsData } = useApp();
  const [selectedYear, setSelectedYear] = useState("2026");
  const [showFee, setShowFee] = useState(false);
  const [periodOptions, setPeriodOptions] = useState<{ label: string; value: string }[]>([
    { label: "Semua", value: "all" },
    { label: "2024", value: "2024" },
    { label: "2025", value: "2025" },
    { label: "2026", value: "2026" },
  ]);

  useEffect(() => {
    // Load ablation data when meta updates
    let alive = true;
    (async () => {
      try {
        // Ablation data already loaded via pipeline status polling
      } catch (err) {
        // ignore
      }
    })();
    return () => { alive = false; };
  }, []);

  // Count signals by gate for current selection
  const gateCounts = useMemo(() => {
    if (!signalsData?.signals) return { lolos: 0, waspada: 0, diblokir: 0 };
    const signals = signalsData.signals;
    return {
      lolos: signals.filter((s) => s.gate_status === "lolos").length,
      waspada: signals.filter((s) => s.gate_status === "waspada").length,
      diblokir: signals.filter((s) => s.gate_status === "diblokir").length,
    };
  }, [signalsData]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Simulasi &amp; Backtest</h1>
          <p>Walk-forward backtest dan evaluasi strategi trading</p>
        </div>
      </div>

      {/* Year/Period toggle */}
      <section className="panel" aria-label="Kontrol periode dan biaya">
        <div className="panel-body">
          <div className="seg-group">
            {periodOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`seg-btn ${selectedYear === opt.value ? "is-active" : ""}`}
                aria-pressed={selectedYear === opt.value}
                onClick={() => setSelectedYear(opt.value)}
              >
                {opt.label}
              </button>
            ))}
            {showFee && (
              <button
                type="button"
                className="seg-btn"
                onClick={() => setShowFee(false)}
              >
                Nonaktif biaya
              </button>
            )}
            {!showFee && (
              <button
                type="button"
                className="seg-btn"
                onClick={() => setShowFee(true)}
              >
                Biaya BEI aktif
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Ablation metrics */}
      {ablation && ablation.metrics.length > 0 && (
        <section className="panel" aria-label="Ablation Metrics">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Ablation Metrics</h3>
              <p className="panel-sub">Evaluasi varian model: V0 Naive hingga V5 full_sys</p>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "variant", label: "Varian", width: "120px" },
                { key: "label", label: "Label" },
                { key: "total_return_pct", label: "Total Return", align: "right", render: (v) => fmtNum(v as number, 2) + "%" },
                { key: "sharpe_ratio", label: "Sharpe", align: "right", render: (v) => fmtNum(v as number, 2) },
                { key: "max_drawdown_pct", label: "MDD", align: "right", render: (v) => fmtNum(-(v as number), 2) + "%" },
                { key: "win_rate_pct", label: "Win Rate", align: "right", render: (v) => fmtNum(v as number, 1) + "%" },
                { key: "total_trades", label: "Trades", align: "right", render: (v) => fmtNum(v as number) },
              ]}
              data={ablation.metrics}
              rowKey="variant"
            />
          </div>
        </section>
      )}

      {/* Equity Curve */}
      {ablation && ablation.series && ablation.series.length > 0 && (
        <section className="panel" aria-label="Equity Curve">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Ekuitas Walk-Forward</h3>
              <p className="panel-sub">Perbandingan varian ablation study</p>
            </div>
          </div>
          <div className="panel-body">
            <div>
              <strong>Varian yang ditampilkan:</strong> xgb_cp_vol, xgb_cp, xgb_vol, xgb_only, ihsg_idx
            </div>
            <p>
              {ablation.series.some((p) => p.full_sys !== null && p.full_sys !== undefined
                ? "full_sys tersedia"
                : "full_sys tidak tersedia (dilewati)")}
            </p>
          </div>
        </section>
      )}

      {/* Bootstrap Comparisons */}
      {ablation && ablation.bootstrap && ablation.bootstrap.length > 0 && (
        <section className="panel" aria-label="Bootstrap Comparisons">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Bootstrap Comparisons</h3>
              <p className="panel-sub">Moving Block Bootstrap dengan Holm-Bonferroni</p>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "comparison", label: "Perbandingan" },
                { key: "mean_diff_pct", label: "Mean Diff %", align: "right", render: (v) => fmtNum(v as number, 4) + "%" },
                { key: "ci_low_pct", label: "CI Low %", align: "right", render: (v) => fmtNum(v as number, 4) + "%" },
                { key: "ci_high_pct", label: "CI High %", align: "right", render: (v) => fmtNum(v as number, 4) + "%" },
                { key: "p_value", label: "p-value", align: "right", render: (v) => fmtNum(v as number, 4) },
                { key: "p_value_holm", label: "p-value Holm", align: "right", render: (v) => fmtNum(v as number, 4) },
                { key: "significant_95", label: "Signif. 95%", align: "center", render: (v) => (v ? "Ya" : "Tidak") },
                { key: "n_days", label: "Hari", align: "center", render: (v) => fmtNum(v as number) },
                { key: "n_reps", label: "Reps", align: "center", render: (v) => fmtNum(v as number) },
              ]}
              data={ablation.bootstrap}
              rowKey="comparison"
            />
          </div>
        </section>
      )}

      {/* Sensitivity Analysis */}
      {ablation && ablation.sensitivity && ablation.sensitivity.length > 0 && (
        <section className="panel" aria-label="Sensitivity Analysis">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Sensitivity Analysis</h3>
              <p className="panel-sub">Variasi cost rate per transaksi</p>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "cost_rt_pct", label: "Cost Rate %", align: "center", render: (v) => fmtNum(v as number, 1) + "%" },
                { key: "avg_net_ret_pct", label: "Net Ret %", align: "right", render: (v) => fmtNum(v as number, 2) + "%" },
                { key: "win_rate_pct", label: "Win Rate", align: "right", render: (v) => fmtNum(v as number, 1) + "%" },
                { key: "sample_trades", label: "Sample Trades", align: "center", render: (v) => fmtNum(v as number) },
              ]}
              data={ablation.sensitivity}
              rowKey="cost_rt_pct"
            />
          </div>
        </section>
      )}

      {/* Robustness Info */}
      {ablation && ablation.robustness && (
        <section className="panel" aria-label="Robustness">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Robustness</h3>
              <p className="panel-sub">Evaluasi stabilitas model</p>
            </div>
          </div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">Raw Sharpe</div>
                <div className="kpi-value mono">{fmtNum(ablation.robustness.raw_sharpe, 2)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Deflated Sharpe Proxy</div>
                <div className="kpi-value mono">{fmtNum(ablation.robustness.deflated_sharpe_proxy, 2)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">OOS Observations</div>
                <div className="kpi-value mono">{fmtNum(ablation.robustness.oos_observations)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Trials Adjusted</div>
                <div className="kpi-value mono">{fmtNum(ablation.robustness.trials_adjusted)}</div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Trade List */}
      {ablation && ablation.trades && ablation.trades.length > 0 && (
        <section className="panel" aria-label="Trade List">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Daftar Trades (Sample)</h3>
              <p className="panel-sub">{ablation.trades.length} trades total</p>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "ticker", label: "Emiten", width: "100px" },
                { key: "entry_date", label: "Entry Date", width: "120px" },
                { key: "exit_date", label: "Exit Date", width: "120px" },
                { key: "entry_price", label: "Entry Price", align: "right", render: (v) => fmtIdr(v as number) },
                { key: "exit_price", label: "Exit Price", align: "right", render: (v) => fmtIdr(v as number) },
                { key: "gross_ret_pct", label: "Gross Ret %", align: "right", render: (v) => fmtNum(v as number, 2) + "%" },
                { key: "net_ret_pct", label: "Net Ret %", align: "right", render: (v) => fmtNum(v as number, 2) + "%" },
                { key: "exit_reason", label: "Exit Reason", width: "150px" },
                { key: "vol_zscore", label: "Z-vol", align: "right", render: (v) => fmtNum(v as number, 2) + "σ" },
              ]}
              data={ablation.trades.slice(0, 20)}
              rowKey="ticker"
            />
          </div>
        </section>
      )}

      {/* No data message */}
      {(!ablation || ablation.metrics.length === 0) && (
        <div className="empty-state">Belum ada data backtest. Jalankan pipeline training terlebih dahulu.</div>
      )}
    </div>
  );
};