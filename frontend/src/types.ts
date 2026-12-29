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
    model_artifacts?: number;
    survivorship_audit: SurvivorshipEntry[];
  };
  ihsg: {
    date: string;
    close: number;
    change_pct: number;
  } | null;
  market_status?: {
    session: string;
    label: string;
    is_open: boolean;
    wib_time: string;
  };
  data?: {
    source: string;
    license: string;
    freshness: string;
    latest_trade_date?: string | null;
    stale_minutes?: number | null;
    freshness_status?: string;
  };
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
  model_as_of_date?: string;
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
  drift_recent?: number;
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

export interface DecisionDetail {
  risk_mode: "konservatif" | "moderat" | "agresif";
  risk_profile: {
    label: string;
    max_exposure_pct: number;
    max_sector_pct: number;
    max_open_positions: number;
    risk_per_trade_pct: number;
    min_avg_value_idr: number;
  };
  decision: "buy" | "sell" | "hold" | "no_trade";
  gate: "lolos" | "waspada" | "diblokir";
  score: number;
  score_breakdown: Record<string, number>;
  size_multiplier: number;
  sell_subtype: string | null;
  sell_subtype_label: string | null;
  layers: {
    prediction: string;
    conformal: string;
    risk_gate: string;
  };
  why_not_buy: string | null;
  invalidation: string;
  valid_until: string;
  rationale: string;
  notification_eligible: boolean;
  action_levels: {
    entry_zone_idr: [number, number] | null;
    stop_loss_idr: number;
    take_profit_idr: number;
    rr_ratio: number;
  };
  horizon_consensus: { horizon: string; return_pct: number; kind: string }[];
  model_version: string | null;
}

export interface MarketContext {
  available: boolean;
  spot_price?: number;
  tick_size?: number;
  ma20?: number;
  ma50?: number;
  ma200?: number;
  above_ma20?: boolean;
  above_ma50?: boolean;
  above_ma200?: boolean;
  rsi_14?: number;
  adx_14?: number;
  atr_14_idr?: number;
  atr_14_pct?: number;
  realized_vol_20d_pct?: number;
  structure?: string;
  trend_regime?: string;
  vol_regime?: string;
  avg_vol_20_lots?: number;
  avg_value_20_idr?: number;
  spread_proxy_pct?: number;
  liquidity_ok?: boolean;
  ret_5d_pct?: number;
  ret_20d_pct?: number;
  rs_vs_ihsg_5d_pct?: number;
  rs_vs_ihsg_20d_pct?: number;
  beta_ihsg_60d?: number;
  corr_ihsg_60d?: number;
  ihsg_trend?: string;
  market_wind?: "tailwind" | "headwind" | "netral";
}

export interface StressTestData {
  evaluated_lots: number;
  used_fallback_alloc: boolean;
  position_value_idr: number;
  scenarios: {
    scenario: string;
    shock_pct: number;
    target_price: number;
    pnl_idr: number;
    portfolio_impact_pct: number;
    note: string;
  }[];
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
  decision_detail?: DecisionDetail | null;
  market_context?: MarketContext | null;
  stress_test?: StressTestData | null;
  fundamentals?: {
    pe: number | null;
    pbv: number | null;
    roe: number | null;
    nim: number | null;
    npl: number | null;
    source: string;
    fetched_at: string;
  } | null;
  events?: { ticker: string; event_type: string; event_date: string; source: string }[];
  news?: { headline: string; url: string; source: string; published_at: string; sentiment_label?: string }[];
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
  monitoring?: {
    target_pct: number;
    rolling_coverage_pct: number | null;
    calibration_gap_pp: number | null;
    sample_count: number;
    alarm_status: "stabil" | "waspada" | "degradasi";
  };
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
  sharpe_ratio: number | null;
  max_drawdown_pct: number;
  win_rate_pct: number | null;
  avg_trade_ret_pct: number | null;
  profit_factor?: number | null;
  total_trades: number;
  blocked_trades: number;
  capacity_rejected?: number;
}

export interface BacktestPoint {
  trade_date: string;
  ihsg_idx: number;
  naive_idx: number;
  xgb_only: number;
  xgb_cp: number;
  xgb_vol: number;
  xgb_cp_vol: number;
  full_sys?: number | null;
}

export interface BootstrapComparisonRow {
  comparison: string;
  is_primary: number;
  mean_diff_pct: number;
  ci_low_pct: number;
  ci_high_pct: number;
  p_value: number;
  p_value_holm: number;
  significant_95: number;
  n_days: number;
  n_reps: number;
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
  bootstrap?: BootstrapComparisonRow[];
  sensitivity?: {
    cost_rt_pct: number;
    avg_net_ret_pct: number;
    win_rate_pct: number;
    sample_trades: number;
  }[];
  robustness?: {
    raw_sharpe: number;
    deflated_sharpe_proxy: number;
    trials_adjusted: number;
    oos_observations: number;
  };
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
