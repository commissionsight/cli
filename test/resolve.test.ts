import { describe, test, expect } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockFetch } from './helpers/mock-fetch.js';
import { testCtx } from './helpers/ctx.js';
import { resolveCarrier, resolveWorkspace } from '../src/lib/resolve.js';
import { UsageError, CliError, EXIT } from '../src/errors.js';

const CARRIERS = {
  data: [
    { id: 'car_aetna01', name: 'Aetna', slug: 'aetna' },
    { id: 'car_uhc0001', name: 'UnitedHealthcare', slug: 'uhc' },
    { id: 'car_dup00001', name: 'Acme', slug: 'acme-a' },
    { id: 'car_dup00002', name: 'Acme', slug: 'acme-b' },
  ],
};

function carrierFetch() {
  return mockFetch([{ method: 'GET', match: '/carriers', respond: { json: CARRIERS } }]);
}

describe('resolveCarrier', () => {
  test('resolves by exact id', async () => {
    const { ctx } = testCtx(carrierFetch().fetch);
    expect(await resolveCarrier(ctx, 'car_aetna01')).toBe('car_aetna01');
  });
  test('resolves by slug (case-insensitive)', async () => {
    const { ctx } = testCtx(carrierFetch().fetch);
    expect(await resolveCarrier(ctx, 'AETNA')).toBe('car_aetna01');
  });
  test('resolves by name (case-insensitive)', async () => {
    const { ctx } = testCtx(carrierFetch().fetch);
    expect(await resolveCarrier(ctx, 'unitedhealthcare')).toBe('car_uhc0001');
  });
  test('ambiguous name → usage error (exit 2) with candidates', async () => {
    const { ctx } = testCtx(carrierFetch().fetch);
    try {
      await resolveCarrier(ctx, 'Acme');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(UsageError);
      expect((e as UsageError).exitCode).toBe(EXIT.USAGE);
      expect((e as UsageError).candidates?.length).toBe(2);
    }
  });
  test('not found → exit 4', async () => {
    const { ctx } = testCtx(carrierFetch().fetch);
    try {
      await resolveCarrier(ctx, 'cigna');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(CliError);
      expect((e as CliError).exitCode).toBe(EXIT.NOTFOUND);
    }
  });
  test('caches the carrier list (one fetch across calls)', async () => {
    const m = carrierFetch();
    const { ctx } = testCtx(m.fetch);
    await resolveCarrier(ctx, 'aetna');
    await resolveCarrier(ctx, 'uhc');
    expect(m.calls.filter((c) => c.path.endsWith('/carriers')).length).toBe(1);
  });
});

function wsFetch(enabled: boolean, workspaces: { id: string; name: string; isDefault: boolean }[]) {
  return mockFetch([
    { method: 'GET', match: '/workspaces', respond: { json: { enabled, workspaces } } },
  ]);
}

describe('resolveWorkspace', () => {
  test('single-workspace account returns undefined when no ref', async () => {
    const { ctx } = testCtx(wsFetch(false, [{ id: 'ws_1', name: 'Default', isDefault: true }]).fetch);
    expect(await resolveWorkspace(ctx)).toBeUndefined();
  });
  test('resolves by name when enabled', async () => {
    const { ctx } = testCtx(
      wsFetch(true, [
        { id: 'ws_main', name: 'Main Book', isDefault: true },
        { id: 'ws_q3', name: 'Q3 Imports', isDefault: false },
      ]).fetch,
    );
    expect(await resolveWorkspace(ctx, 'Q3 Imports')).toBe('ws_q3');
  });
  test('enabled + no ref + no default → exit 6', async () => {
    const { ctx } = testCtx(wsFetch(true, [{ id: 'ws_main', name: 'Main', isDefault: true }]).fetch);
    try {
      await resolveWorkspace(ctx);
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(CliError);
      expect((e as CliError).exitCode).toBe(EXIT.VALIDATION);
    }
  });
  test('enabled + no ref + config default → uses default', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cs-ws-'));
    const configPath = join(dir, 'config.json');
    writeFileSync(
      configPath,
      JSON.stringify({
        version: 1,
        current: 'default',
        contexts: { default: { baseUrl: 'https://api.example.com/v1', defaultWorkspaceId: 'ws_main' } },
      }),
    );
    const { ctx } = testCtx(
      wsFetch(true, [{ id: 'ws_main', name: 'Main', isDefault: true }]).fetch,
      { configPath },
    );
    expect(await resolveWorkspace(ctx)).toBe('ws_main');
    rmSync(dir, { recursive: true, force: true });
  });
  test('unknown workspace ref → exit 4', async () => {
    const { ctx } = testCtx(wsFetch(true, [{ id: 'ws_main', name: 'Main', isDefault: true }]).fetch);
    try {
      await resolveWorkspace(ctx, 'ghost');
      throw new Error('should have thrown');
    } catch (e) {
      expect((e as CliError).exitCode).toBe(EXIT.NOTFOUND);
    }
  });
});
