import { describe, test, expect } from 'bun:test';
import { exitCodeFor, exitCodeForStatus, EXIT, ApiError, UsageError, TimeoutError, CliError } from '../src/errors.js';
import { runCli } from './helpers/cli.js';
import { mockFetch } from './helpers/mock-fetch.js';

describe('exitCodeForStatus (ApiError.status → code)', () => {
  const cases: [number, number][] = [
    [200, EXIT.ERROR], // not an error status; default bucket
    [400, EXIT.VALIDATION],
    [401, EXIT.AUTH],
    [403, EXIT.AUTH],
    [404, EXIT.NOTFOUND],
    [409, EXIT.CONFLICT],
    [422, EXIT.VALIDATION],
    [429, EXIT.RATELIMIT],
    [500, EXIT.ERROR],
  ];
  for (const [status, code] of cases) {
    test(`${status} → ${code}`, () => {
      expect(exitCodeForStatus(status)).toBe(code);
    });
  }
});

describe('exitCodeFor (thrown values)', () => {
  test('UsageError → 2', () => expect(exitCodeFor(new UsageError('x'))).toBe(EXIT.USAGE));
  test('TimeoutError → 124', () => expect(exitCodeFor(new TimeoutError('x'))).toBe(EXIT.TIMEOUT));
  test('CliError carries its own code', () =>
    expect(exitCodeFor(new CliError('x', EXIT.NOTFOUND))).toBe(EXIT.NOTFOUND));
  test('ApiError 409 → 5', () => expect(exitCodeFor(new ApiError(409, 'x'))).toBe(EXIT.CONFLICT));
  test('unknown → 1', () => expect(exitCodeFor(new Error('x'))).toBe(EXIT.ERROR));
});

describe('end-to-end exit codes via the router', () => {
  async function whoamiWithStatus(status: number, body: unknown) {
    const m = mockFetch([{ method: 'GET', match: '/me', respond: { status, json: body } }]);
    return runCli(['whoami'], { fetch: m.fetch, env: { COMMISSIONSIGHT_TOKEN: 't' } });
  }
  test('401 → exit 3', async () => {
    const r = await whoamiWithStatus(401, { title: 'unauthorized' });
    expect(r.code).toBe(EXIT.AUTH);
  });
  test('404 → exit 4', async () => {
    const r = await whoamiWithStatus(404, { title: 'not found' });
    expect(r.code).toBe(EXIT.NOTFOUND);
  });
  test('409 period_exists → exit 5 with --replace hint', async () => {
    const r = await whoamiWithStatus(409, { code: 'period_exists', title: 'exists' });
    expect(r.code).toBe(EXIT.CONFLICT);
    expect(r.stderr).toContain('--replace');
  });
  test('422 → exit 6', async () => {
    const r = await whoamiWithStatus(422, { title: 'unprocessable' });
    expect(r.code).toBe(EXIT.VALIDATION);
  });
  test('429 → exit 7', async () => {
    const r = await whoamiWithStatus(429, { title: 'slow down' });
    expect(r.code).toBe(EXIT.RATELIMIT);
  });
});
