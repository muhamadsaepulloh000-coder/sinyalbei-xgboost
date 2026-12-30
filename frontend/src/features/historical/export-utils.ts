import type { HistoryRecord, StockHistoryResponse } from "../../types";

const EXPORT_COLUMNS = ["Date", "Open", "High", "Low", "Close", "Adj Close", "Volume", "Change %"] as const;

export interface ExportMeta {
  ticker: string;
  company_name: string;
  interval: string;
  start: string | null;
  end: string | null;
  source: string | null;
  adjustment_note: string;
}

export function buildExportMeta(history: StockHistoryResponse): ExportMeta {
  return {
    ticker: history.ticker,
    company_name: history.company_name,
    interval: history.interval,
    start: history.start,
    end: history.end,
    source: history.quality.source,
    adjustment_note: history.quality.adjustment_note,
  };
}

function escapeCsvCell(value: string | number | null): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function recordRow(record: HistoryRecord): (string | number | null)[] {
  return [
    record.date,
    record.open,
    record.high,
    record.low,
    record.close,
    record.adj_close,
    record.volume,
    record.change_pct,
  ];
}

export function historyToCsv(records: readonly HistoryRecord[], meta: ExportMeta): string {
  const header = EXPORT_COLUMNS.join(",");
  const metaLines = [
    `# SinyalBEI export — ${meta.ticker} (${meta.company_name})`,
    `# Interval: ${meta.interval}; Rentang: ${meta.start ?? "awal"} s/d ${meta.end ?? "akhir"}`,
    `# Sumber: ${meta.source ?? "tidak tercatat"}; ${meta.adjustment_note}`,
  ].join("\n");
  const rows = records.map((record) => recordRow(record).map(escapeCsvCell).join(","));
  return [metaLines, header, ...rows].join("\n");
}

export function historyToJson(records: readonly HistoryRecord[], meta: ExportMeta): string {
  return JSON.stringify(
    {
      meta: { ...meta, record_count: records.length, columns: EXPORT_COLUMNS },
      records,
    },
    null,
    2,
  );
}

function escapeXml(text: string): string {
  // Entities are built by concatenation so no editor/toolchain decodes them.
  return text
    .replace(/&/g, "&" + "amp;")
    .replace(/</g, "&" + "lt;")
    .replace(/>/g, "&" + "gt;")
    .replace(/"/g, "&" + "quot;")
    .replace(/'/g, "&" + "apos;");
}

/** SpreadsheetML 2003 — opens natively in Excel and LibreOffice. */
export function historyToExcelXml(records: readonly HistoryRecord[], meta: ExportMeta): string {
  const cell = (value: string | number | null, type: "String" | "Number") =>
    `<Cell><Data ss:Type="${type}">${escapeXml(value === null || value === undefined ? "" : String(value))}</Data></Cell>`;
  const headerRow = `<Row>${EXPORT_COLUMNS.map((column) => cell(column, "String")).join("")}</Row>`;
  const dataRows = records
    .map((record) => {
      const row = recordRow(record);
      const cells = row
        .map((value) => cell(value, typeof value === "number" ? "Number" : "String"))
        .join("");
      return `<Row>${cells}</Row>`;
    })
    .join("");

  return [
    '<?xml version="1.0"?>',
    '<?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    `<DocumentProperties xmlns="urn:schemas-microsoft-com:office:office"><Title>SinyalBEI ${escapeXml(meta.ticker)} — ${escapeXml(meta.company_name)}</Title></DocumentProperties>`,
    '<Worksheet ss:Name="Historical">',
    "<Table>",
    headerRow,
    dataRows,
    "</Table>",
    "</Worksheet>",
    "</Workbook>",
  ].join("");
}

export function downloadTextFile(filename: string, mimeType: string, content: string): void {
  const blob = new Blob([`\uFEFF${content}`], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
