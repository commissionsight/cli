import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from './helpers/cli.js';
import { mockFetch, type RouteSpec } from './helpers/mock-fetch.js';
import { EXIT } from '../src/errors.js';

const CARRIERS = { data: [{ id: 'car_aetna01', name: 'Aetna', slug: 'aetna' }] };

let dir: string;
let filePath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cs-up-'));
  filePath = join(dir, 'aetna-2026-05.csv');
  writeFileSync(filePath, 'member,commission\nJane,100\n');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function baseRoutes(opts: { wsEnabled?: boolean; uploadStatus?: number; uploadBody?: unknown } = {}): RouteSpec[] {
  return [
    { method: 'GET', match: '/carriers', respond: { json: CARRIERS } },
    {
      method: 'GET',
      match: '/workspaces',
      respond: {
        json: {
          enabled: opts.wsEnabled ?? false,
          workspaces: [{ id: 'ws_main', name: 'Main', isDefault: true }],
        },
      },
    },
    {
      method: 'POST',
      match: '/files',
      respond: {
        status: opts.uploadStatus ?? 200,
        json: opts.uploadBody ?? { jobId: 'job_1', fileId: 'file_1', status: 'queued', mode: 'created' },
      },
    },
  ];
}

const env = { COMMISSIONSIGHT_TOKEN: 't' };

describe('cs upload (single)', () => {
  test('sends a multipart File with basename + carrierId + period + idempotency-key', async () => {
    const m = mockFetch(baseRoutes());
    const r = await runCli(['upload', filePath, '--carrier', 'aetna', '--period', '2026-05', '--json'], {
      fetch: m.fetch,
      env,
    });
    expect(r.code).toBe(EXIT.OK);
    const post = m.calls.find((c) => c.method === 'POST' && c.path.endsWith('/files'))!;
    expect(post).toBeDefined();
    const fd = post.body as FormData;
    expect((fd.get('file') as File).name).toBe('aetna-2026-05.csv');
    expect(fd.get('carrierId')).toBe('car_aetna01');
    expect(fd.get('periodYear')).toBe('2026');
    expect(fd.get('periodMonth')).toBe('5');
    expect(fd.get('workspaceId')).toBeNull(); // single-workspace account
    // Derived idempotency key: <ctx>-<slug>-<period>-<sha8>.
    const key = post.headers['idempotency-key']!;
    expect(key).toMatch(/^default-aetna-2026-05-[0-9a-f]{8}$/);
  });

  test('--replace, --webhook, --workspace set the right fields', async () => {
    const m = mockFetch(baseRoutes({ wsEnabled: true }));
    const r = await runCli(
      ['upload', filePath, '--carrier', 'aetna', '--period', '2026-05', '--replace', '--webhook', 'https://h.example/cb', '--workspace', 'Main', '--json'],
      { fetch: m.fetch, env },
    );
    expect(r.code).toBe(EXIT.OK);
    const fd = m.calls.find((c) => c.method === 'POST' && c.path.endsWith('/files'))!.body as FormData;
    expect(fd.get('replace')).toBe('true');
    expect(fd.get('webhookUrl')).toBe('https://h.example/cb');
    expect(fd.get('workspaceId')).toBe('ws_main');
  });

  test('--year/--month alternative to --period', async () => {
    const m = mockFetch(baseRoutes());
    await runCli(['upload', filePath, '--carrier', 'aetna', '--year', '2026', '--month', '5', '--json'], {
      fetch: m.fetch,
      env,
    });
    const fd = m.calls.find((c) => c.path.endsWith('/files'))!.body as FormData;
    expect(fd.get('periodYear')).toBe('2026');
    expect(fd.get('periodMonth')).toBe('5');
  });

  test('custom --idempotency-key overrides the derived one', async () => {
    const m = mockFetch(baseRoutes());
    await runCli(
      ['upload', filePath, '--carrier', 'aetna', '--period', '2026-05', '--idempotency-key', 'MYKEY', '--json'],
      { fetch: m.fetch, env },
    );
    const post = m.calls.find((c) => c.path.endsWith('/files'))!;
    expect(post.headers['idempotency-key']).toBe('MYKEY');
  });

  test('409 period_exists without --replace → exit 5 with --replace hint', async () => {
    const m = mockFetch(
      baseRoutes({ uploadStatus: 409, uploadBody: { code: 'period_exists', title: 'period exists' } }),
    );
    const r = await runCli(['upload', filePath, '--carrier', 'aetna', '--period', '2026-05'], {
      fetch: m.fetch,
      env,
    });
    expect(r.code).toBe(EXIT.CONFLICT);
    expect(r.stderr).toContain('--replace');
  });

  test('missing --carrier is a usage error (exit 2)', async () => {
    const m = mockFetch(baseRoutes());
    const r = await runCli(['upload', filePath, '--period', '2026-05'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
  });

  test('unsupported file extension → exit 2', async () => {
    const bad = join(dir, 'statement.pdf');
    writeFileSync(bad, 'x');
    const m = mockFetch(baseRoutes());
    const r = await runCli(['upload', bad, '--carrier', 'aetna', '--period', '2026-05'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
  });
});

describe('cs upload --wait / --results', () => {
  function withJob(jobStatuses: string[], results?: unknown): RouteSpec[] {
    let i = 0;
    return [
      ...baseRoutes(),
      {
        method: 'GET',
        match: /\/jobs\/[^/?]+$/,
        respond: () => {
          const status = jobStatuses[Math.min(i, jobStatuses.length - 1)]!;
          i++;
          return { json: { id: 'job_1', carrierId: 'car_aetna01', periodYear: 2026, periodMonth: 5, fileId: 'file_1', status } };
        },
      },
      {
        method: 'GET',
        match: '/results',
        respond: { json: { data: results ?? [], pagination: { limit: 100, hasMore: false }, period: { year: 2026, month: 5 } } },
      },
    ];
  }

  test('--wait polls to completion', async () => {
    const m = mockFetch(withJob(['processing', 'completed']));
    const r = await runCli(
      ['upload', filePath, '--carrier', 'aetna', '--period', '2026-05', '--wait', '--interval', '0', '--json'],
      { fetch: m.fetch, env },
    );
    expect(r.code).toBe(EXIT.OK);
    const jobCalls = m.calls.filter((c) => /\/jobs\/job_1$/.test(c.path));
    expect(jobCalls.length).toBeGreaterThanOrEqual(2);
    const data = (r.json() as { data: { job: { status: string } } }).data;
    expect(data.job.status).toBe('completed');
  });

  test('--wait on a failed job → exit 1', async () => {
    const m = mockFetch(withJob(['failed']));
    const r = await runCli(
      ['upload', filePath, '--carrier', 'aetna', '--period', '2026-05', '--wait', '--interval', '0'],
      { fetch: m.fetch, env },
    );
    expect(r.code).toBe(EXIT.ERROR);
    expect(r.stderr).toContain('job failed');
  });

  test('--results --csv writes scored rows to stdout (CSV only)', async () => {
    const rows = [
      { memberRefId: 'm1', policyRefId: 'p1', status: 'green', flags: ['NEW'], commissionAmount: 100, commissionOwed: 0, memberName: 'Jane' },
    ];
    const m = mockFetch(withJob(['completed'], rows));
    const r = await runCli(
      ['upload', filePath, '--carrier', 'aetna', '--period', '2026-05', '--results', '--csv', '--interval', '0'],
      { fetch: m.fetch, env },
    );
    expect(r.code).toBe(EXIT.OK);
    expect(r.stdout.split('\r\n')[0]).toBe(
      'memberRefId,policyRefId,status,flags,commissionAmount,prevCommissionAmount,commissionOwed,comparedAgainstPeriod,memberExternalId,memberName,email,planName,policyNumber,premiumAmount',
    );
    expect(r.stdout).toContain('m1,p1,green,NEW,100,');
  });
});
