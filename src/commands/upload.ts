/**
 * Upload (plan §6.3, the centerpiece): `cs upload <file>` → uploadFile, with
 * optional job wait + scored-results dump. The bulk `cs upload batch` lives in
 * batch.ts (Phase 5). Workspace is required when the account has multi-workspace
 * enabled and no default is set.
 */
import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Cmd, RunCtx, Parsed } from '../types.js';
import { cover } from './registry.js';
import { loadFile, sha8 } from '../lib/file.js';
import { resolveCarrierEntry, resolveWorkspace } from '../lib/resolve.js';
import { periodFromOptions, formatPeriod } from '../lib/period.js';
import { waitForJob } from '../lib/poll.js';
import { emitCSV, RESULT_ROW_COLUMNS } from '../output/csv.js';
import { loadConfig } from '../config/store.js';
import { UsageError, CliError, EXIT } from '../errors.js';
import { optStr, optBool, optNum } from '../util.js';

export const UPLOAD_OPTIONS = {
  carrier: { type: 'string', desc: 'Carrier id|slug|name (required)', placeholder: '<c>' },
  period: { type: 'string', desc: 'Statement period YYYY-MM', placeholder: '<YYYY-MM>' },
  year: { type: 'string', desc: 'Period year (with --month)', placeholder: '<n>' },
  month: { type: 'string', desc: 'Period month (with --year)', placeholder: '<n>' },
  workspace: { type: 'string', desc: 'Target workspace id|name', placeholder: '<w>' },
  replace: { type: 'boolean', desc: 'Replace an existing carrier+period atomically' },
  webhook: { type: 'string', desc: 'Webhook URL for job events', placeholder: '<url>' },
  'idempotency-key': { type: 'string', desc: 'Override the derived idempotency key', placeholder: '<k>' },
  wait: { type: 'boolean', desc: 'Poll the job to a terminal state' },
  timeout: { type: 'string', desc: 'Wait timeout seconds (default 300)', placeholder: '<s>' },
  interval: { type: 'string', desc: 'Poll interval seconds (default 2)', placeholder: '<s>' },
  results: { type: 'boolean', desc: 'Dump scored rows on completion (implies --wait)' },
  status: { type: 'string', desc: 'Filter results by status', choices: ['green', 'yellow', 'red'], placeholder: '<s>' },
  'owed-only': { type: 'boolean', desc: 'Only rows with commission owed' },
  chargeback: { type: 'boolean', desc: 'Only chargeback rows' },
  csv: { type: 'boolean', desc: 'Emit results as CSV (with --results)' },
  output: { type: 'string', short: 'o', desc: 'Write CSV to a file', placeholder: '<file>' },
} as const;

export function uploadCommands(): Cmd[] {
  cover('uploadFile', 'cs upload');
  cover('getJobResults', 'cs job results / cs upload --results');
  return [
    {
      path: ['upload'],
      summary: 'Upload a statement for a carrier + period',
      args: [{ name: 'file', required: true }],
      options: { ...UPLOAD_OPTIONS },
      run: runUpload,
    },
  ];
}

async function runUpload(ctx: RunCtx, parsed: Parsed): Promise<unknown> {
  const filePath = parsed.args[0]!;
  const o = parsed.options;

  const carrierRef = optStr(o['carrier']);
  if (!carrierRef) throw new UsageError('--carrier <id|slug|name> is required');

  const file = loadFile(filePath);
  const carrier = await resolveCarrierEntry(ctx, carrierRef);
  const period = periodFromOptions({
    period: optStr(o['period']),
    year: optNum(o['year']),
    month: optNum(o['month']),
  });
  const workspaceId = await resolveWorkspace(ctx, optStr(o['workspace']));

  const contextName = ctx.globals.context || loadConfig(ctx.io).current;
  const periodStr = formatPeriod(period.periodYear, period.periodMonth);
  const idempotencyKey =
    optStr(o['idempotency-key']) ??
    `${contextName}-${carrier.slug}-${periodStr}-${sha8(filePath)}`;

  const replace = optBool(o['replace']);
  const webhookUrl = optStr(o['webhook']);

  const res = await ctx.client().uploadFile({
    file,
    carrierId: carrier.id,
    periodYear: period.periodYear,
    periodMonth: period.periodMonth,
    idempotencyKey,
    ...(replace ? { replace: true } : {}),
    ...(webhookUrl ? { webhookUrl } : {}),
    ...(workspaceId ? { workspaceId } : {}),
  });
  ctx.log(`uploaded ${basename(filePath)} → job ${res.jobId} (${res.mode ?? res.status})`);

  const wantResults = optBool(o['results']);
  const wantWait = optBool(o['wait']) || wantResults;

  let job;
  if (wantWait) {
    const timeoutMs = (optNum(o['timeout']) ?? 300) * 1000;
    const intervalMs = (optNum(o['interval']) ?? 2) * 1000;
    job = await waitForJob(ctx.client(), res.jobId, {
      timeoutMs,
      intervalMs,
      onTick: (j) => ctx.log(`  job ${res.jobId}: ${j.status}`),
    });
    if (job.status === 'failed') {
      const hint = job.exceptionRowCount
        ? ` — ${job.exceptionRowCount} rejected row(s); see 'cs job exceptions ${res.jobId}'`
        : '';
      throw new CliError(`job failed: ${job.error ?? 'unknown error'}${hint}`, EXIT.ERROR);
    }
  }

  if (wantResults) {
    const results = await ctx.client().getJobResults(res.jobId, {
      ...(optStr(o['status']) ? { status: optStr(o['status']) } : {}),
      ...(optBool(o['owed-only']) ? { owedOnly: true } : {}),
      ...(optBool(o['chargeback']) ? { chargeback: true } : {}),
    });
    if (optBool(o['csv']) && !ctx.globals.json) {
      return emitCSV(
        ctx.io,
        results.data as unknown as Record<string, unknown>[],
        RESULT_ROW_COLUMNS,
        optStr(o['output']),
        (p, d) => writeFileSync(p, d),
      );
    }
    return { upload: res, period: results.period, count: results.data.length, results: results.data };
  }

  return { upload: res, ...(job ? { job } : {}) };
}
