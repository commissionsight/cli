/**
 * Build a RunCtx wired to a mock fetch + sandboxed IO for unit-testing the
 * cross-cutting libs (resolve, poll, paginate, batch) without the router.
 */
import { makeRunCtx } from '../../src/context.js';
import { captureIO, type CaptureIO } from '../../src/io.js';
import type { RunCtx, Globals } from '../../src/types.js';

export interface TestCtxOptions {
  baseUrl?: string;
  env?: Record<string, string | undefined>;
  configPath?: string;
  context?: string;
  json?: boolean;
}

export function testCtx(
  fetch: typeof fetch,
  opts: TestCtxOptions = {},
): { ctx: RunCtx; io: CaptureIO } {
  const io = captureIO({
    fetch,
    env: opts.env ?? {},
    ...(opts.configPath ? { configPath: opts.configPath } : {}),
  });
  const globals: Globals = {
    json: opts.json ?? false,
    quiet: true,
    color: false,
    yes: false,
    baseUrl: opts.baseUrl ?? 'https://api.example.com/v1',
    ...(opts.context ? { context: opts.context } : {}),
  };
  return { ctx: makeRunCtx(globals, io), io };
}
