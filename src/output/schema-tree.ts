/**
 * Build the machine-readable command/flag tree for `cs schema` and drive
 * `--help` text — all from the same command table the router dispatches on.
 */
import type { Cmd, OptSpec } from '../types.js';
import { GLOBAL_OPTIONS } from '../globals.js';

export interface SchemaOption {
  flag: string;
  type: 'string' | 'boolean';
  short?: string;
  desc: string;
  default?: string | boolean;
  choices?: readonly string[];
  multiple?: boolean;
}

export interface SchemaCommand {
  command: string;
  path: string[];
  summary: string;
  args: { name: string; required: boolean; variadic: boolean }[];
  options: SchemaOption[];
}

export interface SchemaConventions {
  /** The stable output envelope (plan §5.1). */
  envelope: {
    success: string;
    error: string;
    stdout: string;
  };
  /** ApiError.status → exit-code semantics (plan §5.2). */
  exitCodes: Record<string, string>;
  /** Fields present on a failure envelope's `error` object. */
  errorFields: string[];
  auth: string;
  idempotency: string;
  pagination: string;
}

export interface SchemaDoc {
  name: string;
  version: string;
  /** Machine-readable usage contract so one `cs schema --json` call is enough. */
  conventions: SchemaConventions;
  globalOptions: SchemaOption[];
  commands: SchemaCommand[];
}

export const CONVENTIONS: SchemaConventions = {
  envelope: {
    success: '{"ok":true,"data":<result>}',
    error: '{"ok":false,"error":{"status":<int>,"code":<string|null>,"message":<string>,"hint":<string?>,"retriable":<bool>,"body":<any?>}}',
    stdout: 'With --json, stdout carries exactly one envelope; all logs/progress go to stderr.',
  },
  exitCodes: {
    '0': 'success',
    '1': 'unexpected/internal error (includes a job that finished failed)',
    '2': 'usage error (bad flags/args)',
    '3': 'auth error (401/403)',
    '4': 'not found (404)',
    '5': 'conflict (409) — e.g. period_exists; retry with --replace',
    '6': 'validation/unprocessable (400/422)',
    '7': 'rate limited (429) — retriable',
    '124': 'timeout (--wait exceeded --timeout) — retriable',
  },
  errorFields: ['status', 'code', 'message', 'hint', 'retriable', 'body'],
  auth: 'Set COMMISSIONSIGHT_TOKEN, or pipe a token via `cs auth login --token-stdin`. --token-file/--token also work; --token is discouraged (shell history).',
  idempotency: 'cs upload / cs upload batch derive a stable idempotency key per file; re-running is safe and resumable (existing carrier+periods come back as skipped).',
  pagination: 'List commands accept --limit and --all (auto-paginate); offset endpoints also take --offset, listFiles takes --cursor.',
};

function optionToSchema(flag: string, spec: OptSpec): SchemaOption {
  return {
    flag,
    type: spec.type,
    ...(spec.short ? { short: spec.short } : {}),
    desc: spec.desc,
    ...(spec.default !== undefined ? { default: spec.default } : {}),
    ...(spec.choices ? { choices: spec.choices } : {}),
    ...(spec.multiple ? { multiple: true } : {}),
  };
}

export function buildSchema(table: Cmd[], version: string): SchemaDoc {
  return {
    name: 'cs',
    version,
    conventions: CONVENTIONS,
    globalOptions: Object.entries(GLOBAL_OPTIONS).map(([f, s]) => optionToSchema(f, s)),
    commands: table
      .slice()
      .sort((a, b) => a.path.join(' ').localeCompare(b.path.join(' ')))
      .map((c) => ({
        command: c.path.join(' '),
        path: c.path,
        summary: c.summary,
        args: (c.args ?? []).map((a) => ({
          name: a.name,
          required: Boolean(a.required),
          variadic: Boolean(a.variadic),
        })),
        options: Object.entries(c.options ?? {}).map(([f, s]) => optionToSchema(f, s)),
      })),
  };
}
