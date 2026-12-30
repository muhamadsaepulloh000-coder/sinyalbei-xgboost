export type RiskMode = "konservatif" | "moderat" | "agresif";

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
  job_id?: string;
  status?: string;
  events?: unknown[];
}

export interface ModelRunSummary {
  tickers_trained?: number;
  tickers_failed?: number;
  total_oos_preds?: number;
  oos_mae_pct?: number;
  oos_rmse_pct?: number;
  empirical_coverage_sliding_pct?: number;
  empirical_coverage_split_pct?: number;
  mean_width_pct?: number;
  adwin_total_drifts?: number;
  date_range?: string[];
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
  summary: ModelRunSummary;
  message: string;
  summary_json?: string | null;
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
    source: string | null;
    license: string;
    disclosure?: string;
    freshness: string;
    latest_trade_date?: string | null;
    stale_minutes?: number | null;
    freshness_status?: string;
    degraded?: boolean;
    sync_status?: string;
    last_sync_at?: string | null;
    sync?: {
      job_status: string;
      status: string;
      requested_provider?: string | null;
      provider_selection?: string | null;
      provider_fallback?: boolean;
      error?: string | null;
      ihsg_status?: string | null;
      failed_count?: number | null;
      rejected_quality?: number | null;
    };
    quality?: {
      total_checks: number;
      valid_checks: number;
      total_outliers: number;
      last_checked_at: string | null;
      latest_check?: {
        ticker: string;
        source: string;
        valid: boolean;
        reasons: string[];
        latest_date: string | null;
        stale_minutes: number | null;
        checked_at: string;
      } | null;
    };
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
  decision_score?: number;
  size_multiplier: number;
  reward_to_risk: number;
  stop_loss_pct?: number;
  take_profit_pct?: number;
  invalidation?: string;
  valid_until?: string;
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
  risk_mode: RiskMode;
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

export interface FundamentalSnapshot {
  ticker?: string;
  pe: number | null;
  pbv: number | null;
  roe: number | null;
  nim: number | null;
  npl: number | null;
  source: string;
  fetched_at: string;
  license_note?: string;
}

export interface NewsItem {
  ticker?: string;
  headline: string;
  url: string;
  source: string;
  published_at: string;
  sentiment_label?: string;
  license_note?: string;
}

export interface StockEventItem {
  ticker: string;
  event_type: string;
  event_date: string;
  source: string;
  description?: string | null;
  license_note?: string;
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
    last_synced_at?: string | null;
  };
  signal: SignalItem | null;
  decision_detail?: DecisionDetail | null;
  market_context?: MarketContext | null;
  stress_test?: StressTestData | null;
  fundamentals?: FundamentalSnapshot | null;
  events?: StockEventItem[];
  news?: NewsItem[];
  ohlcv: OhlcvBar[];
  signal_history: SignalHistoryRow[];
  adwin_events: AdwinEvent[];
  latest_run: ModelRun | null;
}

export interface CalibrationPoint {
  alpha: number;
  target_pct: number;
  split_cp_pct: number;
  sliding_cp_pct: number;
  mean_width_pct: number;
  q_hat_pct: number;
}

export interface CalibrationResponse {
  run_id: string | null;
  cp_method?: string;
  alpha?: number;
  summary: ModelRunSummary;
  points: CalibrationPoint[];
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

export interface SensitivityRow {
  cost_rt_pct: number;
  avg_net_ret_pct: number;
  win_rate_pct: number;
  sample_trades: number;
}

export interface RobustnessInfo {
  raw_sharpe: number;
  deflated_sharpe_proxy: number;
  trials_adjusted: number;
  oos_observations: number;
}

export interface AblationResponse {
  run_id: string | null;
  summary?: ModelRunSummary;
  metrics: AblationMetricRow[];
  series: BacktestPoint[];
  trades: BacktestTrade[];
  bootstrap?: BootstrapComparisonRow[];
  sensitivity?: SensitivityRow[];
  robustness?: RobustnessInfo;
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

export interface MarketMover {
  ticker: string;
  company_name: string;
  sector: string;
  trading_status: string;
  is_lq45: boolean;
  trade_date: string;
  close: number;
  volume: number;
  value_idr: number;
  change_pct: number | null;
}

export interface SectorBreadth {
  sector: string;
  count: number;
  advancers: number;
  decliners: number;
  avg_change_pct: number;
}

export interface MarketOverviewResponse {
  as_of_date: string | null;
  universe: {
    total: number;
    advancers: number;
    decliners: number;
    unchanged: number;
    no_previous_bar: number;
  };
  ihsg: { date: string; close: number; change_pct: number } | null;
  top_gainers: MarketMover[];
  top_losers: MarketMover[];
  most_active: MarketMover[];
  sectors: SectorBreadth[];
  signals_summary: {
    run_id: string | null;
    gate_counts: Record<string, number>;
    decision_counts: Record<string, number>;
  };
  freshness: {
    stale_minutes: number | null;
    freshness_status: string;
    degraded?: boolean;
    sync_status?: string;
    last_sync_at?: string | null;
  };
  provenance: {
    source: string | null;
    license_note: string;
    value_note: string;
    breadth_basis: string;
  };
}

export interface QualitySummary {
  total_checks: number;
  valid_checks: number;
  total_outliers: number;
  last_checked_at: string | null;
}

export interface MonitoringJob {
  job_id: string;
  kind: string;
  status: string;
  progress: number;
  total: number;
  request?: unknown;
  result?: unknown;
  error?: string | null;
  created_at?: string;
  updated_at?: string;
  priority?: number;
  attempts?: number;
}

export interface AuditLogRow {
  correlation_id?: string | null;
  action: string;
  actor: string;
  role?: string | null;
  resource?: string | null;
  outcome: string;
  details?: unknown;
  created_at: string;
}

export interface MonitoringResponse {
  time: string;
  database: {
    path_name: string;
    size_bytes: number;
    integrity: string;
    foreign_key_violations: number;
    migration_version: number;
    table_counts: Record<string, number | null>;
  };
  freshness: {
    latest_trade_date: string | null;
    stale_minutes: number | null;
    freshness_status: string;
    market_status: { session: string; label: string; is_open: boolean; wib_time: string };
    quality: QualitySummary;
  };
  pipeline: {
    task_state: PipelineTask;
    active_jobs: MonitoringJob[];
    job_counts: Record<string, number>;
    recent_jobs: MonitoringJob[];
  };
  observability: {
    metrics: Record<string, unknown>;
    audit_logs: AuditLogRow[];
  };
  latest_run: ModelRun | null;
  drift: {
    summary: {
      run_id?: string;
      events?: number;
      tickers?: number;
      first_date?: string | null;
      last_date?: string | null;
    };
    recent_events: AdwinEvent[];
  };
  coverage: {
    target_pct?: number;
    rolling_coverage_pct?: number | null;
    calibration_gap_pp?: number | null;
    sample_count?: number;
    alarm_status?: string;
  };
}

export interface DataManagementTicker {
  ticker: string;
  company_name: string;
  sector: string;
  trading_status: string;
  is_bank: number;
  is_lq45: number;
  board?: string;
  note?: string;
  row_count: number;
  last_date: string | null;
  last_synced_at: string | null;
  last_close: number | null;
  quality_valid: boolean | null;
  quality_reasons: string[];
  missing_bars: number | null;
  outliers: number | null;
  duplicate_dates: number | null;
  quality_latest_date: string | null;
  stale_minutes: number | null;
  quality_checked_at: string | null;
  source: string | null;
}

export interface DataManagementResponse {
  overview: {
    total_issuers: number;
    synced_issuers: number;
    unsynced_issuers: string[];
    total_ohlcv_bars: number;
    tickers_with_ohlcv: number;
    date_range: [string | null, string | null];
    freshness_status: string;
    stale_minutes: number | null;
    degraded?: boolean;
    sync_status?: string;
  };
  table_counts: Record<string, number>;
  quality: QualitySummary;
  invalid_quality: { ticker: string; reasons: string[]; missing_bars: number | null }[];
  tickers: DataManagementTicker[];
  stale_tickers: { ticker: string; trading_status: string; last_date: string | null; row_count: number }[];
  survivorship_audit: SurvivorshipEntry[];
  jobs: MonitoringJob[];
  enrichment: {
    market_events: number;
    news_items: number;
    fundamental_snapshots: number;
    news_sentiment_scores: number;
    live_feed_configured: boolean;
    note: string;
  };
  provenance: {
    source: string | null;
    license_note: string;
    quality_method: string;
  };
}

export interface DecisionConfig {
  config_name: string;
  min_return_base_pct: number;
  atr_return_multiplier: number;
  max_cp_width_base_pct: number;
  atr_width_multiplier: number;
  max_downside_cp_pct: number;
  min_reward_to_risk: number;
  min_confidence_floor: number;
  z_warn_threshold: number;
  z_block_threshold: number;
  iforest_warn_threshold: number;
  iforest_block_threshold: number;
  max_stale_minutes: number;
  stop_atr_multiplier: number;
  take_profit_rr_target: number;
}

export interface RiskProfileConfig {
  label: string;
  min_return_base_pct?: number;
  atr_return_multiplier?: number;
  max_cp_width_base_pct?: number;
  atr_width_multiplier?: number;
  max_downside_cp_pct?: number;
  min_reward_to_risk?: number;
  min_confidence_floor?: number;
  z_warn_threshold?: number;
  z_block_threshold?: number;
  iforest_warn_threshold?: number;
  iforest_block_threshold?: number;
  max_stale_minutes?: number;
  stop_atr_multiplier?: number;
  take_profit_rr_target?: number;
  max_exposure_pct: number;
  max_sector_pct: number;
  max_open_positions: number;
  risk_per_trade_pct: number;
  min_avg_value_idr: number;
}

export interface SettingsResponse {
  active_decision_config: DecisionConfig;
  decision_configs: { config_name: string; is_active: boolean; updated_at: string }[];
  risk_profiles: Record<string, RiskProfileConfig>;
  defaults: { alpha: number; horizon_days: number; z_block: number };
  universe: { total_issuers: number; synced_issuers: number };
  latest_run: { run_id: string; horizon_days: number; alpha: number } | null;
  runtime: {
    environment: string;
    server_tokens_configured: boolean;
    rate_limit_per_min: number;
    pipeline_worker_mode: string;
  };
  notes: { decision_engine: string; tokens: string };
}

export interface ArtifactRunHealth {
  run_id: string;
  count: number;
  missing_files: number;
}

export interface ModelPerformanceResponse {
  runs: ModelRun[];
  run_count: number;
  latest: ModelRun | null;
  latest_summary: ModelRunSummary;
  artifacts: { total: number; missing_files: number; by_run: ArtifactRunHealth[] };
  residual_stats: {
    run_id: string;
    count: number;
    mean_abs_err_pct: number | null;
    max_abs_err_pct: number | null;
  }[];
  calibration_points: CalibrationPoint[];
  bootstrap: { count: number; note: string | null };
  provenance: { source: string; note: string };
}

/* ==========================================================================
   StockScope — Historical Data
   ========================================================================== */

export type HistoryInterval = "daily" | "weekly" | "monthly";

export interface HistoryRecord {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  adj_close: number;
  volume: number;
  change_pct: number | null;
}

export interface HistoryInsights {
  highest_close: number | null;
  highest_close_date: string | null;
  lowest_close: number | null;
  lowest_close_date: string | null;
  average_close: number | null;
  highest_volume: number | null;
  highest_volume_date: string | null;
  average_volume: number | null;
  total_trading_days: number;
  period_return_pct: number | null;
  volatility_annual_pct: number | null;
}

export interface HistoryQuality {
  source: string | null;
  last_synced_at: string | null;
  last_date: string | null;
  frequency: string;
  record_count: number;
  missing_bars: number | null;
  duplicate_dates: number | null;
  outliers: number | null;
  valid: boolean | null;
  reasons: string[];
  checked_at: string | null;
  adjustment_note: string;
  status: "verified" | "warning" | "incomplete";
}

export interface HistoryQuote {
  as_of_date: string | null;
  price: number | null;
  prev_close: number | null;
  change_pct: number | null;
  open: number | null;
  day_high: number | null;
  day_low: number | null;
  volume: number | null;
}

export interface StockHistoryResponse {
  ticker: string;
  yahoo_symbol: string;
  company_name: string;
  sector: string;
  exchange: string;
  currency: string;
  interval: HistoryInterval;
  start: string | null;
  end: string | null;
  records: HistoryRecord[];
  insights: HistoryInsights;
  quality: HistoryQuality;
  quote: HistoryQuote;
}

export interface BaselineModelRow {
  name: string;
  label: string;
  kind: string;
  mae_pct: number | null;
  rmse_pct: number | null;
  dir_acc_pct: number | null;
  precision_pct: number | null;
  recall_pct: number | null;
  f1: number | null;
}

export interface BaselineResponse {
  run_id: string | null;
  evaluation_rows: number;
  date_range: [string, string] | null;
  models: BaselineModelRow[];
  provenance: { source?: string; method?: string; note: string };
}

export interface InferResponse {
  ticker: string;
  run_id: string;
  horizon: number;
  artifact_sha256?: string;
  alpha?: number;
  q_hat_pct?: number | null;
  cp_method?: string | null;
  prediction?: number[] | number;
  predictions?: number[];
  shap?: unknown;
  explanation_available?: boolean;
  cp_note?: string;
  [key: string]: unknown;
}

export interface PipelineTriggerResponse {
  started: boolean;
  kind?: string;
  job_id?: string;
  status?: string;
}
