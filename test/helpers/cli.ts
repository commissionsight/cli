/**
 * Test harness: run the CLI router with captured stdout/stderr, an injected
 * mock fetch, and a sandboxed env/config path. Returns the exit code + output.
 */
import { run } from '../../src/router.js';
import { captureIO, type CaptureIO } from '../../src/io.js';

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  /** Parse stdout as the JSON envelope (throws if not JSON). */
  json(): unknown;
}

export interface RunInput {
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  configPath?: string;
  isTTY?: boolean;
  cwd?: string;
}

export async function runCli(argv: string[], input: RunInput = {}): Promise<RunResult> {
  const io: CaptureIO = captureIO({
    env: input.env ?? {},
    ...(input.fetch ? { fetch: input.fetch } : {}),
    ...(input.configPath ? { configPath: input.configPath } : {}),
    isTTY: input.isTTY ?? false,
    cwd: input.cwd ?? process.cwd(),
  });
  const code = await run(argv, { io });
  return {
    code,
    stdout: io.out.value,
    stderr: io.err.value,
    json() {
      return JSON.parse(io.out.value.trim());
    },
  };
}
