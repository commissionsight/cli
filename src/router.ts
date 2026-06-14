/**
 * Router (plan §7): parse argv → match command via longest-prefix → validate
 * flags → run → wrap result in the JSON envelope (§5.1) → map errors to exit
 * codes (§5.2). Commands return data; the router owns output and exit codes.
 */
import { parseArgs } from 'node:util';
import type { Cmd, OptSpec, Parsed, RunCtx } from './types.js';
import type { IO } from './io.js';
import { defaultIO } from './io.js';
import { GLOBAL_OPTIONS, GLOBAL_KEYS, resolveGlobals } from './globals.js';
import { getCommandTable } from './commands/registry.js';
import { makeRunCtx } from './context.js';
import { ok, errEnvelope } from './output/envelope.js';
import { EXIT, UsageError, exitCodeFor } from './errors.js';
import { makePrinter } from './output/print.js';
import { cliVersion, sdkVersion } from './version.js';
import { renderTopHelp, renderCommandHelp } from './output/help.js';

type Values = Record<string, string | boolean | string[] | undefined>;

/** Build the parseArgs `options` config from option specs. */
function toParseArgsOptions(specs: Record<string, OptSpec>) {
  const out: Record<string, { type: 'string' | 'boolean'; short?: string; multiple?: boolean }> = {};
  for (const [name, spec] of Object.entries(specs)) {
    out[name] = {
      type: spec.type,
      ...(spec.short ? { short: spec.short } : {}),
      ...(spec.multiple ? { multiple: true } : {}),
    };
  }
  return out;
}

const SHORT_TO_GLOBAL: Record<string, OptSpec & { long: string }> = {};
for (const [long, spec] of Object.entries(GLOBAL_OPTIONS)) {
  if (spec.short) SHORT_TO_GLOBAL[spec.short] = { ...spec, long };
}

/**
 * Phase A: collect the leading "words" that could form a command path,
 * skipping global flags (accounting for their value arity) and stopping at the
 * first command-specific flag or `--`.
 */
function collectWords(argv: string[]): string[] {
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i]!;
    if (t === '--') break;
    if (t.startsWith('--')) {
      const eq = t.indexOf('=');
      const name = eq >= 0 ? t.slice(2, eq) : t.slice(2);
      const spec = GLOBAL_OPTIONS[name];
      if (!spec) break; // command-specific long flag → path ended
      if (spec.type === 'string' && eq < 0) i++; // consume the value token
      continue;
    }
    if (t.startsWith('-') && t.length > 1) {
      const short = t[1]!;
      const g = SHORT_TO_GLOBAL[short];
      if (!g) break; // command-specific short flag → path ended
      if (g.type === 'string' && t.length === 2) i++;
      continue;
    }
    words.push(t);
  }
  return words;
}

/** Longest-prefix match of `words` against the registered command paths. */
function matchCommand(words: string[], table: Cmd[]): { cmd: Cmd; depth: number } | null {
  let best: { cmd: Cmd; depth: number } | null = null;
  for (const cmd of table) {
    const p = cmd.path;
    if (p.length > words.length) continue;
    if (p.every((seg, i) => seg === words[i])) {
      if (!best || p.length > best.depth) best = { cmd, depth: p.length };
    }
  }
  return best;
}

/** Group commands sharing a prefix (for "did you mean" / group help). */
function commandsUnder(prefix: string[], table: Cmd[]): Cmd[] {
  return table.filter((c) => prefix.every((seg, i) => c.path[i] === seg));
}

export interface RunOptions {
  io?: IO;
}

/** Entry point used by main() and tests. Returns the process exit code. */
export async function run(argv: string[], opts: RunOptions = {}): Promise<number> {
  const io = opts.io ?? defaultIO();
  const table = getCommandTable();

  // Pre-scan for a bare top-level --version / -V (before any command).
  const words = collectWords(argv);
  const match = matchCommand(words, table);

  // Top-level --version with no command.
  if (!match && hasFlag(argv, 'version', 'V')) {
    io.stdout(`cs ${cliVersion()} (@commissionsight/sdk ${sdkVersion()})\n`);
    return EXIT.OK;
  }

  // No command resolved.
  if (!match) {
    const noArgs = argv.length === 0;
    const wantsHelp = hasFlag(argv, 'help', 'h') || noArgs || words.length === 0;
    if (wantsHelp && (noArgs || hasFlag(argv, 'help', 'h'))) {
      // No-args invocation leads with the AI-agent prompt (the first touchpoint
      // for a harness discovering the `cs` binary).
      renderTopHelp(io, table, { agent: noArgs });
      return EXIT.OK;
    }
    // Unknown command word(s).
    const attempted = words.join(' ') || argv[0] || '';
    const near = commandsUnder([words[0] ?? ''], table);
    io.stderr(`error: unknown command: ${attempted}\n`);
    if (near.length) {
      io.stderr('did you mean:\n');
      for (const c of near) io.stderr(`  cs ${c.path.join(' ')}\n`);
    } else {
      io.stderr("run 'cs --help' to see available commands\n");
    }
    return EXIT.USAGE;
  }

  const { cmd, depth } = match;

  // Per-command help.
  if (hasFlag(argv, 'help', 'h')) {
    renderCommandHelp(io, cmd, table);
    return EXIT.OK;
  }

  // Phase B: parse the full argv against merged (global + command) specs.
  const merged = { ...GLOBAL_OPTIONS, ...(cmd.options ?? {}) };
  let values: Values;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv,
      options: toParseArgsOptions(merged),
      allowPositionals: true,
      strict: true,
    });
    values = parsed.values as Values;
    positionals = parsed.positionals;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return finishError(io, new UsageError(msg), false, false);
  }

  const globals = resolveGlobals(values, io);

  // Validate choices and apply defaults for command options.
  try {
    applyDefaultsAndChoices(cmd, values);
    validateArgs(cmd, positionals.slice(depth));
  } catch (err) {
    return finishError(io, err, globals.json, globals.quiet);
  }

  // Strip the command path words from the front of positionals → command args.
  const args = positionals.slice(depth);

  // Command-facing options exclude global control keys.
  const cmdOptions: Parsed['options'] = {};
  for (const [k, v] of Object.entries(values)) {
    if (!GLOBAL_KEYS.has(k)) cmdOptions[k] = v;
  }

  const ctx: RunCtx = makeRunCtx(globals, io);
  const parsed: Parsed = { args, options: cmdOptions };

  try {
    const data = await cmd.run(ctx, parsed);
    finishSuccess(io, cmd, data, ctx);
    return EXIT.OK;
  } catch (err) {
    return finishError(io, err, globals.json, globals.quiet);
  }
}

function finishSuccess(io: IO, cmd: Cmd, data: unknown, ctx: RunCtx): void {
  if (ctx.globals.json) {
    io.stdout(JSON.stringify(ok(data)) + '\n');
    return;
  }
  if (data === undefined || data === null) {
    if (!ctx.globals.quiet) io.stderr('ok\n');
    return;
  }
  if (cmd.render) {
    cmd.render(data, ctx);
    return;
  }
  defaultRender(data, ctx);
}

function defaultRender(data: unknown, ctx: RunCtx): void {
  const p = makePrinter(ctx.io, ctx.globals.color);
  if (Array.isArray(data)) {
    if (data.every((r) => r && typeof r === 'object')) {
      p.table(data as Record<string, unknown>[]);
    } else {
      for (const item of data) p.line(String(item));
    }
    return;
  }
  if (data && typeof data === 'object') {
    p.kv(data as Record<string, unknown>);
    return;
  }
  p.line(String(data));
}

function finishError(io: IO, err: unknown, json: boolean, quiet: boolean): number {
  const env = errEnvelope(err);
  const code = exitCodeFor(err);
  if (json) {
    io.stderr(JSON.stringify(env) + '\n');
    return code;
  }
  io.stderr(`error: ${env.error.message}\n`);
  // Actionable hints.
  if (env.error.status === 409 && env.error.code === 'period_exists') {
    io.stderr('hint: retry with --replace to correct this period atomically\n');
  }
  if (env.error.status === 401 || env.error.status === 403) {
    io.stderr("hint: check your token with 'cs auth status'\n");
  }
  if (err instanceof UsageError && err.candidates?.length) {
    io.stderr('candidates:\n');
    for (const c of err.candidates) io.stderr(`  ${c}\n`);
  }
  void quiet;
  return code;
}

function applyDefaultsAndChoices(cmd: Cmd, values: Values): void {
  for (const [name, spec] of Object.entries(cmd.options ?? {})) {
    if (values[name] === undefined && spec.default !== undefined) {
      values[name] = spec.default;
    }
    if (spec.choices && values[name] !== undefined) {
      const vals = Array.isArray(values[name]) ? (values[name] as string[]) : [values[name] as string];
      for (const v of vals) {
        if (!spec.choices.includes(v)) {
          throw new UsageError(
            `invalid value for --${name}: ${v} (expected one of: ${spec.choices.join(', ')})`,
          );
        }
      }
    }
  }
}

function validateArgs(cmd: Cmd, args: string[]): void {
  const specs = cmd.args ?? [];
  const requiredCount = specs.filter((a) => a.required).length;
  if (args.length < requiredCount) {
    const usage = specs
      .map((a) => (a.required ? `<${a.name}>` : `[${a.name}]`) + (a.variadic ? '...' : ''))
      .join(' ');
    throw new UsageError(`missing required argument(s). usage: cs ${cmd.path.join(' ')} ${usage}`);
  }
  const hasVariadic = specs.some((a) => a.variadic);
  if (!hasVariadic && args.length > specs.length) {
    throw new UsageError(
      `too many arguments for 'cs ${cmd.path.join(' ')}' (expected ${specs.length}, got ${args.length})`,
    );
  }
}

/** Cheap flag presence check independent of parseArgs (for --help/--version). */
function hasFlag(argv: string[], long: string, short: string): boolean {
  for (const t of argv) {
    if (t === '--') break;
    if (t === `--${long}`) return true;
    if (t.startsWith('-') && !t.startsWith('--') && t.slice(1).includes(short)) return true;
  }
  return false;
}
