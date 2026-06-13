/**
 * The command table — the single source of truth consumed by the router,
 * `--help`, and `cs schema`. Each phase appends its command modules here.
 */
import type { Cmd } from '../types.js';
import { metaCommands } from './meta.js';
import { sessionCommands } from './session.js';
import { authCommands } from './auth.js';
import { contextCommands } from './context.js';
import { workspaceCommands } from './workspace.js';
import { carrierCommands } from './carrier.js';
import { uploadCommands } from './upload.js';
import { batchCommands } from './batch.js';
import { fileCommands } from './file.js';
import { jobCommands } from './job.js';
import { memberCommands } from './member.js';
import { teamCommands } from './team.js';
import { reportCommands } from './report.js';
import { rateCommands } from './rate.js';
import { webhookCommands } from './webhook.js';
import { billingCommands } from './billing.js';
import { adminCommands } from './admin.js';
import { completionCommands } from './completion.js';

let TABLE: Cmd[] | null = null;

export function getCommandTable(): Cmd[] {
  if (!TABLE) {
    const table: Cmd[] = [];
    table.push(...metaCommands(() => getCommandTable()));
    table.push(...sessionCommands());
    table.push(...authCommands());
    table.push(...contextCommands());
    table.push(...workspaceCommands());
    table.push(...carrierCommands());
    table.push(...uploadCommands());
    table.push(...batchCommands());
    table.push(...fileCommands());
    table.push(...jobCommands());
    table.push(...memberCommands());
    table.push(...teamCommands());
    table.push(...reportCommands());
    table.push(...rateCommands());
    table.push(...webhookCommands());
    table.push(...billingCommands());
    table.push(...adminCommands());
    table.push(...completionCommands(() => getCommandTable()));
    TABLE = table;
  }
  return TABLE;
}

/**
 * The backing map of SDK method name → owning command path(s). Used by `cs
 * schema` consumers and, crucially, by the coverage test (plan §14) that
 * asserts every public SDK method is reachable. Populated as commands land.
 */
export const SDK_COVERAGE: Record<string, string> = {};

/** Register a command's backing SDK method(s) for the coverage matrix. */
export function cover(methods: string | string[], command: string): void {
  for (const m of Array.isArray(methods) ? methods : [methods]) {
    SDK_COVERAGE[m] = command;
  }
}
