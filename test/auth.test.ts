import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir, platform } from 'node:os';
import { join } from 'node:path';
import { runCli } from './helpers/cli.js';
import { mockFetch } from './helpers/mock-fetch.js';
import { EXIT } from '../src/errors.js';

const ME = { accountId: 'acct_1', name: 'Acme Insurance', status: 'active' };

let dir: string;
let configPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cs-cli-'));
  configPath = join(dir, 'config.json');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function meFetch() {
  return mockFetch([{ method: 'GET', match: '/me', respond: { json: ME } }]);
}

function writeConfig(token?: string) {
  writeFileSync(
    configPath,
    JSON.stringify({
      version: 1,
      current: 'default',
      contexts: { default: { baseUrl: 'https://api.example.com/v1', ...(token ? { token } : {}) } },
    }),
  );
}

describe('token precedence (flag > file > env > config)', () => {
  test('--token flag wins over env and config', async () => {
    writeConfig('CFGTOK');
    const m = meFetch();
    const r = await runCli(['whoami', '--token', 'FLAGTOK'], {
      fetch: m.fetch,
      env: { COMMISSIONSIGHT_TOKEN: 'ENVTOK' },
      configPath,
    });
    expect(r.code).toBe(EXIT.OK);
    expect(m.last()?.headers['authorization']).toBe('Bearer FLAGTOK');
  });

  test('--token-file wins over env and config', async () => {
    writeConfig('CFGTOK');
    const tokFile = join(dir, 'tok');
    writeFileSync(tokFile, 'FILETOK\n');
    const m = meFetch();
    await runCli(['whoami', '--token-file', tokFile], {
      fetch: m.fetch,
      env: { COMMISSIONSIGHT_TOKEN: 'ENVTOK' },
      configPath,
    });
    expect(m.last()?.headers['authorization']).toBe('Bearer FILETOK');
  });

  test('env wins over config', async () => {
    writeConfig('CFGTOK');
    const m = meFetch();
    await runCli(['whoami'], { fetch: m.fetch, env: { COMMISSIONSIGHT_TOKEN: 'ENVTOK' }, configPath });
    expect(m.last()?.headers['authorization']).toBe('Bearer ENVTOK');
  });

  test('config token used as last resort', async () => {
    writeConfig('CFGTOK');
    const m = meFetch();
    await runCli(['whoami'], { fetch: m.fetch, env: {}, configPath });
    expect(m.last()?.headers['authorization']).toBe('Bearer CFGTOK');
  });
});

describe('auth login', () => {
  test('stores token in config (0600 on POSIX), sets current, verifies via me()', async () => {
    const m = meFetch();
    const r = await runCli(['auth', 'login', '--token', 'NEWTOK'], { fetch: m.fetch, configPath });
    expect(r.code).toBe(EXIT.OK);
    // me() was called to verify.
    expect(m.calls.some((c) => c.path.endsWith('/me'))).toBe(true);
    // Token persisted.
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.current).toBe('default');
    expect(cfg.contexts.default.token).toBe('NEWTOK');
    if (platform() !== 'win32') {
      expect(statSync(configPath).mode & 0o777).toBe(0o600);
    }
  });

  test('login with --json emits only the envelope with masked token', async () => {
    const m = meFetch();
    const r = await runCli(['auth', 'login', '--token', 'SECRET1234', '--json'], {
      fetch: m.fetch,
      configPath,
    });
    const env = r.json() as { ok: boolean; data: { token: string; accountId: string } };
    expect(env.ok).toBe(true);
    expect(env.data.token).toBe('…1234');
    expect(env.data.accountId).toBe('acct_1');
    // The raw token must never appear on stdout.
    expect(r.stdout).not.toContain('SECRET1234');
  });

  test('missing token is a usage error (exit 2)', async () => {
    const m = meFetch();
    const r = await runCli(['auth', 'login'], { fetch: m.fetch, configPath });
    expect(r.code).toBe(EXIT.USAGE);
  });
});

describe('auth status', () => {
  test('calls me() and reports masked token + account', async () => {
    writeConfig('STATUSTOKEN');
    const m = meFetch();
    const r = await runCli(['auth', 'status', '--json'], { fetch: m.fetch, configPath });
    const env = r.json() as { ok: boolean; data: { token: string; accountId: string; context: string } };
    expect(env.ok).toBe(true);
    expect(env.data.accountId).toBe('acct_1');
    expect(env.data.token).toBe('…OKEN');
    expect(env.data.context).toBe('default');
  });

  test('unauthenticated maps to exit 3', async () => {
    const m = mockFetch([
      { method: 'GET', match: '/me', respond: { status: 401, json: { title: 'unauthorized' } } },
    ]);
    const r = await runCli(['auth', 'status'], { fetch: m.fetch, configPath });
    expect(r.code).toBe(EXIT.AUTH);
  });
});

describe('auth logout', () => {
  test('clears the token but keeps the context', async () => {
    writeConfig('BYE');
    const r = await runCli(['auth', 'logout'], { configPath });
    expect(r.code).toBe(EXIT.OK);
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.contexts.default).toBeDefined();
    expect(cfg.contexts.default.token).toBeUndefined();
  });

  test('--all wipes every token', async () => {
    writeFileSync(
      configPath,
      JSON.stringify({
        version: 1,
        current: 'a',
        contexts: {
          a: { baseUrl: 'u', token: 'T1' },
          b: { baseUrl: 'u', token: 'T2' },
        },
      }),
    );
    await runCli(['auth', 'logout', '--all'], { configPath });
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.contexts.a.token).toBeUndefined();
    expect(cfg.contexts.b.token).toBeUndefined();
  });
});

describe('context commands', () => {
  test('add, use, list, remove', async () => {
    writeConfig('DEF');
    await runCli(['context', 'add', 'staging', '--base-url', 'https://staging.example.com/v1'], {
      configPath,
    });
    let cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.contexts.staging.baseUrl).toBe('https://staging.example.com/v1');

    await runCli(['context', 'use', 'staging'], { configPath });
    cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.current).toBe('staging');

    const list = await runCli(['context', 'list', '--json'], { configPath });
    const env = list.json() as { data: { name: string; current: boolean }[] };
    expect(env.data.find((c) => c.name === 'staging')?.current).toBe(true);

    await runCli(['context', 'remove', 'staging'], { configPath });
    cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(cfg.contexts.staging).toBeUndefined();
    expect(existsSync(configPath)).toBe(true);
  });

  test('use unknown context is a usage error', async () => {
    writeConfig();
    const r = await runCli(['context', 'use', 'nope'], { configPath });
    expect(r.code).toBe(EXIT.USAGE);
  });
});

describe('health (no auth)', () => {
  test('works without a token', async () => {
    const m = mockFetch([
      { method: 'GET', match: '/health', respond: { json: { status: 'ok', service: 'api', environment: 'prod' } } },
    ]);
    const r = await runCli(['health', '--json'], { fetch: m.fetch, configPath });
    const env = r.json() as { ok: boolean; data: { status: string } };
    expect(env.ok).toBe(true);
    expect(env.data.status).toBe('ok');
    // No Authorization header required.
    expect(m.last()?.headers['authorization']).toBeUndefined();
  });
});
