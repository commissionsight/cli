/**
 * The stable JSON envelope (plan §5.1) and the error-shaping helpers.
 * Success → { ok: true, data }. Failure → { ok: false, error }.
 */
import { ApiError, UsageError, exitCodeFor } from '../errors.js';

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

/** Shape any thrown value into the error envelope. */
export function errEnvelope(err: unknown): ErrEnvelope {
  if (err instanceof ApiError) {
    return {
      ok: false,
      error: {
        status: err.status,
        code: deriveCode(err.body),
        message: err.message,
        body: err.body,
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
        ...(err.candidates ? { body: { candidates: err.candidates } } : {}),
      },
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  const code =
    err instanceof Error && err.name && err.name !== 'Error'
      ? slug(err.name)
      : null;
  return { ok: false, error: { status: 0, code, message } };
}

/** Convenience: the exit code that pairs with a thrown value. */
export { exitCodeFor };
