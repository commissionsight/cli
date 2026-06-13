/**
 * `cs upload batch <target>` (plan §6.3) — bulk, idempotent, resumable uploader.
 * Target is a directory, a glob, or a manifest (JSON/CSV). Writes an optional
 * JSON report and respects the --json envelope for the aggregate summary.
 */
import { writeFileSync } from 'node:fs';
import type { Cmd } from '../types.js';
import { runBatch, type BatchOptions } from '../lib/batch.js';
import { CliError, EXIT } from '../errors.js';
import { optStr, optBool, optNum } from '../util.js';

export function batchCommands(): Cmd[] {
  return [
    {
      path: ['upload', 'batch'],
      summary: 'Bulk-upload statements from a directory, glob, or manifest',
      args: [{ name: 'target', required: false }],
      options: {
        manifest: { type: 'string', desc: 'Manifest file (JSON/CSV) of uploads', placeholder: '<file>' },
        pattern: { type: 'string', desc: 'Discovery regex with <carrier>/<period> groups', placeholder: '<re>' },
        concurrency: { type: 'string', desc: 'Parallel uploads (default 3)', placeholder: '<n>' },
        workspace: { type: 'string', desc: 'Target workspace for all rows', placeholder: '<w>' },
        replace: { type: 'boolean', desc: 'Replace existing carrier+period' },
        wait: { type: 'boolean', desc: 'Poll each job to a terminal state' },
        'dry-run': { type: 'boolean', desc: 'Plan only; upload nothing' },
        'continue-on-error': { type: 'boolean', desc: 'Keep going past failures' },
        strict: { type: 'boolean', desc: 'Fail if any file does not match discovery' },
        report: { type: 'string', desc: 'Write the full outcome array to JSON', placeholder: '<out.json>' },
        timeout: { type: 'string', desc: 'Per-job wait timeout seconds (default 300)', placeholder: '<s>' },
        interval: { type: 'string', desc: 'Poll interval seconds (default 2)', placeholder: '<s>' },
      },
      async run(ctx, parsed) {
        const o = parsed.options;
        const opts: BatchOptions = {
          target: parsed.args[0] ?? '',
          ...(optStr(o['manifest']) ? { manifest: optStr(o['manifest']) } : {}),
          ...(optStr(o['pattern']) ? { pattern: optStr(o['pattern']) } : {}),
          ...(optNum(o['concurrency']) !== undefined ? { concurrency: optNum(o['concurrency']) } : {}),
          ...(optStr(o['workspace']) ? { workspace: optStr(o['workspace']) } : {}),
          replace: optBool(o['replace']),
          wait: optBool(o['wait']),
          dryRun: optBool(o['dry-run']),
          continueOnError: optBool(o['continue-on-error']),
          strict: optBool(o['strict']),
          timeoutMs: (optNum(o['timeout']) ?? 300) * 1000,
          intervalMs: (optNum(o['interval']) ?? 2) * 1000,
        };

        const summary = await runBatch(ctx, opts);

        const reportPath = optStr(o['report']);
        if (reportPath) {
          writeFileSync(reportPath, JSON.stringify(summary, null, 2) + '\n');
          ctx.log(`report written to ${reportPath}`);
        }

        // Non-zero exit when anything failed (unless continuing past errors).
        if (summary.failed > 0 && !opts.continueOnError) {
          ctx.log(`${summary.failed} upload(s) failed`);
          throw new CliError(
            `batch completed with ${summary.failed} failure(s)`,
            EXIT.ERROR,
          );
        }
        return summary;
      },
      render(data, ctx) {
        const s = data as import('../lib/batch.js').BatchSummary;
        ctx.io.stdout(
          `total ${s.total}  uploaded ${s.uploaded}  replaced ${s.replaced}  skipped ${s.skipped}  failed ${s.failed}` +
            (s.unmatched ? `  unmatched ${s.unmatched}` : '') +
            (s.planned ? `  planned ${s.planned}` : '') +
            '\n',
        );
      },
    },
  ];
}
