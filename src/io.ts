/**
 * IO abstraction so the whole CLI is testable without touching real stdout/
 * stderr/env/filesystem. Tests inject capturing writers and a mock fetch.
 */
export interface IO {
  stdout(s: string): void;
  stderr(s: string): void;
  env: Record<string, string | undefined>;
  cwd: string;
  /** Injectable fetch threaded into the SDK client (mock-fetch in tests). */
  fetch?: typeof fetch;
  /** Whether stdout is an interactive TTY (drives color + prompts). */
  isTTY: boolean;
  /** Override config file path (tests point this at a temp dir). */
  configPath?: string;
}

/** Build the default IO bound to the real process. */
export function defaultIO(): IO {
  return {
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    env: process.env,
    cwd: process.cwd(),
    isTTY: Boolean(process.stdout.isTTY),
  };
}

/** Build an IO that captures stdout/stderr into strings, for tests. */
export interface CaptureIO extends IO {
  out: { value: string };
  err: { value: string };
}

export function captureIO(overrides: Partial<IO> = {}): CaptureIO {
  const out = { value: '' };
  const err = { value: '' };
  return {
    stdout: (s) => {
      out.value += s;
    },
    stderr: (s) => {
      err.value += s;
    },
    env: {},
    cwd: process.cwd(),
    isTTY: false,
    out,
    err,
    ...overrides,
  };
}
