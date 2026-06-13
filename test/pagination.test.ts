import { describe, test, expect } from 'bun:test';
import { collectOffset, collectCursor, type PageLike } from '../src/lib/paginate.js';

describe('collectOffset', () => {
  test('follows hasMore and accumulates, stops when exhausted', async () => {
    const pages: PageLike<number>[] = [
      { data: [1, 2], pagination: { hasMore: true } },
      { data: [3, 4], pagination: { hasMore: true } },
      { data: [5], pagination: { hasMore: false } },
    ];
    const seen: number[] = [];
    const res = await collectOffset(
      async ({ limit, offset }) => {
        seen.push(offset);
        void limit;
        return pages[offset / 2]!;
      },
      { limit: 2 },
    );
    expect(res.items).toEqual([1, 2, 3, 4, 5]);
    expect(seen).toEqual([0, 2, 4]);
    expect(res.truncated).toBe(false);
  });

  test('caps at maxPages and reports truncation', async () => {
    const res = await collectOffset(
      async () => ({ data: [1], pagination: { hasMore: true } }),
      { limit: 1, maxPages: 3 },
    );
    expect(res.truncated).toBe(true);
    expect(res.pages).toBe(3);
  });
});

describe('collectCursor', () => {
  test('follows nextCursor and stops at null', async () => {
    const byCursor: Record<string, PageLike<string>> = {
      start: { data: ['a', 'b'], pagination: { nextCursor: 10, hasMore: true } },
      '10': { data: ['c'], pagination: { nextCursor: null, hasMore: false } },
    };
    const res = await collectCursor(async ({ cursor }) => byCursor[cursor === undefined ? 'start' : String(cursor)]!, {
      limit: 2,
    });
    expect(res.items).toEqual(['a', 'b', 'c']);
  });
});
