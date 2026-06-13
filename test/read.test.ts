import { describe, test, expect } from 'bun:test';
import { runCli } from './helpers/cli.js';
import { mockFetch, type RouteSpec } from './helpers/mock-fetch.js';
import { EXIT } from '../src/errors.js';

const env = { COMMISSIONSIGHT_TOKEN: 't' };
const CARRIERS = { data: [{ id: 'car_aetna01', name: 'Aetna', slug: 'aetna' }] };

describe('file list --all (cursor pagination)', () => {
  test('follows nextCursor and aggregates', async () => {
    let call = 0;
    const routes: RouteSpec[] = [
      {
        method: 'GET',
        match: '/files',
        respond: () => {
          call++;
          return call === 1
            ? { json: { data: [{ id: 'f1' }, { id: 'f2' }], pagination: { limit: 2, nextCursor: 2, hasMore: true } } }
            : { json: { data: [{ id: 'f3' }], pagination: { limit: 2, nextCursor: null, hasMore: false } } };
        },
      },
    ];
    const r = await runCli(['file', 'list', '--all', '--json'], { fetch: mockFetch(routes).fetch, env });
    const data = (r.json() as { data: { id: string }[] }).data;
    expect(data.map((d) => d.id)).toEqual(['f1', 'f2', 'f3']);
  });
});

describe('destructive ops require --yes in non-interactive mode', () => {
  test('file retract without --yes → exit 2, no DELETE', async () => {
    const m = mockFetch([{ method: 'DELETE', match: '/files/', respond: { json: { ok: true } } }]);
    const r = await runCli(['file', 'retract', 'file_1'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
    expect(m.calls.some((c) => c.method === 'DELETE')).toBe(false);
  });
  test('file retract --yes → DELETE issued', async () => {
    const m = mockFetch([
      { method: 'DELETE', match: '/files/', respond: { json: { jobId: 'j', fileId: 'file_1', status: 'queued', mode: 'retract' } } },
    ]);
    const r = await runCli(['file', 'retract', 'file_1', '--yes', '--json'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.OK);
    expect(m.calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/files/file_1'))).toBe(true);
  });
});

describe('job results --csv', () => {
  test('emits CSV rows to stdout', async () => {
    const rows = [{ memberRefId: 'm1', policyRefId: 'p1', status: 'green', flags: ['NEW'], commissionAmount: 10, commissionOwed: 0 }];
    const m = mockFetch([
      { method: 'GET', match: '/results', respond: { json: { data: rows, pagination: { hasMore: false }, period: { year: 2026, month: 5 } } } },
    ]);
    const r = await runCli(['job', 'results', 'job_1', '--csv'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.OK);
    expect(r.stdout.startsWith('memberRefId,policyRefId,status,flags')).toBe(true);
    expect(r.stdout).toContain('m1,p1,green,NEW,10');
  });
});

describe('job exceptions', () => {
  test('404 → exit 4 with friendly message', async () => {
    const m = mockFetch([{ method: 'GET', match: '/exceptions', respond: { status: 404, json: { title: 'not found' } } }]);
    const r = await runCli(['job', 'exceptions', 'job_1'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.NOTFOUND);
    expect(r.stderr).toContain('purged or none');
  });
  test('writes CSV text to stdout', async () => {
    const m = mockFetch([{ method: 'GET', match: '/exceptions', respond: { text: 'row,error\n5,bad date\n' } }]);
    const r = await runCli(['job', 'exceptions', 'job_1'], { fetch: m.fetch, env });
    expect(r.stdout).toContain('row,error');
  });
});

describe('report rollup', () => {
  test('--json returns totals; --csv emits a totals row', async () => {
    const rollup = { period: '2026-05', totals: { memberCount: 10, green: 8, commissionOwed: 123 }, byCarrier: [] };
    const m = mockFetch([{ method: 'GET', match: '/reports/rollup', respond: { json: rollup } }]);
    const jr = await runCli(['report', 'rollup', '--period', '2026-05', '--json'], { fetch: m.fetch, env });
    expect((jr.json() as { data: { totals: { commissionOwed: number } } }).data.totals.commissionOwed).toBe(123);

    const cr = await runCli(['report', 'rollup', '--period', '2026-05', '--csv'], { fetch: m.fetch, env });
    expect(cr.stdout).toContain('memberCount');
    expect(cr.stdout).toContain('123');
  });

  test('compare requires --from and --to', async () => {
    const m = mockFetch([{ method: 'GET', match: '/comparisons', respond: { json: {} } }]);
    const r = await runCli(['report', 'compare', '--from', '2026-01'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
  });
});

describe('rate set validation', () => {
  test('percent value > 1 warns but still succeeds', async () => {
    const m = mockFetch([
      { method: 'GET', match: '/carriers', respond: { json: CARRIERS } },
      { method: 'POST', match: '/expected-rates', respond: { json: { id: 'r1', carrierId: 'car_aetna01', planCode: null, rateType: 'percent_of_premium', rateValue: 20, rescoredPeriods: 3 } } },
    ]);
    const r = await runCli(
      ['rate', 'set', '--carrier', 'aetna', '--type', 'percent_of_premium', '--value', '20'],
      { fetch: m.fetch, env },
    );
    expect(r.code).toBe(EXIT.OK);
    expect(r.stderr).toContain('fraction');
    const body = JSON.parse(m.calls.find((c) => c.path.endsWith('/expected-rates'))!.bodyText!);
    expect(body.rateValue).toBe(20);
  });
});

describe('webhook create', () => {
  test('rejects invalid events (exit 2)', async () => {
    const m = mockFetch([{ method: 'POST', match: '/webhooks', respond: { json: {} } }]);
    const r = await runCli(['webhook', 'create', '--url', 'https://h', '--events', 'job.bogus'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
  });
  test('valid events posts the right body and surfaces the secret', async () => {
    const m = mockFetch([
      { method: 'POST', match: '/webhooks', respond: { json: { id: 'wh_1', url: 'https://h', events: ['job.completed'], secret: 'whsec_abc' } } },
    ]);
    const r = await runCli(['webhook', 'create', '--url', 'https://h', '--events', 'job.completed,job.failed', '--json'], { fetch: m.fetch, env });
    const body = JSON.parse(m.calls.find((c) => c.path.endsWith('/webhooks'))!.bodyText!);
    expect(body.events).toEqual(['job.completed', 'job.failed']);
    expect((r.json() as { data: { secret: string } }).data.secret).toBe('whsec_abc');
  });
});

describe('billing preview renders USD', () => {
  test('cents become dollars in human output', async () => {
    const preview = { period: '2026-05', members: 100, pricePerMemberCents: 50, amountCents: 5000, method: 'card', feeCents: 150, totalCents: 5150, achSavingsCents: 0, dueDate: null, lastBilledPeriod: null };
    const m = mockFetch([{ method: 'GET', match: '/billing/preview', respond: { json: preview } }]);
    const r = await runCli(['billing', 'preview'], { fetch: m.fetch, env });
    expect(r.stdout).toContain('$51.50');
    expect(r.stdout).toContain('$0.50');
  });
});

describe('audit list --all (offset pagination)', () => {
  test('aggregates pages', async () => {
    let call = 0;
    const m = mockFetch([
      {
        method: 'GET',
        match: '/audit',
        respond: () => {
          call++;
          return call === 1
            ? { json: { data: [{ id: 'a1' }], pagination: { limit: 1, offset: 0, hasMore: true } } }
            : { json: { data: [{ id: 'a2' }], pagination: { limit: 1, offset: 1, hasMore: false } } };
        },
      },
    ]);
    const r = await runCli(['audit', 'list', '--all', '--json'], { fetch: m.fetch, env });
    const data = (r.json() as { data: { id: string }[] }).data;
    expect(data.map((d) => d.id)).toEqual(['a1', 'a2']);
  });
});
