/**
 * Session/service commands: `cs whoami` (me) and `cs health` (no auth).
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';

export function sessionCommands(): Cmd[] {
  cover('me', 'cs whoami');
  cover('health', 'cs health');
  return [
    {
      path: ['whoami'],
      summary: 'Show the account behind the current token',
      async run(ctx) {
        return ctx.client().me();
      },
    },
    {
      path: ['health'],
      summary: 'Liveness probe (no auth required)',
      async run(ctx) {
        return ctx.client().health();
      },
    },
  ];
}
