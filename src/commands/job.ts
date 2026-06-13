/**
 * Job commands (plan §6.5): list/get/wait/results/deltas/exceptions/retry.
 */
import { writeFileSync } from 'node:fs';
import type { Cmd, RunCtx, Parsed } from '../types.js';
import { cover } from './registry.js';
import { resolveCarrier } from '../lib/resolve.js';
import { parsePeriod } from '../lib/period.js';
import { waitForJob } from '../lib/poll.js';
import { collectOffset } from '../lib/paginate.js';
import { emitCSV, RESULT_ROW_COLUMNS } from '../output/csv.js';
import { ApiError, CliError, EXIT } from '../errors.js';
import { optStr, optBool, optNum } from '../util.js';

export function jobCommands(): Cmd[] {
  cover('listJobs', 'cs job list');
  cover('getJob', 'cs job get / cs job wait');
  cover('getJobDeltas', 'cs job deltas');
  cover('downloadExceptions', 'cs job exceptions');
  cover('retryJob', 'cs job retry');

  return [
    {
      path: ['job', 'list'],
      summary: 'List jobs (filter by status/carrier/period)',
      options: {
        status: { type: 'string', desc: 'Filter by status', placeholder: '<s>' },
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
        period: { type: 'string', desc: 'Filter by period YYYY-MM', placeholder: '<YYYY-MM>' },
        limit: { type: 'string', desc: 'Page size', placeholder: '<n>' },
        offset: { type: 'string', desc: 'Offset', placeholder: '<n>' },
        all: { type: 'boolean', desc: 'Auto-paginate all pages' },
      },
      async run(ctx, parsed) {
        const params = await jobListParams(ctx, parsed);
        if (optBool(parsed.options['all'])) {
          const { items } = await collectOffset((p) => ctx.client().listJobs({ ...params, ...p }));
          return items;
        }
        const page = await ctx.client().listJobs({
          ...params,
          ...(optNum(parsed.options['limit']) !== undefined ? { limit: optNum(parsed.options['limit']) } : {}),
          ...(optNum(parsed.options['offset']) !== undefined ? { offset: optNum(parsed.options['offset']) } : {}),
        });
        return page.data;
      },
    },
    {
      path: ['job', 'get'],
      summary: 'Get a job by id',
      args: [{ name: 'jobId', required: true }],
      async run(ctx, parsed) {
        return ctx.client().getJob(parsed.args[0]!);
      },
    },
    {
      path: ['job', 'wait'],
      summary: 'Poll a job to completed/failed (124 on timeout, 1 on failed)',
      args: [{ name: 'jobId', required: true }],
      options: {
        timeout: { type: 'string', desc: 'Timeout seconds (default 300)', placeholder: '<s>' },
        interval: { type: 'string', desc: 'Poll interval seconds (default 2)', placeholder: '<s>' },
      },
      async run(ctx, parsed) {
        const job = await waitForJob(ctx.client(), parsed.args[0]!, {
          timeoutMs: (optNum(parsed.options['timeout']) ?? 300) * 1000,
          intervalMs: (optNum(parsed.options['interval']) ?? 2) * 1000,
          onTick: (j) => ctx.log(`  ${parsed.args[0]}: ${j.status}`),
        });
        if (job.status === 'failed') {
          throw new CliError(`job failed: ${job.error ?? 'unknown error'}`, EXIT.ERROR);
        }
        return job;
      },
    },
    {
      path: ['job', 'results'],
      summary: 'Scored rows for a job',
      args: [{ name: 'jobId', required: true }],
      options: {
        status: { type: 'string', desc: 'Filter by status', choices: ['green', 'yellow', 'red'], placeholder: '<s>' },
        'owed-only': { type: 'boolean', desc: 'Only rows with commission owed' },
        chargeback: { type: 'boolean', desc: 'Only chargeback rows' },
        limit: { type: 'string', desc: 'Page size', placeholder: '<n>' },
        offset: { type: 'string', desc: 'Offset', placeholder: '<n>' },
        all: { type: 'boolean', desc: 'Auto-paginate all pages' },
        csv: { type: 'boolean', desc: 'Emit CSV' },
        output: { type: 'string', short: 'o', desc: 'Write CSV to a file', placeholder: '<file>' },
      },
      async run(ctx, parsed) {
        const jobId = parsed.args[0]!;
        const o = parsed.options;
        const filters = {
          ...(optStr(o['status']) ? { status: optStr(o['status']) } : {}),
          ...(optBool(o['owed-only']) ? { owedOnly: true } : {}),
          ...(optBool(o['chargeback']) ? { chargeback: true } : {}),
        };
        let rows;
        if (optBool(o['all'])) {
          const { items } = await collectOffset((p) => ctx.client().getJobResults(jobId, { ...filters, ...p }));
          rows = items;
        } else {
          const page = await ctx.client().getJobResults(jobId, {
            ...filters,
            ...(optNum(o['limit']) !== undefined ? { limit: optNum(o['limit']) } : {}),
            ...(optNum(o['offset']) !== undefined ? { offset: optNum(o['offset']) } : {}),
          });
          rows = page.data;
        }
        if (optBool(o['csv']) && !ctx.globals.json) {
          return emitCSV(ctx.io, rows as unknown as Record<string, unknown>[], RESULT_ROW_COLUMNS, optStr(o['output']), (p, d) => writeFileSync(p, d));
        }
        return rows;
      },
    },
    {
      path: ['job', 'deltas'],
      summary: 'Field-level deltas for a job',
      args: [{ name: 'jobId', required: true }],
      options: {
        member: { type: 'string', desc: 'Filter by member ref id', placeholder: '<id>' },
        'change-type': { type: 'string', desc: 'Filter by change type', placeholder: '<t>' },
        all: { type: 'boolean', desc: '(accepted; endpoint returns a single page)' },
      },
      async run(ctx, parsed) {
        const page = await ctx.client().getJobDeltas(parsed.args[0]!, {
          ...(optStr(parsed.options['member']) ? { memberRefId: optStr(parsed.options['member']) } : {}),
          ...(optStr(parsed.options['change-type']) ? { changeType: optStr(parsed.options['change-type']) } : {}),
        });
        return page.data;
      },
    },
    {
      path: ['job', 'exceptions'],
      summary: 'Download a job’s rejected-rows CSV (or 404 if purged/none)',
      args: [{ name: 'jobId', required: true }],
      options: {
        output: { type: 'string', short: 'o', desc: 'Write CSV to a file', placeholder: '<file>' },
      },
      async run(ctx, parsed) {
        const jobId = parsed.args[0]!;
        let csv: string;
        try {
          csv = await ctx.client().downloadExceptions(jobId);
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) {
            throw new CliError(`no exception file for job ${jobId} (purged or none)`, EXIT.NOTFOUND);
          }
          throw e;
        }
        const out = optStr(parsed.options['output']);
        if (ctx.globals.json) return { jobId, csv };
        if (out) {
          writeFileSync(out, csv);
          return { jobId, out, bytes: csv.length };
        }
        ctx.io.stdout(csv.endsWith('\n') ? csv : csv + '\n');
        return undefined;
      },
    },
    {
      path: ['job', 'retry'],
      summary: 'Retry a job',
      args: [{ name: 'jobId', required: true }],
      async run(ctx, parsed) {
        return ctx.client().retryJob(parsed.args[0]!);
      },
    },
  ];
}

async function jobListParams(ctx: RunCtx, parsed: Parsed) {
  const params: { status?: string; carrierId?: string; periodYear?: number; periodMonth?: number } = {};
  const status = optStr(parsed.options['status']);
  if (status) params.status = status;
  const carrier = optStr(parsed.options['carrier']);
  if (carrier) params.carrierId = await resolveCarrier(ctx, carrier);
  const period = optStr(parsed.options['period']);
  if (period) {
    const p = parsePeriod(period);
    params.periodYear = p.periodYear;
    params.periodMonth = p.periodMonth;
  }
  return params;
}
