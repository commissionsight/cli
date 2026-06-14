/**
 * `--help` rendering, derived from the command table and global flag specs.
 */
import type { Cmd, OptSpec } from '../types.js';
import type { IO } from '../io.js';
import { GLOBAL_OPTIONS } from '../globals.js';
import { cliVersion } from '../version.js';

function optLine(name: string, spec: OptSpec): string {
  const short = spec.short ? `-${spec.short}, ` : '    ';
  const val = spec.type === 'string' ? ` ${spec.placeholder ?? '<value>'}` : '';
  const flag = `${short}--${name}${val}`;
  const choices = spec.choices ? ` (${spec.choices.join('|')})` : '';
  return `  ${flag.padEnd(30)}${spec.desc}${choices}`;
}

/**
 * The agent prompt shown when `cs` is run with no args — the first thing an AI
 * harness (Claude Code, Codex, Copilot, …) sees. Tells it exactly how to drive
 * the CLI: discover via `cs schema --json`, then parse the --json envelope and
 * branch on exit codes. Kept plain-text so it is safe to capture/parse.
 */
export function renderAgentBanner(io: IO): void {
  io.stdout(
    [
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      'AI agents (Claude Code, Codex, Copilot, Cursor): drive this CLI like so.',
      '',
      '1. Discover everything — run:  cs schema --json',
      '   → the full command/flag tree (every command, arg, option) as JSON.',
      '2. Add --json to every command. stdout is exactly ONE envelope:',
      '     success → {"ok":true,"data":…}',
      '     failure → {"ok":false,"error":{"status","code","message"}}',
      '   All logs/progress go to stderr, so parse stdout directly.',
      '3. Branch on exit codes — they are stable:',
      '     0 ok · 2 usage · 3 auth · 4 not-found · 5 conflict (retry --replace)',
      '     6 validation · 7 rate-limited · 124 timeout',
      '4. Auth non-interactively: export COMMISSIONSIGHT_TOKEN, or',
      '     printf %s "$TOKEN" | cs auth login --token-stdin',
      '5. Destructive commands need --yes. Uploads are idempotent — safe to retry.',
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      '',
    ].join('\n'),
  );
}

export function renderTopHelp(io: IO, table: Cmd[], opts: { agent?: boolean } = {}): void {
  io.stdout(`cs ${cliVersion()} — CommissionSight CLI\n\n`);
  if (opts.agent) renderAgentBanner(io);
  io.stdout('Usage: cs <command> [subcommand] [args] [flags]\n\n');

  // Group by top-level segment.
  const groups = new Map<string, Cmd[]>();
  for (const c of table) {
    const key = c.path[0]!;
    const arr = groups.get(key) ?? [];
    arr.push(c);
    groups.set(key, arr);
  }
  io.stdout('Commands:\n');
  for (const key of [...groups.keys()].sort()) {
    const cmds = groups.get(key)!.sort((a, b) => a.path.join(' ').localeCompare(b.path.join(' ')));
    for (const c of cmds) {
      io.stdout(`  ${c.path.join(' ').padEnd(28)}${c.summary}\n`);
    }
  }
  io.stdout('\nGlobal flags:\n');
  for (const [name, spec] of Object.entries(GLOBAL_OPTIONS)) {
    io.stdout(optLine(name, spec) + '\n');
  }
  io.stdout("\nRun 'cs <command> --help' for command-specific help.\n");
  io.stdout("Run 'cs schema --json' for the machine-readable command tree.\n");
}

export function renderCommandHelp(io: IO, cmd: Cmd, table: Cmd[]): void {
  const usageArgs = (cmd.args ?? [])
    .map((a) => (a.required ? `<${a.name}>` : `[${a.name}]`) + (a.variadic ? '...' : ''))
    .join(' ');
  io.stdout(`cs ${cmd.path.join(' ')} — ${cmd.summary}\n\n`);
  io.stdout(`Usage: cs ${cmd.path.join(' ')} ${usageArgs} [flags]\n`);

  // Subcommands sharing this prefix.
  const subs = table.filter(
    (c) => c !== cmd && cmd.path.every((seg, i) => c.path[i] === seg) && c.path.length > cmd.path.length,
  );
  if (subs.length) {
    io.stdout('\nSubcommands:\n');
    for (const s of subs.sort((a, b) => a.path.join(' ').localeCompare(b.path.join(' ')))) {
      io.stdout(`  ${s.path.join(' ').padEnd(28)}${s.summary}\n`);
    }
  }

  const opts = cmd.options ?? {};
  if (Object.keys(opts).length) {
    io.stdout('\nFlags:\n');
    for (const [name, spec] of Object.entries(opts)) {
      io.stdout(optLine(name, spec) + '\n');
    }
  }
  io.stdout('\nGlobal flags apply (see `cs --help`).\n');
}
