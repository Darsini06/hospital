import React, { useEffect, useState } from "react";

export interface ColumnDef<T> {
  header: string;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyText?: string;
  search?: string;
  searchPlaceholder?: string;
  onSearchChange?: (val: string) => void;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  page?: number;
  totalPages?: number;
  total?: number;
  onPageChange?: (page: number) => void;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  emptyText = "No matching records found.",
  search,
  searchPlaceholder = "Search...",
  onSearchChange,
  filters,
  actions,
  page,
  totalPages,
  total,
  onPageChange
}: DataTableProps<T>) {
  const [localSearch, setLocalSearch] = useState(search ?? "");

  useEffect(() => {
    setLocalSearch(search ?? "");
  }, [search]);

  useEffect(() => {
    if (!onSearchChange || localSearch === (search ?? "")) return;
    const timer = setTimeout(() => {
      onSearchChange(localSearch);
    }, 300);
    return () => clearTimeout(timer);
  }, [localSearch, search, onSearchChange]);

  return (
    <div className="card">
      {(onSearchChange || filters || actions) && (
        <div className="table-toolbar">
          <div className="toolbar-filters">
            {onSearchChange && (
              <input
                type="search"
                value={localSearch}
                placeholder={searchPlaceholder}
                onChange={(e) => setLocalSearch(e.target.value)}
              />
            )}
            {filters}
          </div>
          {actions && <div className="action-group">{actions}</div>}
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((c, idx) => (
                <th key={idx}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={columns.length} style={{ textAlign: "center", color: "var(--muted)", padding: 24 }}>
                  Loading...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} style={{ textAlign: "center", color: "var(--muted)", padding: 24 }}>
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((col, idx) => (
                    <td key={idx}>{col.render(row)}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {page !== undefined && totalPages !== undefined && onPageChange && (
        <div className="pagination">
          <span>
            Showing page {page} of {totalPages} ({total ?? rows.length} total)
          </span>
          <div className="action-group">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              Prev
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
