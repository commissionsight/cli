/**
 * File commands (plan §6.4). listFiles uses cursor pagination; retract/purge are
 * destructive and gated by --yes. rescore-stale is a convenience sweep.
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { resolveCarrier } from '../lib/resolve.js';
import { collectCursor } from '../lib/paginate.js';
import { confirmDestructive } from '../lib/confirm.js';
import { optStr, optBool, optNum } from '../util.js';

export function fileCommands(): Cmd[] {
  cover('listFiles', 'cs file list');
  cover('getFile', 'cs file get');
  cover('rescoreFile', 'cs file rescore / cs file rescore-stale');
  cover('retractFile', 'cs file retract');
  cover('purgeFile', 'cs file purge');

  return [
    {
      path: ['file', 'list'],
      summary: 'List uploaded files (cursor-paginated)',
      options: {
        carrier: { type: 'string', desc: 'Filter by carrier id|slug|name', placeholder: '<c>' },
        limit: { type: 'string', desc: 'Page size', placeholder: '<n>' },
        cursor: { type: 'string', desc: 'Start cursor', placeholder: '<n>' },
        all: { type: 'boolean', desc: 'Auto-paginate all pages' },
      },
      async run(ctx, parsed) {
        const carrierId = optStr(parsed.options['carrier'])
          ? await resolveCarrier(ctx, optStr(parsed.options['carrier'])!)
          : undefined;
        const limit = optNum(parsed.options['limit']);
        if (optBool(parsed.options['all'])) {
          const { items, truncated } = await collectCursor(
            (p) => ctx.client().listFiles({ ...(carrierId ? { carrierId } : {}), ...p }),
            limit !== undefined ? { limit } : {},
          );
          if (truncated) ctx.log('warning: page cap reached; results truncated');
          return items;
        }
        const page = await ctx.client().listFiles({
          ...(carrierId ? { carrierId } : {}),
          ...(limit !== undefined ? { limit } : {}),
          ...(optNum(parsed.options['cursor']) !== undefined ? { cursor: optNum(parsed.options['cursor']) } : {}),
        });
        return page.data;
      },
    },
    {
      path: ['file', 'get'],
      summary: 'Get a file by id',
      args: [{ name: 'fileId', required: true }],
      async run(ctx, parsed) {
        return ctx.client().getFile(parsed.args[0]!);
      },
    },
    {
      path: ['file', 'rescore'],
      summary: 'Re-score a file’s period without re-uploading',
      args: [{ name: 'fileId', required: true }],
      async run(ctx, parsed) {
        return ctx.client().rescoreFile(parsed.args[0]!);
      },
    },
    {
      path: ['file', 'retract'],
      summary: 'Retract (unapply) a file’s carrier+period (destructive)',
      args: [{ name: 'fileId', required: true }],
      async run(ctx, parsed) {
        await confirmDestructive(ctx, `retract file ${parsed.args[0]}`);
        return ctx.client().retractFile(parsed.args[0]!);
      },
    },
    {
      path: ['file', 'purge'],
      summary: 'Purge a file’s raw bytes from storage (destructive)',
      args: [{ name: 'fileId', required: true }],
      async run(ctx, parsed) {
        await confirmDestructive(ctx, `purge file ${parsed.args[0]}`);
        return ctx.client().purgeFile(parsed.args[0]!);
      },
    },
    {
      path: ['file', 'rescore-stale'],
      summary: 'Rescore every file flagged rescoreSuggested',
      options: {
        carrier: { type: 'string', desc: 'Limit to a carrier', placeholder: '<c>' },
      },
      async run(ctx, parsed) {
        const carrierId = optStr(parsed.options['carrier'])
          ? await resolveCarrier(ctx, optStr(parsed.options['carrier'])!)
          : undefined;
        const { items } = await collectCursor((p) =>
          ctx.client().listFiles({ ...(carrierId ? { carrierId } : {}), ...p }),
        );
        const stale = items.filter((f) => f.rescoreSuggested);
        const rescored: { fileId: string; jobId: string }[] = [];
        for (const f of stale) {
          const res = await ctx.client().rescoreFile(f.id);
          rescored.push({ fileId: f.id, jobId: res.jobId });
          ctx.log(`  rescored ${f.id} → job ${res.jobId}`);
        }
        return { staleCount: stale.length, rescored };
      },
    },
  ];
}
