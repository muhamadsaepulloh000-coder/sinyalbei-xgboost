import React, { useMemo } from "react";
import {
  columnFilteringFeature,
  createColumnHelper,
  createCoreRowModel,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type Row,
} from "@tanstack/react-table";
import { CalendarDays, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { fmtIdr, fmtInt, fmtPrice, fmtShortDate, fmtSigned } from "../../api";
import type { HistoryRecord } from "../../types";

const HISTORY_FEATURES = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  coreRowModel: createCoreRowModel(),
  filteredRowModel: createFilteredRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
});

const historyColumnHelper = createColumnHelper<typeof HISTORY_FEATURES, HistoryRecord>();

function changeColorClass(changePct: number | null): string {
  if (changePct === null || changePct === 0) return "neutral";
  return changePct > 0 ? "pos" : "neg";
}

function fmtDateLabel(iso: string): string {
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  return `${fmtShortDate(iso)} ${parts[0]}`;
}

const HISTORY_COLUMNS = historyColumnHelper.columns([
  historyColumnHelper.accessor("date", {
    header: "Date",
    cell: (info) => <span className="mono ss-date-cell">{fmtDateLabel(info.getValue())}</span>,
  }),
  historyColumnHelper.accessor("open", {
    header: "Open",
    cell: (info) => <span className="num mono">{fmtPrice(info.getValue())}</span>,
  }),
  historyColumnHelper.accessor("high", {
    header: "High",
    cell: (info) => <span className="num mono">{fmtPrice(info.getValue())}</span>,
  }),
  historyColumnHelper.accessor("low", {
    header: "Low",
    cell: (info) => <span className="num mono">{fmtPrice(info.getValue())}</span>,
  }),
  historyColumnHelper.accessor("close", {
    header: "Close",
    cell: (info) => {
      const changePct = info.row.original.change_pct;
      return (
        <span className={`num mono ss-close-cell ${changeColorClass(changePct)}`}>
          {fmtPrice(info.getValue())}
        </span>
      );
    },
  }),
  historyColumnHelper.accessor("adj_close", {
    header: "Adj Close",
    cell: (info) => <span className="num mono muted">{fmtPrice(info.getValue())}</span>,
  }),
  historyColumnHelper.accessor("volume", {
    header: "Volume",
    cell: (info) => <span className="num mono">{fmtInt(info.getValue())}</span>,
  }),
  historyColumnHelper.accessor("change_pct", {
    header: "Change",
    sortFn: (
      rowA: Row<typeof HISTORY_FEATURES, HistoryRecord>,
      rowB: Row<typeof HISTORY_FEATURES, HistoryRecord>,
    ) =>
      (rowA.original.change_pct ?? Number.NEGATIVE_INFINITY) -
      (rowB.original.change_pct ?? Number.NEGATIVE_INFINITY),
    cell: (info) => {
      const value = info.getValue();
      return (
        <span className={`num mono ${changeColorClass(value)}`}>
          {value === null ? "—" : fmtSigned(value, 2, "%")}
        </span>
      );
    },
  }),
]);

const PAGE_SIZES = [5, 10, 25, 50, 100];

function buildPageNumbers(current: number, total: number): (number | "dots")[] {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i);
  const pages: (number | "dots")[] = [0];
  const start = Math.max(1, current - 1);
  const end = Math.min(total - 2, current + 1);
  if (start > 1) pages.push("dots");
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < total - 2) pages.push("dots");
  pages.push(total - 1);
  return pages;
}

export const HistoricalTable: React.FC<{ records: HistoryRecord[] }> = ({ records }) => {
  const table = useTable({
    features: HISTORY_FEATURES,
    data: records,
    columns: HISTORY_COLUMNS,
    initialState: {
      sorting: [{ id: "date", desc: true }],
      pagination: { pageIndex: 0, pageSize: 10 },
    },
    globalFilterFn: (row, _columnId, value) => {
      const q = String(value).toLowerCase();
      return (
        String(row.original.date).toLowerCase().includes(q) ||
        fmtDateLabel(String(row.original.date)).toLowerCase().includes(q)
      );
    },
  });

  const filteredCount = table.getFilteredRowModel().rows.length;
  const pageCount = Math.max(1, table.getPageCount());
  const pageIndex = Math.min(table.state.pagination?.pageIndex ?? 0, pageCount - 1);
  const pageSize = table.state.pagination?.pageSize ?? 10;
  const dateSearch = String(table.state.globalFilter ?? "");

  const startItem = filteredCount === 0 ? 0 : pageIndex * pageSize + 1;
  const endItem = Math.min(filteredCount, (pageIndex + 1) * pageSize);

  const pageNumbers = useMemo(
    () => buildPageNumbers(pageIndex, pageCount),
    [pageIndex, pageCount],
  );

  return (
    <section className="panel ss-table-card" aria-labelledby="history-table-heading">
      <div className="ss-table-header">
        <div className="ss-table-title">
          <CalendarDays size={16} className="ss-table-icon" aria-hidden="true" />
          <h3 id="history-table-heading">Historical Data</h3>
        </div>

        <label className="ss-table-search">
          <Search size={14} aria-hidden="true" />
          <span className="sr-only">Cari tanggal</span>
          <input
            type="search"
            placeholder="Cari tanggal (mis. 2026-12)..."
            value={dateSearch}
            onChange={(event) => table.setGlobalFilter(event.target.value)}
            aria-label="Cari baris berdasarkan tanggal"
          />
        </label>
      </div>

      {records.length === 0 ? (
        <div className="empty-state history-empty-state">
          <strong>Tidak ada data pada rentang ini</strong>
          <span>Ubah ticker, periode, atau interval untuk mencoba query lain.</span>
        </div>
      ) : filteredCount === 0 ? (
        <div className="empty-state history-empty-state">
          <strong>Tanggal tidak ditemukan</strong>
          <span>Hapus kata kunci pencarian untuk menampilkan semua data.</span>
        </div>
      ) : (
        <div className="table-scroll ss-table-scroll">
          <table className="data-table ss-history-table">
            <caption className="sr-only">Tabel data OHLCV historis saham</caption>
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const canSort = header.column.getCanSort();
                    const sortDirection = header.column.getIsSorted();
                    const isNumeric = header.id !== "date";
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        className={isNumeric ? "num" : undefined}
                        aria-sort={
                          sortDirection === "asc"
                            ? "ascending"
                            : sortDirection === "desc"
                              ? "descending"
                              : "none"
                        }
                      >
                        {canSort ? (
                          <button
                            type="button"
                            className={`history-sort-btn ${isNumeric ? "is-right" : ""}`}
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {table.FlexRender({ header })}
                            <span className="history-sort-arrow" aria-hidden="true">
                              {sortDirection === "asc" ? "↑" : sortDirection === "desc" ? "↓" : "↕"}
                            </span>
                          </button>
                        ) : (
                          table.FlexRender({ header })
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id}>
                  {row.getAllCells().map((cell) => (
                    <td key={cell.id} className={cell.column.id !== "date" ? "num" : undefined}>
                      {table.FlexRender({ cell })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="ss-table-footer">
        <span className="ss-table-summary">
          Menampilkan <strong>{fmtIdr(startItem)}–{fmtIdr(endItem)}</strong> dari{" "}
          <strong>{fmtIdr(filteredCount)}</strong> data
        </span>

        <div className="ss-pagination" aria-label="Navigasi halaman tabel">
          <button
            type="button"
            className="ss-page-btn"
            aria-label="Halaman sebelumnya"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>

          {pageNumbers.map((entry, idx) =>
            entry === "dots" ? (
              <span key={`dots-${idx}`} className="ss-page-dots" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                className={`ss-page-btn ${pageIndex === entry ? "is-active" : ""}`}
                aria-current={pageIndex === entry ? "page" : undefined}
                onClick={() => table.setPageIndex(entry)}
              >
                {entry + 1}
              </button>
            ),
          )}

          <button
            type="button"
            className="ss-page-btn"
            aria-label="Halaman berikutnya"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>

        <select
          className="ss-pagesize-select"
          value={pageSize}
          onChange={(event) => table.setPageSize(Number(event.target.value))}
          aria-label="Jumlah baris per halaman"
        >
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {size} / halaman
            </option>
          ))}
        </select>
      </div>
    </section>
  );
};
