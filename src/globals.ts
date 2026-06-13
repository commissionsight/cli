/**
 * Global flag specs (allowed on any command, parsed before dispatch) and the
 * resolver that turns parsed values + env into the typed `Globals` object.
 */
import type { OptSpec, Globals } from './types.js';
import type { IO } from './io.js';

export const GLOBAL_OPTIONS: Record<string, OptSpec> = {
  json: { type: 'boolean', desc: 'Emit only the JSON envelope on stdout (also CS_OUTPUT=json)' },
  quiet: { type: 'boolean', short: 'q', desc: 'Suppress human chrome (spinners, headers)' },
  'no-color': { type: 'boolean', desc: 'Disable ANSI color (also NO_COLOR)' },
  yes: { type: 'boolean', short: 'y', desc: 'Assume "yes" for destructive confirmations' },
  token: { type: 'string', desc: 'API bearer token (discouraged on a TTY)', placeholder: '<t>' },
  'token-file': { type: 'string', desc: 'Read API token from a file', placeholder: '<path>' },
  'token-stdin': { type: 'boolean', desc: 'Read API token from stdin' },
  'base-url': { type: 'string', desc: 'Override API base URL', placeholder: '<url>' },
  context: { type: 'string', desc: 'Use a named configuration context', placeholder: '<name>' },
  help: { type: 'boolean', short: 'h', desc: 'Show help' },
  version: { type: 'boolean', short: 'V', desc: 'Show version' },
};

/** Keys that are global control flags, not passed down to commands as data. */
export const GLOBAL_KEYS = new Set(Object.keys(GLOBAL_OPTIONS));

export function resolveGlobals(
  values: Record<string, string | boolean | string[] | undefined>,
  io: IO,
): Globals {
  const json = Boolean(values['json']) || io.env['CS_OUTPUT'] === 'json';
  const noColor = Boolean(values['no-color']) || io.env['NO_COLOR'] !== undefined && io.env['NO_COLOR'] !== '';
  const color = io.isTTY && !noColor && !json;
  return {
    json,
    quiet: Boolean(values['quiet']),
    color,
    yes: Boolean(values['yes']),
    token: str(values['token']),
    tokenFile: str(values['token-file']),
    tokenStdin: Boolean(values['token-stdin']),
    baseUrl: str(values['base-url']),
    context: str(values['context']),
  };
}

function str(v: string | boolean | string[] | undefined): string | undefined {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v[v.length - 1];
  return undefined;
}
