import { describe, test, expect } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from './helpers/cli.js';
import { mockFetch } from './helpers/mock-fetch.js';
import { EXIT } from '../src/errors.js';

const env = { COMMISSIONSIGHT_TOKEN: 't' };

describe('workspace', () => {
  test('list reports enabled + workspaces', async () => {
    const m = mockFetch([
      {
        method: 'GET',
        match: '/workspaces',
        respond: { json: { enabled: true, workspaces: [{ id: 'ws_1', name: 'Main', isDefault: true }] } },
      },
    ]);
    const r = await runCli(['workspace', 'list', '--json'], { fetch: m.fetch, env });
    const data = (r.json() as { data: { enabled: boolean; workspaces: unknown[] } }).data;
    expect(data.enabled).toBe(true);
    expect(data.workspaces.length).toBe(1);
  });

  test('create is gated: SDK 2.2.0 has no createWorkspace → exit 1 with exact §0.1 message', async () => {
    const m = mockFetch([]);
    const r = await runCli(['workspace', 'create', 'Q3 Imports'], { fetch: m.fetch, env });
    expect(r.code).toBe(EXIT.ERROR);
    expect(r.stderr).toContain(
      'workspace create is unavailable: SDK method createWorkspace not found — upgrade @commissionsight/sdk or confirm POST /workspaces (see docs.commissionsight.com)',
    );
  });

  test('use stores the default workspace in the active context', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cs-wsuse-'));
    const configPath = join(dir, 'config.json');
    writeFileSync(
      configPath,
      JSON.stringify({ version: 1, current: 'default', contexts: { default: { baseUrl: 'https://api.example.com/v1', token: 't' } } }),
    );
    const m = mockFetch([
      {
        method: 'GET',
        match: '/workspaces',
        respond: {
          json: {
            enabled: true,
            workspaces: [
              { id: 'ws_main', name: 'Main Book', isDefault: true },
              { id: 'ws_q3', name: 'Q3 Imports', isDefault: false },
            ],
          },
        },
      },
    ]);
    const r = await runCli(['workspace', 'use', 'Q3 Imports'], { fetch: m.fetch, configPath });
    expect(r.code).toBe(EXIT.OK);
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.contexts.default.defaultWorkspaceId).toBe('ws_q3');
    expect(cfg.contexts.default.defaultWorkspaceName).toBe('Q3 Imports');
    rmSync(dir, { recursive: true, force: true });
  });
});
