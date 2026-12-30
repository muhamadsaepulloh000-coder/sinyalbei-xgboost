import React from "react";

type ColumnAlign = "left" | "right" | "center";

export interface ColumnDef<T> {
  key: string;
  label: string;
  align?: ColumnAlign;
  width?: string;
  render?: (value: any, row: T) => React.ReactNode;
  sortable?: boolean;
  sortKey?: string;
}

interface TableProps<T> {
  columns: ColumnDef<T>[];
  data: T[];
  onRowClick?: (row: T) => void;
  rowKey?: keyof T;
  className?: string;
  emptyMessage?: string;
}

function defaultRender(value: unknown): React.ReactNode {
  if (value === null || value === undefined) return "-";
  return String(value);
}

export const Table: React.FC<TableProps<any>> = ({
  columns,
  data,
  onRowClick,
  rowKey,
  className,
  emptyMessage = "Tidak ada data tersedia.",
}) => {
  if (data.length === 0) {
    return (
      <div className="empty-state">
        <p>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="table-scroll">
      <table className={`data-table ${className ?? ""}`}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                style={col.width ? { width: col.width } : undefined}
                className={
                  col.align === "right" ? "num" : col.align === "center" ? "text-center" : "text-left"
                }
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, idx) => {
            const rowClasses = [onRowClick ? "clickable" : ""].filter(Boolean).join(" ");
            return (
              <tr
                key={rowKey ? String(row[rowKey]) : idx}
                className={rowClasses}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((col) => {
                  const renderFn = col.render ?? defaultRender;
                  const cellValue = renderFn(row[col.key], row);
                  return (
                    <td
                      key={col.key}
                      className={
                        col.align === "right" ? "num" : col.align === "center" ? "text-center" : "text-left"
                      }
                    >
                      {cellValue}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
