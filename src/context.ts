/**
 * SDK client factory (plan §8). Resolves base URL + token by precedence and
 * constructs the SDK client with an injectable fetch (mock in tests).
 *
 * Token precedence (highest first, plan §4.1):
 *   1. --token            2. --token-file / --token-stdin
 *   3. COMMISSIONSIGHT_TOKEN env   4. active context token (config file)
 *
 * The config-file layer is wired in Phase 2 via `resolveFromConfig`; until then
 * it returns undefined and resolution falls through to env/flags.
 */
import { readFileSync } from 'node:fs';
import { CommissionSightClient } from '@commissionsight/sdk';
import type { Globals, RunCtx } from './types.js';
import type { IO } from './io.js';
import { UsageError } from './errors.js';
import { activeContext } from './config/store.js';

export const DEFAULT_BASE_URL = 'https://api.commissionsight.com/v1';

/** Resolved configuration slice the client factory needs from the config file. */
export interface ConfigResolution {
  baseUrl?: string;
  token?: string;
}

/** Read base URL + token from the active config context. */
function configResolver(globals: Globals, io: IO): ConfigResolution {
  const { context } = activeContext(io, globals.context);
  if (!context) return {};
  return {
    ...(context.baseUrl ? { baseUrl: context.baseUrl } : {}),
    ...(context.token ? { token: context.token } : {}),
  };
}

export function resolveToken(globals: Globals, io: IO): string | undefined {
  // Explicit sources (flag > file > stdin > env) win; else the config context.
  return resolveExplicitToken(globals, io) ?? configResolver(globals, io).token;
}

/**
 * Resolve a token from explicit sources only (flag > file > stdin > env),
 * ignoring the config file. Used by `auth login` to capture the token being
 * stored without re-reading stdin via the general resolver.
 */
export function resolveExplicitToken(globals: Globals, io: IO): string | undefined {
  if (globals.token) return globals.token;
  if (globals.tokenFile) {
    try {
      return readFileSync(globals.tokenFile, 'utf8').trim();
    } catch {
      throw new UsageError(`could not read token file: ${globals.tokenFile}`);
    }
  }
  if (globals.tokenStdin) {
    try {
      return readFileSync(0, 'utf8').trim();
    } catch {
      throw new UsageError('could not read token from stdin');
    }
  }
  const envTok = io.env['COMMISSIONSIGHT_TOKEN'];
  return envTok ? envTok.trim() : undefined;
}

/** Build a client for an explicit base URL + token (verification flows). */
export function clientFor(baseUrl: string, token: string | undefined, io: IO): CommissionSightClient {
  return new CommissionSightClient({
    baseUrl,
    ...(token ? { token } : {}),
    ...(io.fetch ? { fetch: io.fetch } : {}),
  });
}

export function resolveBaseUrl(globals: Globals, io: IO): string {
  return (
    globals.baseUrl ??
    io.env['COMMISSIONSIGHT_BASE_URL'] ??
    configResolver(globals, io).baseUrl ??
    DEFAULT_BASE_URL
  );
}

export function makeClient(globals: Globals, io: IO): CommissionSightClient {
  const baseUrl = resolveBaseUrl(globals, io);
  const token = resolveToken(globals, io);
  return new CommissionSightClient({
    baseUrl,
    ...(token ? { token } : {}),
    ...(io.fetch ? { fetch: io.fetch } : {}),
  });
}

/** Build a RunCtx with a lazily-constructed, memoized client. */
export function makeRunCtx(globals: Globals, io: IO): RunCtx {
  let client: CommissionSightClient | null = null;
  return {
    globals,
    io,
    cache: new Map(),
    client() {
      if (!client) client = makeClient(globals, io);
      return client;
    },
    log(msg: string) {
      // Logs go to stderr, suppressed by --quiet and by --json (chrome-free).
      if (globals.quiet || globals.json) return;
      io.stderr(msg + '\n');
    },
  };
}
