import { describe, test, expect } from 'bun:test';
import { runCli } from './helpers/cli.js';
import { mockFetch } from './helpers/mock-fetch.js';
import { EXIT } from '../src/errors.js';

const env = { COMMISSIONSIGHT_TOKEN: 't' };

describe('admin gating', () => {
  test('403 on an admin call → exit 3 with "admin token required"', async () => {
    const m = mockFetch([{ method: 'GET', match: '/admin/metrics', respond: { status: 403, json: { title: 'forbidden' } } }]);
    const r = await runCli(['admin', 'metrics'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.AUTH);
    expect(r.stderr).toContain('admin token required');
  });

  test('admin metrics returns data when authorized', async () => {
    const m = mockFetch([{ method: 'GET', match: '/admin/metrics', respond: { json: { totalJobs: 5 } } }]);
    const r = await runCli(['admin', 'metrics', '--json'], { fetch: m.fetch, env });
    expect((r.json() as { data: { totalJobs: number } }).data.totalJobs).toBe(5);
  });
});

describe('admin account', () => {
  test('create posts {name}', async () => {
    const m = mockFetch([{ method: 'POST', match: '/admin/accounts', respond: { json: { id: 'acct_9', name: 'NewCo', slug: 'newco' } } }]);
    const r = await runCli(['admin', 'account', 'create', 'NewCo', '--json'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.OK);
    const body = JSON.parse(m.calls.find((c) => c.method === 'POST')!.bodyText!);
    expect(body.name).toBe('NewCo');
  });

  test('billing-rate --clear sends rateCents: null (PUT)', async () => {
    const m = mockFetch([{ method: 'PUT', match: '/billing-rate', respond: { json: { accountId: 'a1', customRateCents: null } } }]);
    const r = await runCli(['admin', 'account', 'billing-rate', 'a1', '--clear', '--json'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.OK);
    const body = JSON.parse(m.calls.find((c) => c.method === 'PUT')!.bodyText!);
    expect(body.rateCents).toBeNull();
  });

  test('billing-rate requires --cents or --clear', async () => {
    const m = mockFetch([{ method: 'PUT', match: '/billing-rate', respond: { json: {} } }]);
    const r = await runCli(['admin', 'account', 'billing-rate', 'a1'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
  });

  test('surcharge requires exactly one of --enabled/--disabled', async () => {
    const m = mockFetch([{ method: 'PUT', match: '/surcharge', respond: { json: {} } }]);
    const both = await runCli(['admin', 'account', 'surcharge', 'a1', '--enabled', '--disabled'], { fetch: m.fetch, env });
    expect(both.code).toBe(EXIT.USAGE);
    const m2 = mockFetch([{ method: 'PUT', match: '/surcharge', respond: { json: { accountId: 'a1', surchargeEnabled: true } } }]);
    const ok = await runCli(['admin', 'account', 'surcharge', 'a1', '--enabled', '--json'], { fetch: m2.fetch, env });
    expect(ok.code).toBe(EXIT.OK);
    const body = JSON.parse(m2.calls.find((c) => c.method === 'PUT')!.bodyText!);
    expect(body.enabled).toBe(true);
  });

  test('purge-files without --yes → exit 2 (destructive)', async () => {
    const m = mockFetch([{ method: 'POST', match: '/purge-files', respond: { json: {} } }]);
    const r = await runCli(['admin', 'account', 'purge-files', 'a1'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
    expect(m.calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

describe('admin user', () => {
  test('delete without --yes → exit 2', async () => {
    const m = mockFetch([{ method: 'DELETE', match: '/admin/users/', respond: { json: {} } }]);
    const r = await runCli(['admin', 'user', 'delete', 'u1'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
  });
  test('create requires --email', async () => {
    const m = mockFetch([{ method: 'POST', match: '/admin/users', respond: { json: {} } }]);
    const r = await runCli(['admin', 'user', 'create', '--role', 'member'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.USAGE);
  });
});
