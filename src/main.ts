/**
 * Process entrypoint. `bin/cs.mjs` imports `run` and passes argv. This is the
 * only place that calls process.exit; commands and the router never do.
 */
import { run as routerRun } from './router.js';

export async function run(argv: string[]): Promise<void> {
  let code: number;
  try {
    code = await routerRun(argv);
  } catch (err) {
    // Last-resort guard; the router normally handles all errors.
    process.stderr.write(`fatal: ${err instanceof Error ? err.message : String(err)}\n`);
    code = 1;
  }
  process.exit(code);
}
