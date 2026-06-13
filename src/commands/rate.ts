/**
 * Expected-commission-rate commands (plan §6.9).
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { resolveCarrier } from '../lib/resolve.js';
import { confirmDestructive } from '../lib/confirm.js';
import { UsageError } from '../errors.js';
import { optStr } from '../util.js';

const RATE_TYPES = ['percent_of_premium', 'flat_per_member'] as const;

export function rateCommands(): Cmd[] {
  cover('listExpectedRates', 'cs rate list');
  cover('upsertExpectedRate', 'cs rate set');
  cover('deleteExpectedRate', 'cs rate delete');

  return [
    {
      path: ['rate', 'list'],
      summary: 'List expected commission rates',
      options: {
        carrier: { type: 'string', desc: 'Filter by carrier', placeholder: '<c>' },
      },
      async run(ctx, parsed) {
        const carrier = optStr(parsed.options['carrier']);
        const res = await ctx.client().listExpectedRates(carrier ? await resolveCarrier(ctx, carrier) : undefined);
        return res.data;
      },
    },
    {
      path: ['rate', 'set'],
      summary: 'Upsert a contracted rate (prints rescoredPeriods)',
      options: {
        carrier: { type: 'string', desc: 'Carrier (required)', placeholder: '<c>' },
        plan: { type: 'string', desc: 'Plan code (omit for carrier-wide)', placeholder: '<code>' },
        type: { type: 'string', desc: 'Rate type', choices: RATE_TYPES, placeholder: '<t>' },
        value: { type: 'string', desc: 'Fraction (percent) or dollars (flat)', placeholder: '<n>' },
      },
      async run(ctx, parsed) {
        const carrier = optStr(parsed.options['carrier']);
        const type = optStr(parsed.options['type']) as (typeof RATE_TYPES)[number] | undefined;
        const valueStr = optStr(parsed.options['value']);
        if (!carrier) throw new UsageError('--carrier is required');
        if (!type) throw new UsageError(`--type is required (${RATE_TYPES.join(' | ')})`);
        if (valueStr === undefined) throw new UsageError('--value is required');
        const rateValue = Number(valueStr);
        if (!Number.isFinite(rateValue)) throw new UsageError(`invalid --value: ${valueStr}`);
        if (type === 'percent_of_premium' && rateValue > 1) {
          ctx.log(`warning: --value ${rateValue} looks like a percentage; expected a fraction (e.g. 0.20 for 20%)`);
        }
        const plan = optStr(parsed.options['plan']);
        return ctx.client().upsertExpectedRate({
          carrierId: await resolveCarrier(ctx, carrier),
          ...(plan ? { planCode: plan } : {}),
          rateType: type,
          rateValue,
        });
      },
    },
    {
      path: ['rate', 'delete'],
      summary: 'Delete an expected rate (destructive)',
      args: [{ name: 'id', required: true }],
      async run(ctx, parsed) {
        await confirmDestructive(ctx, `delete expected rate ${parsed.args[0]}`);
        await ctx.client().deleteExpectedRate(parsed.args[0]!);
        return { deleted: parsed.args[0] };
      },
    },
  ];
}
