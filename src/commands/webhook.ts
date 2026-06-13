/**
 * Webhook commands (plan §6.10). The signing secret is shown ONCE on create.
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { confirmDestructive } from '../lib/confirm.js';
import { UsageError } from '../errors.js';
import { optStr, optList } from '../util.js';

const VALID_EVENTS = ['job.completed', 'job.failed'] as const;

export function webhookCommands(): Cmd[] {
  cover('listWebhooks', 'cs webhook list');
  cover('createWebhook', 'cs webhook create');
  cover('deleteWebhook', 'cs webhook delete');

  return [
    {
      path: ['webhook', 'list'],
      summary: 'List webhooks',
      async run(ctx) {
        return (await ctx.client().listWebhooks()).data;
      },
    },
    {
      path: ['webhook', 'create'],
      summary: 'Create a webhook (prints the signing secret once)',
      options: {
        url: { type: 'string', desc: 'Delivery URL (required)', placeholder: '<url>' },
        events: { type: 'string', desc: 'Comma list: job.completed,job.failed', placeholder: '<list>' },
      },
      async run(ctx, parsed) {
        const url = optStr(parsed.options['url']);
        if (!url) throw new UsageError('--url is required');
        const events = optList(parsed.options['events']);
        if (events.length === 0) throw new UsageError(`--events is required (${VALID_EVENTS.join(',')})`);
        for (const e of events) {
          if (!VALID_EVENTS.includes(e as (typeof VALID_EVENTS)[number])) {
            throw new UsageError(`invalid event: ${e} (allowed: ${VALID_EVENTS.join(', ')})`);
          }
        }
        const res = await ctx.client().createWebhook({
          url,
          events: events as ('job.completed' | 'job.failed')[],
        });
        ctx.log('the signing secret is shown once below and will not be retrievable again');
        return res;
      },
    },
    {
      path: ['webhook', 'delete'],
      summary: 'Delete a webhook (destructive)',
      args: [{ name: 'id', required: true }],
      async run(ctx, parsed) {
        await confirmDestructive(ctx, `delete webhook ${parsed.args[0]}`);
        await ctx.client().deleteWebhook(parsed.args[0]!);
        return { deleted: parsed.args[0] };
      },
    },
  ];
}
