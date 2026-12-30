import React, { useEffect, useState } from "react";
import { useApp, api } from "../app-context";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { fmtNum, fmtIdr, fmtSigned, fmtDateTime } from "../api";
import { ThemeToggle } from "../components/ThemeToggle";
import { EmptyPanel, ErrorPanel, LoadingPanel, useApiData } from "./shared";

const DECISION_FIELDS: { key: string; label: string; step?: number }[] = [
  { key: "min_return_base_pct", label: "Min Return Base %" },
  { key: "atr_return_multiplier", label: "ATR Return Multiplier" },
  { key: "max_cp_width_base_pct", label: "Max CP Width Base %" },
  { key: "atr_width_multiplier", label: "ATR Width Multiplier" },
  { key: "max_downside_cp_pct", label: "Max Downside CP %" },
  { key: "min_reward_to_risk", label: "Min Reward to Risk" },
  { key: "min_confidence_floor", label: "Min Confidence Floor" },
  { key: "z_warn_threshold", label: "Z-Warn Threshold" },
  { key: "z_block_threshold", label: "Z-Block Threshold" },
  { key: "iforest_warn_threshold", label: "IF Warn Threshold" },
  { key: "iforest_block_threshold", label: "IF Block Threshold" },
  { key: "max_stale_minutes", label: "Max Stale Minutes" },
  { key: "stop_atr_multiplier", label: "Stop ATR Multiplier" },
  { key: "take_profit_rr_target", label: "Take Profit RR Target" },
];

export const Settings: React.FC = () => {
  const { selectedTicker, signalsData, zBlock, ifBlock, riskMode, stockVersion, navigate, showToast } = useApp();
  const { data: settings, loading, error, reload } = useApiData(
    () => api.getSettings(),
    [],
  );
  const [showDecisionForm, setShowDecisionForm] = useState(false);
  const [decisionPayload, setDecisionPayload] = useState<any>({
    config_name: "default",
    min_return_base_pct: 1.0,
    atr_return_multiplier: 0.55,
    max_cp_width_base_pct: 12.0,
    atr_width_multiplier: 2.2,
    max_downside_cp_pct: -3.5,
    min_reward_to_risk: 0.8,
    min_confidence_floor: 0.45,
    z_warn_threshold: 1.5,
    z_block_threshold: 2.0,
    iforest_warn_threshold: 0.5,
    iforest_block_threshold: 0.65,
    max_stale_minutes: 2880,
    stop_atr_multiplier: 1.5,
    take_profit_rr_target: 2.0,
  });
  const [token, setToken] = useState("");

  useEffect(() => {
    if (settings?.notes?.tokens) setToken(settings.notes.tokens);
  }, [settings?.notes?.tokens]);

  if (error) {
    return <ErrorPanel message={error} onRetry={reload} />;
  }

  if (!settings) {
    return loading
      ? <LoadingPanel label="Memuat konfigurasi sistem…" />
      : <EmptyPanel>Data settings belum tersedia.</EmptyPanel>;
  }

  const { active_decision_config, decision_configs, risk_profiles, defaults, universe, runtime, notes } = settings;

  // Handle decision config update
  const handleUpdateDecisionConfig = async () => {
    try {
      const result = await api.updateDecisionConfig(decisionPayload);
      showToast("Konfigurasi keputusan berhasil disimpan.");
      reload();
    } catch (err: any) {
      showToast(`Gagal menyimpan konfigurasi: ${err.message}`);
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Pengaturan</h1>
          <p>Konfigurasi sistem dan decision engine</p>
        </div>
        <div className="page-actions">
          <ThemeToggle />
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowDecisionForm((v) => !v)}>
            {showDecisionForm ? "Tutup Form" : "Ubah Konfigurasi"}
          </button>
        </div>
      </div>
      <p className="field-hint" style={{ marginBottom: 16 }}>Tema disimpan di localStorage: sinyalbei-theme</p>

      {/* Active Decision Config Display */}
      {active_decision_config && (
        <section className="panel" aria-label="Active Decision Config">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Konfigurasi Keputusan Aktif</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="kv-grid">
              <div><dt>Config Name</dt><dd>{active_decision_config.config_name}</dd></div>
              <div><dt>Min Return Base %</dt><dd>{fmtNum(active_decision_config.min_return_base_pct, 1)}</dd></div>
              <div><dt>ATR Return Multiplier</dt><dd>{fmtNum(active_decision_config.atr_return_multiplier, 2)}</dd></div>
              <div><dt>Max CP Width Base %</dt><dd>{fmtNum(active_decision_config.max_cp_width_base_pct, 1)}</dd></div>
              <div><dt>ATR Width Multiplier</dt><dd>{fmtNum(active_decision_config.atr_width_multiplier, 2)}</dd></div>
              <div><dt>Max Downside CP %</dt><dd>{fmtNum(active_decision_config.max_downside_cp_pct, 1)}</dd></div>
              <div><dt>Min Reward to Risk</dt><dd>{fmtNum(active_decision_config.min_reward_to_risk, 2)}</dd></div>
              <div><dt>Min Confidence Floor</dt><dd>{fmtNum(active_decision_config.min_confidence_floor, 2)}</dd></div>
              <div><dt>Z-Warn Threshold</dt><dd>{fmtNum(active_decision_config.z_warn_threshold, 1)}</dd></div>
              <div><dt>Z-Block Threshold</dt><dd>{fmtNum(active_decision_config.z_block_threshold, 1)}</dd></div>
              <div><dt>IF Warn Threshold</dt><dd>{fmtNum(active_decision_config.iforest_warn_threshold, 2)}</dd></div>
              <div><dt>IF Block Threshold</dt><dd>{fmtNum(active_decision_config.iforest_block_threshold, 2)}</dd></div>
              <div><dt>Max Stale Minutes</dt><dd>{fmtNum(active_decision_config.max_stale_minutes)}</dd></div>
              <div><dt>Stop ATR Multiplier</dt><dd>{fmtNum(active_decision_config.stop_atr_multiplier, 2)}</dd></div>
              <div><dt>Take Profit RR Target</dt><dd>{fmtNum(active_decision_config.take_profit_rr_target, 2)}</dd></div>
            </div>
          </div>
        </section>
      )}

      {/* Decision Config Form */}
      {showDecisionForm && (
        <section className="panel" aria-label="Decision Config">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Update Decision Config</h3>
            </div>
          </div>
          <div className="panel-body">
            <form>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="config_name">Config Name</label>
                  <input
                    id="config_name"
                    type="text"
                    className="input"
                    value={decisionPayload.config_name}
                    onChange={(e) => setDecisionPayload({ ...decisionPayload, config_name: e.target.value })}
                  />
                </div>
                {DECISION_FIELDS.map((field) => (
                  <div className="field" key={field.key}>
                    <label htmlFor={field.key}>{field.label}</label>
                    <input
                      id={field.key}
                      type="number"
                      className="input mono"
                      value={decisionPayload[field.key]}
                      onChange={(e) => setDecisionPayload({ ...decisionPayload, [field.key]: Number(e.target.value) })}
                    />
                  </div>
                ))}
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleUpdateDecisionConfig()}
                  disabled={decisionPayloadIsUnchanged(decisionPayload)}
                >
                  Simpan Konfigurasi
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setShowDecisionForm(false)}
                >
                  Batal
                </button>
              </div>
            </form>
          </div>
        </section>
      )}

      {/* Decision Configs List */}
      {decision_configs && decision_configs.length > 0 && (
        <section className="panel" aria-label="Decision Configs List">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Daftar Konfigurasi Keputusan</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "config_name", label: "Nama Config" },
                { key: "is_active", label: "Aktif", align: "center", render: (v) => (v ? "Ya" : "Tidak") },
                { key: "updated_at", label: "Diperbarui", width: "200px", render: (v) => fmtDateTime(v) },
              ]}
              data={decision_configs}
              rowKey="config_name"
            />
          </div>
        </section>
      )}

      {/* Risk Profiles */}
      {risk_profiles && Object.keys(risk_profiles).length > 0 && (
        <section className="panel" aria-label="Risk Profiles">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Risk Profiles</h3>
            </div>
          </div>
          <div className="panel-body">
            <Table
              columns={[
                { key: "label", label: "Label" },
                { key: "min_return_base_pct", label: "Min Return %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "atr_return_multiplier", label: "ATR Mult", align: "right", render: (v) => fmtNum(v as number, 2) },
                { key: "max_exposure_pct", label: "Max Exposure %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "max_sector_pct", label: "Max Sector %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "max_open_positions", label: "Max Open Positions", align: "center", render: (v) => fmtNum(v as number) },
                { key: "risk_per_trade_pct", label: "Risk per Trade %", align: "right", render: (v) => fmtNum(v as number, 1) },
                { key: "min_avg_value_idr", label: "Min Avg Value IDR", align: "right", render: (v) => fmtIdr(v as number) },
              ]}
              data={Object.entries(risk_profiles).map(([key, val]) => ({ key, ...val }))}
              rowKey="label"
            />
          </div>
        </section>
      )}

      {/* Universe */}
      {universe && (
        <section className="panel" aria-label="Universe">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Universe</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">Total Issuers</div>
                <div className="kpi-value mono">{fmtNum(universe.total_issuers)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Synced Issuers</div>
                <div className="kpi-value mono">{fmtNum(universe.synced_issuers)}</div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Runtime Info */}
      {runtime && (
        <section className="panel" aria-label="Runtime">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Runtime</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="kpi-strip">
              <div className="kpi-item">
                <div className="kpi-label">Environment</div>
                <div className="kpi-value mono">{runtime.environment}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Tokens Configured</div>
                <div className={`kpi-value mono ${runtime.server_tokens_configured ? "" : "neg"}`}>
                  {runtime.server_tokens_configured ? "Ya" : "Tidak"}
                </div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Rate Limit per Menit</div>
                <div className="kpi-value mono">{fmtNum(runtime.rate_limit_per_min)}</div>
              </div>
              <div className="kpi-item">
                <div className="kpi-label">Pipeline Worker Mode</div>
                <div className="kpi-value mono">{runtime.pipeline_worker_mode}</div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Notes */}
      {notes && (
        <section className="panel" aria-label="Notes">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">Notes</h3>
            </div>
          </div>
          <div className="panel-body">
            <div className="split-grid">
              <div>
                <strong>Decision Engine:</strong> {notes.decision_engine}
              </div>
              <div>
                <strong>Tokens:</strong> {notes.tokens}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};

// Helper: check if decision payload is unchanged from defaults
function decisionPayloadIsUnchanged(payload: any): boolean {
  const defaults = {
    min_return_base_pct: 1.0,
    atr_return_multiplier: 0.55,
    max_cp_width_base_pct: 12.0,
    atr_width_multiplier: 2.2,
    max_downside_cp_pct: -3.5,
    min_reward_to_risk: 0.8,
    min_confidence_floor: 0.45,
    z_warn_threshold: 1.5,
    z_block_threshold: 2.0,
    iforest_warn_threshold: 0.5,
    iforest_block_threshold: 0.65,
    max_stale_minutes: 2880,
    stop_atr_multiplier: 1.5,
    take_profit_rr_target: 2.0,
  };
  return Object.entries(defaults).every(([key, value]) => payload[key] === value);
}