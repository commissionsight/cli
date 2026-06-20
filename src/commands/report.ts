/**
 * Reports (plan §6.8). NOTE: SDK 2.2.0's report methods do not accept a
 * `workspaceId`, so `--workspace` is intentionally NOT offered here (the docs
 * expose ?workspaceId at the HTTP layer, but the SDK can't pass it; a thin
 * wrapper must not bypass the SDK). Lands when the SDK adds the parameter.
 */
import { writeFileSync } from 'node:fs';
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { resolveCarrier } from '../lib/resolve.js';
import { parsePeriod } from '../lib/period.js';
import { collectOffset } from '../lib/paginate.js';
import {
  emitCSV,
  ATTRITION_COLUMNS,
  CHARGEBACK_COLUMNS,
  COMPARISON_COLUMNS,
  CUMULATIVE_COLUMNS,
} from '../output/csv.js';
import { UsageError } from '../errors.js';
import { optStr, optBool, optNum } from '../util.js';

const writeF = (p: string, d: string) => writeFileSync(p, d);

export function reportCommands(): Cmd[] {
  cover('rollup', 'cs report rollup');
  cover('compare', 'cs report compare');
  cover('attrition', 'cs report attrition');
  cover('attritionSeries', 'cs report attrition-series');
  cover('cumulative', 'cs report cumulative');
  cover('dataQuality', 'cs report data-quality');
  cover('listChargebacks', 'cs report chargebacks');

  return [
    {
      path: ['report', 'rollup'],
      summary: 'Period rollup totals (owed, at-risk, chargebacks)',
      options: {
        period: { type: 'string', desc: 'Period YYYY-MM (default latest)', placeholder: '<YYYY-MM>' },
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
        csv: { type: 'boolean', desc: 'Emit totals as CSV' },
        output: { type: 'string', short: 'o', desc: 'CSV output file', placeholder: '<file>' },
      },
      async run(ctx, parsed) {
        const carrier = optStr(parsed.options['carrier']);
        const period = optStr(parsed.options['period']);
        if (period) parsePeriod(period);
        const res = await ctx.client().rollup(
          period,
          carrier ? await resolveCarrier(ctx, carrier) : undefined,
        );
        if (optBool(parsed.options['csv']) && !ctx.globals.json) {
          return emitCSV(ctx.io, [{ period: res.period, ...res.totals }], undefined, optStr(parsed.options['output']), writeF);
        }
        return res;
      },
    },
    {
      path: ['report', 'compare'],
      summary: 'Compare two periods',
      options: {
        from: { type: 'string', desc: 'From period YYYY-MM (required)', placeholder: '<YYYY-MM>' },
        to: { type: 'string', desc: 'To period YYYY-MM (required)', placeholder: '<YYYY-MM>' },
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
        granularity: { type: 'string', desc: 'Comparison granularity', placeholder: '<g>' },
        csv: { type: 'boolean', desc: 'Emit rows as CSV' },
        output: { type: 'string', short: 'o', desc: 'CSV output file', placeholder: '<file>' },
      },
      async run(ctx, parsed) {
        const from = optStr(parsed.options['from']);
        const to = optStr(parsed.options['to']);
        if (!from || !to) throw new UsageError('--from and --to are required (YYYY-MM)');
        parsePeriod(from);
        parsePeriod(to);
        const carrier = optStr(parsed.options['carrier']);
        const res = await ctx.client().compare({
          from,
          to,
          ...(carrier ? { carrierId: await resolveCarrier(ctx, carrier) } : {}),
          ...(optStr(parsed.options['granularity']) ? { granularity: optStr(parsed.options['granularity']) } : {}),
        });
        if (optBool(parsed.options['csv']) && !ctx.globals.json) {
          return emitCSV(ctx.io, res.data as unknown as Record<string, unknown>[], COMPARISON_COLUMNS, optStr(parsed.options['output']), writeF);
        }
        return res;
      },
    },
    {
      path: ['report', 'attrition'],
      summary: 'Attrition for a period',
      options: {
        period: { type: 'string', desc: 'Period YYYY-MM (required)', placeholder: '<YYYY-MM>' },
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
      },
      async run(ctx, parsed) {
        const period = optStr(parsed.options['period']);
        if (!period) throw new UsageError('--period YYYY-MM is required');
        parsePeriod(period);
        const carrier = optStr(parsed.options['carrier']);
        return ctx.client().attrition(period, carrier ? await resolveCarrier(ctx, carrier) : undefined);
      },
    },
    {
      path: ['report', 'attrition-series'],
      summary: 'Attrition over the last N months',
      options: {
        months: { type: 'string', desc: 'Number of months', placeholder: '<n>' },
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
        csv: { type: 'boolean', desc: 'Emit series as CSV' },
        output: { type: 'string', short: 'o', desc: 'CSV output file', placeholder: '<file>' },
      },
      async run(ctx, parsed) {
        const carrier = optStr(parsed.options['carrier']);
        const res = await ctx.client().attritionSeries({
          ...(optNum(parsed.options['months']) !== undefined ? { months: optNum(parsed.options['months']) } : {}),
          ...(carrier ? { carrierId: await resolveCarrier(ctx, carrier) } : {}),
        });
        if (optBool(parsed.options['csv']) && !ctx.globals.json) {
          return emitCSV(ctx.io, res.data as unknown as Record<string, unknown>[], ATTRITION_COLUMNS, optStr(parsed.options['output']), writeF);
        }
        return res.data;
      },
    },
    {
      path: ['report', 'cumulative'],
      summary: 'Cumulative audit totals over a period range (owed, at-risk, chargebacks)',
      options: {
        from: { type: 'string', desc: 'From period YYYY-MM (inclusive; default all)', placeholder: '<YYYY-MM>' },
        to: { type: 'string', desc: 'To period YYYY-MM (inclusive; default all)', placeholder: '<YYYY-MM>' },
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
        // SDK 2.4.0's cumulative() accepts workspaceId (unlike the older report
        // methods above), so a thin wrapper can faithfully expose it.
        workspace: { type: 'string', desc: 'Scope to a workspace id', placeholder: '<id>' },
        csv: { type: 'boolean', desc: 'Emit the per-period breakdown as CSV' },
        output: { type: 'string', short: 'o', desc: 'CSV output file', placeholder: '<file>' },
      },
      async run(ctx, parsed) {
        const from = optStr(parsed.options['from']);
        const to = optStr(parsed.options['to']);
        if (from) parsePeriod(from);
        if (to) parsePeriod(to);
        const carrier = optStr(parsed.options['carrier']);
        const workspace = optStr(parsed.options['workspace']);
        const res = await ctx.client().cumulative({
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
          ...(carrier ? { carrierId: await resolveCarrier(ctx, carrier) } : {}),
          ...(workspace ? { workspaceId: workspace } : {}),
        });
        if (optBool(parsed.options['csv']) && !ctx.globals.json) {
          return emitCSV(ctx.io, res.byPeriod as unknown as Record<string, unknown>[], CUMULATIVE_COLUMNS, optStr(parsed.options['output']), writeF);
        }
        return res;
      },
    },
    {
      path: ['report', 'data-quality'],
      summary: 'Data-quality signals (ok/watch/alert) by carrier',
      options: {
        period: { type: 'string', desc: 'Period YYYY-MM (default latest)', placeholder: '<YYYY-MM>' },
      },
      async run(ctx, parsed) {
        const period = optStr(parsed.options['period']);
        if (period) parsePeriod(period);
        return ctx.client().dataQuality(period);
      },
    },
    {
      path: ['report', 'chargebacks'],
      summary: 'Chargebacks for a period (with original payout)',
      options: {
        period: { type: 'string', desc: 'Period YYYY-MM', placeholder: '<YYYY-MM>' },
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
        limit: { type: 'string', desc: 'Page size', placeholder: '<n>' },
        offset: { type: 'string', desc: 'Offset', placeholder: '<n>' },
        all: { type: 'boolean', desc: 'Auto-paginate all pages' },
        csv: { type: 'boolean', desc: 'Emit rows as CSV' },
        output: { type: 'string', short: 'o', desc: 'CSV output file', placeholder: '<file>' },
      },
      async run(ctx, parsed) {
        const o = parsed.options;
        const period = optStr(o['period']);
        if (period) parsePeriod(period);
        const carrier = optStr(o['carrier']);
        const base = {
          ...(period ? { period } : {}),
          ...(carrier ? { carrierId: await resolveCarrier(ctx, carrier) } : {}),
        };
        let rows;
        if (optBool(o['all'])) {
          const { items } = await collectOffset((p) => ctx.client().listChargebacks({ ...base, ...p }));
          rows = items;
        } else {
          const res = await ctx.client().listChargebacks({
            ...base,
            ...(optNum(o['limit']) !== undefined ? { limit: optNum(o['limit']) } : {}),
            ...(optNum(o['offset']) !== undefined ? { offset: optNum(o['offset']) } : {}),
          });
          rows = res.data;
        }
        if (optBool(o['csv']) && !ctx.globals.json) {
          return emitCSV(ctx.io, rows as unknown as Record<string, unknown>[], CHARGEBACK_COLUMNS, optStr(o['output']), writeF);
        }
        return rows;
      },
    },
  ];
}
