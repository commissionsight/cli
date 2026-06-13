/**
 * Member & policy commands (plan §6.6).
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { resolveCarrier } from '../lib/resolve.js';
import { parsePeriod } from '../lib/period.js';
import { makePrinter } from '../output/print.js';
import { optStr } from '../util.js';
import type { Journey } from '@commissionsight/sdk';

export function memberCommands(): Cmd[] {
  cover('listMembers', 'cs member list');
  cover('getMember', 'cs member get');
  cover('getMemberTimeline', 'cs member timeline');
  cover('getMemberJourney', 'cs member journey');
  cover('getMemberLastSeen', 'cs member last-seen');
  cover('getPolicyJourney', 'cs policy journey');

  return [
    {
      path: ['member', 'list'],
      summary: 'List members (filter by carrier/status/period)',
      options: {
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
        status: { type: 'string', desc: 'Filter by status', choices: ['green', 'yellow', 'red'], placeholder: '<s>' },
        period: { type: 'string', desc: 'Filter by period YYYY-MM', placeholder: '<YYYY-MM>' },
      },
      async run(ctx, parsed) {
        const carrier = optStr(parsed.options['carrier']);
        const period = optStr(parsed.options['period']);
        const p = period ? parsePeriod(period) : undefined;
        const page = await ctx.client().listMembers({
          ...(carrier ? { carrierId: await resolveCarrier(ctx, carrier) } : {}),
          ...(optStr(parsed.options['status']) ? { status: optStr(parsed.options['status']) } : {}),
          ...(p ? { periodYear: p.periodYear, periodMonth: p.periodMonth } : {}),
        });
        return page.data;
      },
    },
    {
      path: ['member', 'get'],
      summary: 'Get a member by ref id',
      args: [{ name: 'memberRefId', required: true }],
      async run(ctx, parsed) {
        return ctx.client().getMember(parsed.args[0]!);
      },
    },
    {
      path: ['member', 'timeline'],
      summary: 'Period-by-period timeline for a member',
      args: [{ name: 'memberRefId', required: true }],
      async run(ctx, parsed) {
        return (await ctx.client().getMemberTimeline(parsed.args[0]!)).data;
      },
    },
    {
      path: ['member', 'journey'],
      summary: 'Full audit journey of a member',
      args: [{ name: 'memberRefId', required: true }],
      async run(ctx, parsed) {
        return ctx.client().getMemberJourney(parsed.args[0]!);
      },
      render: renderJourney,
    },
    {
      path: ['member', 'last-seen'],
      summary: 'Where/when a member was last seen',
      args: [{ name: 'memberRefId', required: true }],
      async run(ctx, parsed) {
        return ctx.client().getMemberLastSeen(parsed.args[0]!);
      },
    },
    {
      path: ['policy', 'journey'],
      summary: 'Full audit journey of a single policy',
      args: [{ name: 'policyRefId', required: true }],
      async run(ctx, parsed) {
        return ctx.client().getPolicyJourney(parsed.args[0]!);
      },
      render: renderJourney,
    },
  ];
}

function renderJourney(data: unknown, ctx: { io: import('../io.js').IO; globals: { color: boolean } }): void {
  const j = data as Journey;
  const p = makePrinter(ctx.io, ctx.globals.color);
  p.line(
    p.paint('bold', `${j.member.memberName ?? j.memberRefId}`) +
      `  ${j.firstPeriod ?? '?'} → ${j.latestPeriod ?? '?'}  (${j.periodCount} periods)`,
  );
  p.table(
    j.periods.map((per) => ({
      period: per.period,
      status: per.status ?? '—',
      present: per.present,
      commission: per.commissionAmount ?? '—',
      flags: per.flags.join('|'),
      file: per.file?.fileName ?? '—',
    })),
    ['period', 'status', 'present', 'commission', 'flags', 'file'],
  );
}
