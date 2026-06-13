import { describe, test, expect } from 'bun:test';
import { toCSV, RESULT_ROW_COLUMNS, CHARGEBACK_COLUMNS } from '../src/output/csv.js';
import { ok, errEnvelope, deriveCode } from '../src/output/envelope.js';
import { ApiError, UsageError } from '../src/errors.js';
import { runCli } from './helpers/cli.js';
import { mockFetch } from './helpers/mock-fetch.js';

describe('CSV writer', () => {
  test('fixed ResultRow column order + header', () => {
    const csv = toCSV(
      [
        {
          memberRefId: 'm1',
          policyRefId: 'p1',
          status: 'green',
          flags: ['NEW', 'COMMISSION_CHANGED'],
          commissionAmount: 100,
          commissionOwed: 0,
          memberName: 'Jane Doe',
        },
      ],
      RESULT_ROW_COLUMNS,
    );
    const [header, row] = csv.trimEnd().split('\r\n');
    expect(header).toBe(RESULT_ROW_COLUMNS.join(','));
    // flags pipe-joined; missing fields empty.
    expect(row).toContain('NEW|COMMISSION_CHANGED');
    expect(row!.startsWith('m1,p1,green,NEW|COMMISSION_CHANGED,100,')).toBe(true);
  });

  test('RFC-4180 quoting of commas, quotes, newlines', () => {
    const csv = toCSV([{ a: 'x,y', b: 'he said "hi"', c: 'line1\nline2' }], ['a', 'b', 'c']);
    const row = csv.trimEnd().split('\r\n')[1];
    expect(row).toBe('"x,y","he said ""hi""","line1\nline2"');
  });

  test('flattens dotted nested columns (originalPayout)', () => {
    const csv = toCSV(
      [
        {
          memberRefId: 'm1',
          chargebackAmount: -50,
          originalPayout: { period: '2026-01', amount: 50, fileName: 'jan.csv' },
          fullyReversed: true,
        },
      ],
      CHARGEBACK_COLUMNS,
    );
    const row = csv.trimEnd().split('\r\n')[1]!;
    expect(row).toContain('2026-01');
    expect(row).toContain('jan.csv');
    expect(row.endsWith('true')).toBe(true);
  });
});

describe('JSON envelope', () => {
  test('ok envelope', () => {
    expect(ok({ a: 1 })).toEqual({ ok: true, data: { a: 1 } });
  });
  test('ApiError → error envelope with derived code', () => {
    const env = errEnvelope(new ApiError(409, 'period exists', { type: 'period_exists', title: 'X' }));
    expect(env.ok).toBe(false);
    if (!env.ok) {
      expect(env.error.status).toBe(409);
      expect(env.error.code).toBe('period_exists');
    }
  });
  test('UsageError → usage_error code', () => {
    const env = errEnvelope(new UsageError('bad flag'));
    if (!env.ok) expect(env.error.code).toBe('usage_error');
  });
  test('deriveCode prefers code, then type slug, then title', () => {
    expect(deriveCode({ code: 'Already-Retracted' })).toBe('already_retracted');
    expect(deriveCode({ type: 'https://x/errors/not_found' })).toBe('not_found');
    expect(deriveCode({ title: 'Period Exists' })).toBe('period_exists');
    expect(deriveCode({ type: 'about:blank' })).toBeNull();
    expect(deriveCode(null)).toBeNull();
  });
});

describe('--json keeps stdout envelope-only (logs to stderr)', () => {
  test('whoami --json: stdout is exactly one JSON line, chrome on stderr', async () => {
    const m = mockFetch([
      { method: 'GET', match: '/me', respond: { json: { accountId: 'a', name: 'n', status: 'active' } } },
    ]);
    const r = await runCli(['whoami', '--json'], { fetch: m.fetch, env: { COMMISSIONSIGHT_TOKEN: 't' } });
    const lines = r.stdout.trim().split('\n');
    expect(lines.length).toBe(1);
    const env = JSON.parse(lines[0]!);
    expect(env.ok).toBe(true);
    expect(env.data.accountId).toBe('a');
  });
});
