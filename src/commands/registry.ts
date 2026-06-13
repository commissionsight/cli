/**
 * The command table — the single source of truth consumed by the router,
 * `--help`, and `cs schema`. Each phase appends its command modules here.
 */
import type { Cmd } from '../types.js';
import { metaCommands } from './meta.js';
import { sessionCommands } from './session.js';
import { authCommands } from './auth.js';
import { contextCommands } from './context.js';

let TABLE: Cmd[] | null = null;

export function getCommandTable(): Cmd[] {
  if (!TABLE) {
    const table: Cmd[] = [];
    table.push(...metaCommands(() => getCommandTable()));
    table.push(...sessionCommands());
    table.push(...authCommands());
    table.push(...contextCommands());
    // Later phases append: workspace, carrier, upload, file, job, member,
    // policy, team, audit, report, rate, webhook, billing, admin, completion.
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
