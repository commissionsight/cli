/**
 * Auto-pagination helpers (plan §9.5) powering `--all`. Offset endpoints follow
 * `pagination.hasMore`; cursor endpoints (listFiles) follow `nextCursor`. Both
 * cap total pages to avoid runaway loops and report truncation to the caller.
 */
export interface PageLike<T> {
  data: T[];
  pagination?: {
    limit?: number;
    offset?: number;
    nextCursor?: number | null;
    hasMore?: boolean;
  };
}

export interface CollectResult<T> {
  items: T[];
  pages: number;
  truncated: boolean;
}

const DEFAULT_LIMIT = 100;
const DEFAULT_MAX_PAGES = 1000;

export async function collectOffset<T>(
  fn: (params: { limit: number; offset: number }) => Promise<PageLike<T>>,
  opts: { limit?: number; maxPages?: number } = {},
): Promise<CollectResult<T>> {
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const maxPages = opts.maxPages ?? DEFAULT_MAX_PAGES;
  const items: T[] = [];
  let offset = 0;
  let pages = 0;
  let truncated = false;
  for (;;) {
    const page = await fn({ limit, offset });
    items.push(...page.data);
    pages++;
    const hasMore = page.pagination?.hasMore ?? false;
    if (!hasMore || page.data.length === 0) break;
    if (pages >= maxPages) {
      truncated = true;
      break;
    }
    offset += limit;
  }
  return { items, pages, truncated };
}

export async function collectCursor<T>(
  fn: (params: { limit: number; cursor?: number }) => Promise<PageLike<T>>,
  opts: { limit?: number; maxPages?: number } = {},
): Promise<CollectResult<T>> {
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const maxPages = opts.maxPages ?? DEFAULT_MAX_PAGES;
  const items: T[] = [];
  let cursor: number | undefined;
  let pages = 0;
  let truncated = false;
  for (;;) {
    const page = await fn(cursor !== undefined ? { limit, cursor } : { limit });
    items.push(...page.data);
    pages++;
    const next = page.pagination?.nextCursor;
    const hasMore = page.pagination?.hasMore ?? next != null;
    if (!hasMore || next == null) break;
    if (pages >= maxPages) {
      truncated = true;
      break;
    }
    cursor = next;
  }
  return { items, pages, truncated };
}
