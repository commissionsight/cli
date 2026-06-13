/**
 * Error types and the ApiError.status → exit-code mapping (plan §5.2).
 * Commands throw; the router maps to an exit code and the JSON envelope.
 */
import { ApiError } from '@commissionsight/sdk';

export const EXIT = {
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  AUTH: 3,
  NOTFOUND: 4,
  CONFLICT: 5,
  VALIDATION: 6,
  RATELIMIT: 7,
  TIMEOUT: 124,
} as const;

/** Bad flags/args/usage — exit 2. */
export class UsageError extends Error {
  readonly exitCode = EXIT.USAGE;
  /** Optional candidate list (e.g. ambiguous carrier names). */
  readonly candidates?: string[];
  constructor(message: string, candidates?: string[]) {
    super(message);
    this.name = 'UsageError';
    this.candidates = candidates;
  }
}

/** A poll/wait exceeded its timeout — exit 124. */
export class TimeoutError extends Error {
  readonly exitCode = EXIT.TIMEOUT;
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

/** Generic CLI error with an explicit exit code (e.g. capability gaps). */
export class CliError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode: number = EXIT.ERROR) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

/** Map any thrown value to a process exit code. */
export function exitCodeFor(err: unknown): number {
  if (err instanceof UsageError) return EXIT.USAGE;
  if (err instanceof TimeoutError) return EXIT.TIMEOUT;
  if (err instanceof CliError) return err.exitCode;
  if (err instanceof ApiError) return exitCodeForStatus(err.status);
  return EXIT.ERROR;
}

export function exitCodeForStatus(status: number): number {
  if (status === 401 || status === 403) return EXIT.AUTH;
  if (status === 404) return EXIT.NOTFOUND;
  if (status === 409) return EXIT.CONFLICT;
  if (status === 400 || status === 422) return EXIT.VALIDATION;
  if (status === 429) return EXIT.RATELIMIT;
  return EXIT.ERROR;
}

export { ApiError };
