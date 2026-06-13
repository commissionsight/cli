/**
 * Destructive-op gate (plan §5): require --yes in non-interactive contexts;
 * prompt on a TTY. Commands call this before retract/purge/remove/delete.
 */
import { createInterface } from 'node:readline/promises';
import type { RunCtx } from '../types.js';
import { UsageError, CliError, EXIT } from '../errors.js';

export async function confirmDestructive(ctx: RunCtx, action: string): Promise<void> {
  if (ctx.globals.yes) return;
  if (!ctx.io.isTTY) {
    throw new UsageError(`refusing to ${action} without confirmation; re-run with --yes/-y`);
  }
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = (await rl.question(`About to ${action}. Continue? [y/N] `)).trim().toLowerCase();
    if (answer !== 'y' && answer !== 'yes') {
      throw new CliError('aborted by user', EXIT.ERROR);
    }
  } finally {
    rl.close();
  }
}
