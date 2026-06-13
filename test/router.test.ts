import { describe, test, expect } from 'bun:test';
import { runCli } from './helpers/cli.js';
import { EXIT } from '../src/errors.js';

describe('router', () => {
  test('cs version prints CLI + SDK version', async () => {
    const r = await runCli(['version']);
    expect(r.code).toBe(EXIT.OK);
    expect(r.stdout).toContain('cs 0.1.0');
    expect(r.stdout).toContain('@commissionsight/sdk');
  });

  test('top-level --version works before any command', async () => {
    const r = await runCli(['--version']);
    expect(r.code).toBe(EXIT.OK);
    expect(r.stdout).toContain('cs 0.1.0');
  });

  test('no args prints help, exit 0', async () => {
    const r = await runCli([]);
    expect(r.code).toBe(EXIT.OK);
    expect(r.stdout).toContain('Usage: cs');
    expect(r.stdout).toContain('Commands:');
  });

  test('unknown command exits 2', async () => {
    const r = await runCli(['frobnicate']);
    expect(r.code).toBe(EXIT.USAGE);
    expect(r.stderr).toContain('unknown command');
  });

  test('--json emits only the envelope on stdout', async () => {
    const r = await runCli(['schema', '--json']);
    expect(r.code).toBe(EXIT.OK);
    const env = r.json() as { ok: boolean; data: { commands: unknown[] } };
    expect(env.ok).toBe(true);
    expect(Array.isArray(env.data.commands)).toBe(true);
  });

  test('global flag parses before the subcommand (--json version)', async () => {
    const r = await runCli(['--json', 'version']);
    expect(r.code).toBe(EXIT.OK);
    const env = r.json() as { ok: boolean; data: { cli: string } };
    expect(env.ok).toBe(true);
    expect(env.data.cli).toBe('0.1.0');
  });

  test('unknown flag on a known command exits 2', async () => {
    const r = await runCli(['version', '--bogus']);
    expect(r.code).toBe(EXIT.USAGE);
  });

  test('command --help renders command help, exit 0', async () => {
    const r = await runCli(['schema', '--help']);
    expect(r.code).toBe(EXIT.OK);
    expect(r.stdout).toContain('cs schema');
  });
});
