/**
 * Team & audit commands (plan §6.7).
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { collectOffset } from '../lib/paginate.js';
import { confirmDestructive } from '../lib/confirm.js';
import { optStr, optBool, optNum } from '../util.js';

export function teamCommands(): Cmd[] {
  cover('listTeam', 'cs team list');
  cover('inviteTeammate', 'cs team invite');
  cover('removeTeammate', 'cs team remove');
  cover('listAudit', 'cs audit list');

  return [
    {
      path: ['team', 'list'],
      summary: 'List account team members',
      async run(ctx) {
        return (await ctx.client().listTeam()).data;
      },
    },
    {
      path: ['team', 'invite'],
      summary: 'Invite a teammate by email',
      args: [{ name: 'email', required: true }],
      async run(ctx, parsed) {
        return ctx.client().inviteTeammate(parsed.args[0]!);
      },
    },
    {
      path: ['team', 'remove'],
      summary: 'Remove a teammate (destructive)',
      args: [{ name: 'userId', required: true }],
      async run(ctx, parsed) {
        await confirmDestructive(ctx, `remove teammate ${parsed.args[0]}`);
        await ctx.client().removeTeammate(parsed.args[0]!);
        return { removed: parsed.args[0] };
      },
    },
    {
      path: ['audit', 'list'],
      summary: 'Read the account audit trail (newest first)',
      options: {
        action: { type: 'string', desc: 'Filter by dotted action (e.g. file.upload)', placeholder: '<a>' },
        limit: { type: 'string', desc: 'Page size', placeholder: '<n>' },
        offset: { type: 'string', desc: 'Offset', placeholder: '<n>' },
        all: { type: 'boolean', desc: 'Auto-paginate all pages' },
      },
      async run(ctx, parsed) {
        const action = optStr(parsed.options['action']);
        const base = action ? { action } : {};
        if (optBool(parsed.options['all'])) {
          const { items } = await collectOffset((p) => ctx.client().listAudit({ ...base, ...p }));
          return items;
        }
        const page = await ctx.client().listAudit({
          ...base,
          ...(optNum(parsed.options['limit']) !== undefined ? { limit: optNum(parsed.options['limit']) } : {}),
          ...(optNum(parsed.options['offset']) !== undefined ? { offset: optNum(parsed.options['offset']) } : {}),
        });
        return page.data;
      },
    },
  ];
}
