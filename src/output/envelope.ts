/**
 * The stable JSON envelope (plan §5.1) and the error-shaping helpers.
 * Success → { ok: true, data }. Failure → { ok: false, error }.
 */
import { ApiError, UsageError, TimeoutError, exitCodeFor } from '../errors.js';

export interface OkEnvelope {
  ok: true;
  data: unknown;
}

export interface ErrEnvelope {
  ok: false;
  error: {
    status: number;
    code: string | null;
    message: string;
    /** Actionable next step an agent can act on without parsing `message`. */
    hint?: string;
    /** True when retrying the same call may succeed (rate limit, timeout, 5xx). */
    retriable: boolean;
    body?: unknown;
  };
}

export type Envelope = OkEnvelope | ErrEnvelope;

export function ok(data: unknown): OkEnvelope {
  return { ok: true, data };
}

/**
 * Derive a stable machine `code` from an RFC 9457 problem+json body: prefer the
 * `type` URI slug, then `title`/`code`. Returns null when nothing usable.
 */
export function deriveCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b['code'] === 'string' && b['code']) return slug(b['code']);
  if (typeof b['type'] === 'string' && b['type'] && b['type'] !== 'about:blank') {
    const tail = b['type'].split(/[/#]/).filter(Boolean).pop();
    if (tail) return slug(tail);
  }
  if (typeof b['title'] === 'string' && b['title']) return slug(b['title']);
  return null;
}

function slug(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Compute an actionable hint + retriability from an API status (+ derived code),
 * so an agent can recover without parsing the human message.
 */
export function errorMeta(status: number, code: string | null): { hint?: string; retriable: boolean } {
  if (status === 409 && code === 'period_exists') {
    return { hint: 're-run with --replace to overwrite this carrier+period', retriable: false };
  }
  if (status === 409 && code === 'already_retracted') {
    return { hint: 'this carrier+period was already retracted/replaced; no action needed', retriable: false };
  }
  if (status === 409) return { hint: 'resource conflict; inspect error.body', retriable: false };
  if (status === 401 || status === 403) {
    return { hint: 'authenticate: set COMMISSIONSIGHT_TOKEN or run `cs auth login --token-stdin`', retriable: false };
  }
  if (status === 404) return { hint: 'not found; verify the id/ref exists', retriable: false };
  if (status === 400 || status === 422) {
    return { hint: 'inputs rejected; read error.body for field-level errors', retriable: false };
  }
  if (status === 429) return { hint: 'rate limited; back off and retry', retriable: true };
  if (status >= 500) return { hint: 'server error; retry shortly', retriable: true };
  return { retriable: false };
}

/** Shape any thrown value into the error envelope. */
export function errEnvelope(err: unknown): ErrEnvelope {
  if (err instanceof ApiError) {
    const code = deriveCode(err.body);
    const { hint, retriable } = errorMeta(err.status, code);
    return {
      ok: false,
      error: {
        status: err.status,
        code,
        message: err.message,
        ...(hint ? { hint } : {}),
        retriable,
        body: err.body,
      },
    };
  }
  if (err instanceof TimeoutError) {
    return {
      ok: false,
      error: {
        status: 0,
        code: 'timeout',
        message: err.message,
        hint: 'raise --timeout, or poll again with `cs job wait <jobId>`',
        retriable: true,
      },
    };
  }
  if (err instanceof UsageError) {
    return {
      ok: false,
      error: {
        status: 0,
        code: 'usage_error',
        message: err.message,
        hint: 'fix the invocation; run `cs <command> --help` or `cs schema --json`',
        retriable: false,
        ...(err.candidates ? { body: { candidates: err.candidates } } : {}),
      },
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  const code =
    err instanceof Error && err.name && err.name !== 'Error'
      ? slug(err.name)
      : null;
  return { ok: false, error: { status: 0, code, message, retriable: false } };
}

/** Convenience: the exit code that pairs with a thrown value. */
export { exitCodeFor };
