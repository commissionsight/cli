import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from './helpers/cli.js';
import { mockFetch, type RouteSpec } from './helpers/mock-fetch.js';
import { EXIT } from '../src/errors.js';

/**
 * The three headline flows from Appendix B, end-to-end against a mock server:
 *   1. login → workspace use → upload --wait --results
 *   2. batch ingest (idempotent, report)
 *   3. schema discovery
 */

let dir: string;
let configPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cs-flow-'));
  configPath = join(dir, 'config.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const CARRIERS = { data: [{ id: 'car_aetna01', name: 'Aetna', slug: 'aetna' }] };
const WS = { enabled: true, workspaces: [{ id: 'ws_main', name: 'Main Book', isDefault: true }] };

function serverRoutes(): RouteSpec[] {
  let jobPolls = 0;
  return [
    { method: 'GET', match: '/me', respond: { json: { accountId: 'acct_1', name: 'Acme', status: 'active' } } },
    { method: 'GET', match: '/carriers', respond: { json: CARRIERS } },
    { method: 'GET', match: '/workspaces', respond: { json: WS } },
    { method: 'POST', match: '/files', respond: { json: { jobId: 'job_1', fileId: 'file_1', status: 'queued', mode: 'created' } } },
    {
      method: 'GET',
      match: /\/jobs\/[^/?]+$/,
      respond: () => {
        jobPolls++;
        return { json: { id: 'job_1', carrierId: 'car_aetna01', periodYear: 2026, periodMonth: 5, fileId: 'file_1', status: jobPolls >= 2 ? 'completed' : 'processing' } };
      },
    },
    {
      method: 'GET',
      match: '/results',
      respond: {
        json: {
          data: [{ memberRefId: 'm1', policyRefId: 'p1', status: 'green', flags: [], commissionAmount: 100, commissionOwed: 0 }],
          pagination: { hasMore: false },
          period: { year: 2026, month: 5 },
        },
      },
    },
  ];
}

describe('Flow 1 — login → workspace use → upload --wait --results', () => {
  test('runs end to end and produces scored rows', async () => {
    const m = mockFetch(serverRoutes());

    const login = await runCli(['auth', 'login', '--token', 'TOK'], { fetch: m.fetch, configPath });
    expect(login.code).toBe(EXIT.OK);

    const status = await runCli(['auth', 'status', '--json'], { fetch: m.fetch, configPath });
    expect((status.json() as { data: { accountId: string } }).data.accountId).toBe('acct_1');

    const useWs = await runCli(['workspace', 'use', 'Main Book'], { fetch: m.fetch, configPath });
    expect(useWs.code).toBe(EXIT.OK);
    expect(JSON.parse(readFileSync(configPath, 'utf8')).contexts.default.defaultWorkspaceId).toBe('ws_main');

    const file = join(dir, 'aetna-2026-05.xlsx');
    writeFileSync(file, 'data');
    const up = await runCli(
      ['upload', file, '--carrier', 'aetna', '--period', '2026-05', '--wait', '--results', '--interval', '0', '--json'],
      { fetch: m.fetch, configPath },
    );
    expect(up.code).toBe(EXIT.OK);
    const data = (up.json() as { data: { results: unknown[]; upload: { jobId: string } } }).data;
    expect(data.upload.jobId).toBe('job_1');
    expect(data.results.length).toBe(1);

    // Workspace was resolved + passed on the upload.
    const post = m.calls.find((c) => c.method === 'POST' && c.path.endsWith('/files'))!;
    expect((post.body as FormData).get('workspaceId')).toBe('ws_main');
  });
});

describe('Flow 2 — batch ingest (idempotent + report)', () => {
  test('ingests a mixed directory and writes a report', async () => {
    writeFileSync(join(dir, 'aetna-2026-05.csv'), 'a\n');
    writeFileSync(join(dir, 'aetna-2026-06.csv'), 'a\n');
    const report = join(dir, 'ingest.json');
    const m = mockFetch(serverRoutes());
    const r = await runCli(
      ['upload', 'batch', dir, '--workspace', 'Main Book', '--report', report, '--json'],
      { fetch: m.fetch, env: { COMMISSIONSIGHT_TOKEN: 'TOK' } },
    );
    expect(r.code).toBe(EXIT.OK);
    const summary = (r.json() as { data: { uploaded: number; failed: number } }).data;
    expect(summary.uploaded).toBe(2);
    expect(summary.failed).toBe(0);
    expect(existsSync(report)).toBe(true);
  });
});

describe('Flow 3 — schema discovery', () => {
  test('emits a machine-readable command tree', async () => {
    const r = await runCli(['schema', '--json']);
    const doc = (r.json() as { data: { commands: { command: string }[] } }).data;
    const names = doc.commands.map((c) => c.command);
    expect(names).toContain('upload');
    expect(names).toContain('upload batch');
    expect(names).toContain('workspace create');
    expect(names).toContain('admin metrics');
  });

  test('schema embeds the full usage contract (one call onboards an agent)', async () => {
    const r = await runCli(['schema', '--json']);
    const doc = (r.json() as { data: { conventions: Record<string, unknown> } }).data;
    const c = doc.conventions as {
      envelope: { success: string; error: string; stdout: string };
      exitCodes: Record<string, string>;
      errorFields: string[];
      auth: string;
      idempotency: string;
    };
    expect(c.envelope.success).toContain('"ok":true');
    expect(c.envelope.error).toContain('retriable');
    expect(c.exitCodes['5']).toContain('--replace');
    expect(c.exitCodes['124']).toContain('timeout');
    expect(c.errorFields).toEqual(['status', 'code', 'message', 'hint', 'retriable', 'body']);
    expect(c.auth).toContain('COMMISSIONSIGHT_TOKEN');
    expect(c.idempotency).toContain('resumable');
  });
});
