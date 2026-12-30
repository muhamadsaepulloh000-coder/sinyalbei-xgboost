import type React from "react";
import type { ViewId } from "../navigation";

import { Dashboard } from "./Dashboard";
import { HistoricalData } from "./HistoricalData";
import { MarketOverview } from "./MarketOverview";
import { StockScreener } from "./StockScreener";
import { StockDetail } from "./StockDetail";
import { TradingSignals } from "./TradingSignals";
import { PredictionAnalytics } from "./PredictionAnalytics";
import { ModelPerformance } from "./ModelPerformance";
import { Backtesting } from "./Backtesting";
import { PortfolioRisk } from "./PortfolioRisk";
import { DataManagement } from "./DataManagement";
import { SystemMonitoring } from "./SystemMonitoring";
import { Settings } from "./Settings";

export const VIEW_COMPONENTS: Record<ViewId, React.FC> = {
  dashboard: Dashboard,
  market: MarketOverview,
  historical: HistoricalData,
  screener: StockScreener,
  stock: StockDetail,
  signals: TradingSignals,
  prediction: PredictionAnalytics,
  performance: ModelPerformance,
  backtest: Backtesting,
  portfolio: PortfolioRisk,
  data: DataManagement,
  monitoring: SystemMonitoring,
  settings: Settings,
};
