/**
 * Introspection & DX commands (plan §6.13): `cs version` and `cs schema`.
 * Both are local (no API call). `cs schema` is built from the live command
 * table so an AI harness can discover the full surface programmatically.
 */
import type { Cmd, RunCtx } from '../types.js';
import { cliVersion, sdkVersion } from '../version.js';
import { buildSchema, type SchemaDoc } from '../output/schema-tree.js';
import { makePrinter } from '../output/print.js';

export function metaCommands(getTable: () => Cmd[]): Cmd[] {
  return [
    {
      path: ['version'],
      summary: 'Print the CLI and resolved SDK version',
      async run() {
        return { cli: cliVersion(), sdk: sdkVersion() };
      },
      render(data, ctx) {
        const d = data as { cli: string; sdk: string };
        ctx.io.stdout(`cs ${d.cli} (@commissionsight/sdk ${d.sdk})\n`);
      },
    },
    {
      path: ['schema'],
      summary: 'Emit the full command/flag tree (for humans or AI harnesses)',
      async run() {
        return buildSchema(getTable(), cliVersion());
      },
      render(data, ctx: RunCtx) {
        const doc = data as SchemaDoc;
        const p = makePrinter(ctx.io, ctx.globals.color);
        p.line(p.paint('bold', `cs ${doc.version} — ${doc.commands.length} commands`));
        p.line();
        p.table(
          doc.commands.map((c) => ({
            command: c.command,
            args: c.args.map((a) => (a.required ? `<${a.name}>` : `[${a.name}]`)).join(' '),
            summary: c.summary,
          })),
          ['command', 'args', 'summary'],
        );
      },
    },
  ];
}
