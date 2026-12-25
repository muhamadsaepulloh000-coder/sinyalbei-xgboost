export interface SurvivorshipEntry {
  ticker: string;
  company_name: string;
  trading_status: string;
  note: string;
}

export interface PipelineTask {
  running: boolean;
  kind: "sync" | "train" | null;
  message: string;
  progress: number;
  total: number;
  last_result: Record<string, unknown> | null;
  last_error: string | null;
  updated_at: string | null;
}

export interface ModelRun {
  run_id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  horizon_days: number;
  alpha: number;
  cp_method: string;
  z_threshold: number;
  if_threshold: number;
  train_window: number;
  cp_window: number;
  tickers_trained: number;
  tickers_failed: number;
  total_oos_preds: number;
  summary: {
    oos_mae_pct?: number;
    oos_rmse_pct?: number;
    empirical_coverage_sliding_pct?: number;
    empirical_coverage_split_pct?: number;
    mean_width_pct?: number;
    adwin_total_drifts?: number;
    date_range?: string[];
  };
  message: string;
}

export interface MetaResponse {
  universe: {
    total_issuers: number;
    synced_issuers: number;
    total_banks: number;
    synced_banks: number;
    total_lq45: number;
    total_ohlcv_rows: number;
    survivorship_audit: SurvivorshipEntry[];
  };
  ihsg: {
    date: string;
    close: number;
    change_pct: number;
  } | null;
  latest_run: ModelRun | null;
  task: PipelineTask;
  disclaimer: string;
}

export interface ShapItem {
  feature: string;
  code: string;
  value: number;
  shap: number;
}

export interface SignalItem {
  run_id: string;
  ticker: string;
  company_name: string;
  sector: string;
  is_bank: number;
  is_lq45: number;
  board: string;
  trading_status: string;
  note: string;
  as_of_date: string;
  horizon_days: number;
  spot_price: number;
  prev_close: number;
  change_pct: number;
  pred_return_pct: number;
  pred_price: number;
  cp_lower_pct: number;
  cp_upper_pct: number;
  cp_lower_price: number;
  cp_upper_price: number;
  cp_width_pct: number;
  q_hat_pct: number;
  vol_ratio_ma20: number;
  vol_zscore_20: number;
  iforest_score: number;
  anomaly_type: string;
  gate_status: "lolos" | "waspada" | "diblokir";
  decision: "buy" | "sell" | "hold" | "no_trade";
  decision_label: string;
  size_multiplier: number;
  reward_to_risk: number;
  rationale: string;
  tick_size: number;
  oos_mae_pct: number | null;
  oos_rmse_pct: number | null;
  oos_dir_acc_pct: number | null;
  oos_coverage_pct: number | null;
  adwin_drifts: number;
  shap?: ShapItem[];
}

export interface SignalsResponse {
  run_id: string | null;
  as_of_date?: string;
  thresholds?: { z_block: number; if_block: number; z_warn: number; if_warn: number };
  sectors: string[];
  counts: { lolos: number; waspada: number; diblokir: number };
  signals: SignalItem[];
}

export interface OhlcvBar {
  trade_date: string;
  open_price: number;
  high_price: number;
  low_price: number;
  close_price: number;
  volume: number;
  ma20_vol: number;
  vol_zscore: number;
}

export interface SignalHistoryRow {
  trade_date: string;
  close_price: number;
  pred_return_pct: number;
  actual_ret_pct: number | null;
  cp_lower_pct: number;
  cp_upper_pct: number;
  is_covered: number | null;
  vol_zscore_20: number;
  iforest_score: number;
  decision: string;
  adwin_drift: number;
}

export interface AdwinEvent {
  ticker?: string;
  event_date: string;
  old_mean: number;
  new_mean: number;
  window_len: number;
}

export interface StockDetailResponse {
  issuer: {
    ticker: string;
    yahoo_symbol: string;
    company_name: string;
    sector: string;
    is_bank: number;
    is_lq45: number;
    board: string;
    trading_status: string;
    note: string;
    row_count: number;
    last_date: string | null;
    last_close: number | null;
  };
  signal: SignalItem | null;
  ohlcv: OhlcvBar[];
  signal_history: SignalHistoryRow[];
  adwin_events: AdwinEvent[];
  latest_run: ModelRun | null;
}

export interface CalibrationResponse {
  run_id: string | null;
  cp_method?: string;
  alpha?: number;
  summary: ModelRun["summary"];
  points: {
    alpha: number;
    target_pct: number;
    split_cp_pct: number;
    sliding_cp_pct: number;
    mean_width_pct: number;
    q_hat_pct: number;
  }[];
  residuals: number[];
  adwin_events: AdwinEvent[];
}

export interface AnomalyRow {
  ticker: string;
  company_name: string;
  is_bank: number;
  sector: string;
  as_of_date: string;
  vol_ratio_ma20: number;
  vol_zscore_20: number;
  iforest_score: number;
  change_pct: number;
  anomaly_type: string;
  rationale: string;
  pred_return_pct: number;
}

export interface AnomaliesResponse {
  run_id: string | null;
  thresholds: { z_block?: number; if_block?: number; z_warn?: number };
  events: AnomalyRow[];
}

export interface AblationMetricRow {
  variant: string;
  label: string;
  mae_pct: number | null;
  rmse_pct: number | null;
  dir_acc_pct: number | null;
  precision_pct: number | null;
  recall_pct: number | null;
  f1_pct: number | null;
  picp_pct: number | null;
  mpiw_pct: number | null;
  total_return_pct: number;
  cagr_pct: number;
  sharpe_ratio: number;
  max_drawdown_pct: number;
  win_rate_pct: number;
  avg_trade_ret_pct: number;
  total_trades: number;
  blocked_trades: number;
}

export interface BacktestPoint {
  trade_date: string;
  ihsg_idx: number;
  naive_idx: number;
  xgb_only: number;
  xgb_cp: number;
  xgb_vol: number;
  xgb_cp_vol: number;
}

export interface BacktestTrade {
  ticker: string;
  entry_date: string;
  exit_date: string;
  entry_price: number;
  exit_price: number;
  gross_ret_pct: number;
  net_ret_pct: number;
  exit_reason: string;
  vol_zscore: number;
}

export interface AblationResponse {
  run_id: string | null;
  summary?: ModelRun["summary"];
  metrics: AblationMetricRow[];
  series: BacktestPoint[];
  trades: BacktestTrade[];
}

export interface PositionSizeResult {
  valid: boolean;
  error?: string;
  blocked?: boolean;
  lots?: number;
  shares?: number;
  gross_order?: number;
  buy_fee?: number;
  sell_fee_est?: number;
  max_loss_net?: number;
  capital_used_pct?: number;
  effective_risk_pct?: number;
  entry_price?: number;
  stop_loss_price?: number;
  tick_size?: number;
  note?: string;
}

export interface PortfolioEntry {
  id: number;
  ticker: string;
  shares: number;
  entry_price: number;
  transaction_date: string;
  created_at: string;
}

export interface PortfolioPosition {
  ticker: string;
  shares: number;
  cost_basis: number;
  average_entry_price: number;
  entries_count: number;
}

export interface PortfolioResponse {
  entries: PortfolioEntry[];
  positions: PortfolioPosition[];
}

export interface PortfolioEntryPayload {
  ticker: string;
  shares?: number;
  lots?: number;
  entry_price: number;
  transaction_date: string;
}

export interface QuoteRefreshResponse {
  ok: boolean;
  ticker: string;
  price?: number;
  change_pct?: number;
  date?: string;
  source?: string;
  fetched_at?: string;
  freshness_status?: "delayed_or_eod" | "fresh" | "stale";
  license_note?: string;
  error?: string;
}
