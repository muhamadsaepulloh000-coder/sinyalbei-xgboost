import React, { useCallback } from "react";
import { Code2, Download, FileSpreadsheet, RefreshCw } from "lucide-react";
import {
  buildExportMeta,
  downloadTextFile,
  historyToCsv,
  historyToExcelXml,
  historyToJson,
} from "./export-utils";
import type { HistoryRecord, StockHistoryResponse } from "../../types";

interface ExportManagerProps {
  history: StockHistoryResponse;
  records?: HistoryRecord[];
  onExported?: (message: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export const ExportManager: React.FC<ExportManagerProps> = ({
  history,
  records = history.records,
  onExported,
  onRefresh,
  refreshing = false,
}) => {
  const meta = buildExportMeta(history);
  const baseName = `sinyalbei-${history.ticker.toLowerCase()}-${history.interval}`;

  const download = useCallback(
    (format: "csv" | "xlsx" | "json") => {
      if (records.length === 0) {
        onExported?.("Tidak ada data untuk diekspor.");
        return;
      }
      if (format === "csv") {
        downloadTextFile(`${baseName}.csv`, "text/csv", historyToCsv(records, meta));
        onExported?.(`CSV berhasil diunduh (${records.length} baris).`);
      } else if (format === "xlsx") {
        downloadTextFile(`${baseName}.xls`, "application/vnd.ms-excel", historyToExcelXml(records, meta));
        onExported?.(`File Excel berhasil diunduh (${records.length} baris).`);
      } else {
        downloadTextFile(`${baseName}.json`, "application/json", historyToJson(records, meta));
        onExported?.(`JSON berhasil diunduh (${records.length} baris).`);
      }
    },
    [baseName, meta, onExported, records],
  );

  return (
    <div className="ss-export-bar" role="group" aria-label="Aksi data dan ekspor">
      {onRefresh && (
        <button
          type="button"
          className="ss-action-btn is-neutral"
          onClick={onRefresh}
          disabled={refreshing}
        >
          <RefreshCw size={14} aria-hidden="true" className={refreshing ? "spin" : undefined} />
          <span>{refreshing ? "Memuat..." : "Refresh Data"}</span>
        </button>
      )}
      <button type="button" className="ss-action-btn is-csv" onClick={() => download("csv")}>
        <Download size={14} aria-hidden="true" />
        <span>Download CSV</span>
      </button>
      <button type="button" className="ss-action-btn is-excel" onClick={() => download("xlsx")}>
        <FileSpreadsheet size={14} aria-hidden="true" />
        <span>Download Excel</span>
      </button>
      <button type="button" className="ss-action-btn is-json" onClick={() => download("json")}>
        <Code2 size={14} aria-hidden="true" />
        <span>Export JSON</span>
      </button>
    </div>
  );
};
