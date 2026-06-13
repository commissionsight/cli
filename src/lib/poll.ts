/**
 * Job poller (plan §9.4). Polls getJob until a terminal state, surfacing each
 * tick to stderr. Throws TimeoutError (→ exit 124) past the deadline. `now`
 * and `sleep` are injectable so tests run without real time.
 */
import type { CommissionSightClient, JobSummary } from '@commissionsight/sdk';
import { TimeoutError } from '../errors.js';

export interface WaitOptions {
  timeoutMs: number;
  intervalMs: number;
  onTick?: (job: JobSummary) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const TERMINAL = new Set(['completed', 'failed']);

export async function waitForJob(
  client: CommissionSightClient,
  jobId: string,
  opts: WaitOptions,
): Promise<JobSummary> {
  const now = opts.now ?? (() => Date.now());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = now();

  for (;;) {
    const job = await client.getJob(jobId);
    opts.onTick?.(job);
    if (TERMINAL.has(job.status)) return job;
    if (now() - start >= opts.timeoutMs) {
      throw new TimeoutError(
        `timed out after ${Math.round(opts.timeoutMs / 1000)}s waiting for job ${jobId} (last status: ${job.status})`,
      );
    }
    await sleep(opts.intervalMs);
  }
}
