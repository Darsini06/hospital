export interface PaginationQuery {
  page: number;
  pageSize: number;
  skip: number;
  search: string;
}

export function parsePagination(query: Record<string, unknown>, defaultSize = 10): PaginationQuery {
  const rawPage = Number(query.page);
  const rawSize = Number(query.pageSize);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawSize) && rawSize >= 1 && rawSize <= 100 ? Math.floor(rawSize) : defaultSize;
  const search = typeof query.search === "string" ? query.search.trim() : "";

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    search
  };
}

export async function resolveTotalCount(
  pg: PaginationQuery,
  itemsLength: number,
  countFn: () => Promise<number>
): Promise<number> {
  if (pg.page === 1 && itemsLength < pg.pageSize) {
    return itemsLength;
  }
  return countFn();
}

export function buildPaginatedResponse<T>(items: T[], total: number, pg: PaginationQuery) {
  return {
    items,
    total,
    page: pg.page,
    pageSize: pg.pageSize,
    totalPages: Math.max(1, Math.ceil(total / pg.pageSize))
  };
}
