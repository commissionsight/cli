import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockFetch, type RouteSpec } from './helpers/mock-fetch.js';
import { testCtx } from './helpers/ctx.js';
import { runBatch, runPool, parseCsv, buildTasks } from '../src/lib/batch.js';
import { UsageError } from '../src/errors.js';

const CARRIERS = {
  data: [
    { id: 'car_aetna01', name: 'Aetna', slug: 'aetna' },
    { id: 'car_uhc0001', name: 'UnitedHealthcare', slug: 'uhc' },
  ],
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cs-batch-'));
  writeFileSync(join(dir, 'aetna-2026-05.csv'), 'a,b\n1,2\n');
  writeFileSync(join(dir, 'uhc-2026-06.xlsx'), 'binary-ish');
  writeFileSync(join(dir, 'notes.csv'), 'no period here\n');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function routes(opts: { uploadStatus?: number; uploadBody?: unknown } = {}): RouteSpec[] {
  return [
    { method: 'GET', match: '/carriers', respond: { json: CARRIERS } },
    { method: 'GET', match: '/workspaces', respond: { json: { enabled: false, workspaces: [] } } },
    {
      method: 'POST',
      match: '/files',
      respond: {
        status: opts.uploadStatus ?? 200,
        json: opts.uploadBody ?? { jobId: 'job_x', fileId: 'file_x', status: 'queued', mode: 'created' },
      },
    },
  ];
}

describe('runPool', () => {
  test('respects the concurrency cap', async () => {
    let active = 0;
    let maxActive = 0;
    const worker = async (x: number) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return x * 2;
    };
    const out = await runPool([1, 2, 3, 4, 5, 6, 7, 8], 3, worker);
    expect(maxActive).toBeLessThanOrEqual(3);
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14, 16]); // order preserved
  });
});

describe('parseCsv', () => {
  test('parses headers + quoted fields', () => {
    const rows = parseCsv('file,carrier,period\n"a,b.csv",aetna,2026-05\n');
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatchObject({ file: 'a,b.csv', carrier: 'aetna', period: '2026-05' });
  });
});

describe('buildTasks discovery', () => {
  test('infers carrier + period, reports unmatched', () => {
    const { tasks, unmatched } = buildTasks({ target: dir });
    expect(tasks.map((t) => `${t.carrier} ${t.period}`).sort()).toEqual(['aetna 2026-05', 'uhc 2026-06']);
    expect(unmatched.length).toBe(1); // notes.csv
  });
  test('--strict fails on unmatched files', () => {
    expect(() => buildTasks({ target: dir, strict: true })).toThrow(UsageError);
  });
});

describe('buildTasks manifest', () => {
  test('JSON manifest', () => {
    const mf = join(dir, 'manifest.json');
    writeFileSync(
      mf,
      JSON.stringify([{ file: 'aetna-2026-05.csv', carrier: 'aetna', period: '2026-05', replace: true }]),
    );
    const { tasks } = buildTasks({ target: mf });
    expect(tasks.length).toBe(1);
    expect(tasks[0]!.replace).toBe(true);
    expect(tasks[0]!.file.endsWith('aetna-2026-05.csv')).toBe(true);
  });
  test('CSV manifest', () => {
    const mf = join(dir, 'manifest.csv');
    writeFileSync(mf, 'file,carrier,period\nuhc-2026-06.xlsx,uhc,2026-06\n');
    const { tasks } = buildTasks({ target: mf });
    expect(tasks.length).toBe(1);
    expect(tasks[0]!.carrier).toBe('uhc');
  });
});

describe('runBatch', () => {
  test('dry-run performs zero uploads', async () => {
    const m = mockFetch(routes());
    const { ctx } = testCtx(m.fetch);
    const summary = await runBatch(ctx, { target: dir, dryRun: true });
    expect(m.calls.some((c) => c.method === 'POST' && c.path.endsWith('/files'))).toBe(false);
    expect(summary.planned).toBe(2);
    expect(summary.unmatched).toBe(1);
  });

  test('uploads matched files and derives stable idempotency keys across re-runs', async () => {
    const m1 = mockFetch(routes());
    const { ctx: c1 } = testCtx(m1.fetch);
    const s1 = await runBatch(c1, { target: dir, concurrency: 2 });
    expect(s1.uploaded).toBe(2);
    const keys1 = m1.calls
      .filter((c) => c.path.endsWith('/files'))
      .map((c) => c.headers['idempotency-key'])
      .sort();

    const m2 = mockFetch(routes());
    const { ctx: c2 } = testCtx(m2.fetch);
    await runBatch(c2, { target: dir, concurrency: 2 });
    const keys2 = m2.calls
      .filter((c) => c.path.endsWith('/files'))
      .map((c) => c.headers['idempotency-key'])
      .sort();

    expect(keys1).toEqual(keys2);
    expect(keys1.every((k) => /^default-(aetna|uhc)-2026-0[56]-[0-9a-f]{8}$/.test(k!))).toBe(true);
  });

  test('409 period_exists is a safe skip (resumable)', async () => {
    const m = mockFetch(routes({ uploadStatus: 409, uploadBody: { code: 'period_exists', title: 'exists' } }));
    const { ctx } = testCtx(m.fetch);
    const summary = await runBatch(ctx, { target: dir, continueOnError: true });
    expect(summary.skipped).toBe(2);
    expect(summary.failed).toBe(0);
  });

  test('continue-on-error records validation failures but uploads valid rows', async () => {
    writeFileSync(join(dir, 'ghost-2026-07.csv'), 'x\n');
    const m = mockFetch(routes());
    const { ctx } = testCtx(m.fetch);
    const summary = await runBatch(ctx, { target: dir, continueOnError: true });
    expect(summary.uploaded).toBe(2); // aetna + uhc
    expect(summary.failed).toBeGreaterThanOrEqual(1); // ghost carrier unresolved
  });

  test('without continue-on-error, an invalid carrier aborts up front', async () => {
    writeFileSync(join(dir, 'ghost-2026-07.csv'), 'x\n');
    const m = mockFetch(routes());
    const { ctx } = testCtx(m.fetch);
    await expect(runBatch(ctx, { target: dir })).rejects.toThrow(UsageError);
  });

  test('writes a report file via the command path', async () => {
    const m = mockFetch(routes());
    const { runCli } = await import('./helpers/cli.js');
    const reportPath = join(dir, 'report.json');
    const r = await runCli(['upload', 'batch', dir, '--report', reportPath, '--json'], {
      fetch: m.fetch,
      env: { COMMISSIONSIGHT_TOKEN: 't' },
    });
    expect(r.code).toBe(0);
    expect(existsSync(reportPath)).toBe(true);
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    expect(report.uploaded).toBe(2);
    expect(Array.isArray(report.outcomes)).toBe(true);
  });
});
