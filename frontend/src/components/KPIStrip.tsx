import React from "react";

interface KPIItem {
  label: string;
  value: string | number;
  delta?: string;
  deltaPositive?: boolean;
  trend?: "up" | "down" | "neutral";
}

interface KPIStripProps {
  items: KPIItem[];
}

export const KPIStrip: React.FC<KPIStripProps> = ({ items }) => {
  return (
    <div className="kpi-strip">
      {items.map((item, idx) => {
        const trendColor = item.trend === "up" ? "pos" : item.trend === "down" ? "neg" : "neutral";
        return (
          <div key={idx} className="kpi-item">
            <div className="kpi-label">{item.label}</div>
            <div className="kpi-value">{item.value}</div>
            {item.delta && (
              <div className={`kpi-delta ${trendColor}`}>
                {item.deltaPositive ? "+" : ""}{item.delta}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
