/**
 * Billing commands (plan §6.11). Payment-method / setup-intent are web-app-only
 * Stripe flows (non-goal §1) and intentionally not exposed here.
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { makePrinter } from '../output/print.js';
import type { BillingDetails, BillingPreview } from '@commissionsight/sdk';
import { optStr } from '../util.js';

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function billingCommands(): Cmd[] {
  cover('getBilling', 'cs billing get');
  cover('updateBilling', 'cs billing update');
  cover('billingPreview', 'cs billing preview');

  return [
    {
      path: ['billing', 'get'],
      summary: 'Get the billing profile',
      async run(ctx) {
        return ctx.client().getBilling();
      },
    },
    {
      path: ['billing', 'preview'],
      summary: 'Preview the upcoming invoice (amounts in USD)',
      async run(ctx) {
        return ctx.client().billingPreview();
      },
      render(data, ctx) {
        const b = data as BillingPreview;
        const p = makePrinter(ctx.io, ctx.globals.color);
        p.kv({
          period: b.period ?? '—',
          members: b.members,
          pricePerMember: usd(b.pricePerMemberCents),
          amount: usd(b.amountCents),
          method: b.method,
          fee: usd(b.feeCents),
          total: usd(b.totalCents),
          achSavings: usd(b.achSavingsCents),
          dueDate: b.dueDate ?? '—',
        });
      },
    },
    {
      path: ['billing', 'update'],
      summary: 'Update billing contact/address details',
      options: {
        'contact-name': { type: 'string', desc: 'Contact name', placeholder: '<name>' },
        company: { type: 'string', desc: 'Company name', placeholder: '<name>' },
        email: { type: 'string', desc: 'Billing email', placeholder: '<email>' },
        phone: { type: 'string', desc: 'Phone', placeholder: '<phone>' },
        'address-line1': { type: 'string', desc: 'Address line 1', placeholder: '<addr>' },
        'address-line2': { type: 'string', desc: 'Address line 2', placeholder: '<addr>' },
        city: { type: 'string', desc: 'City', placeholder: '<city>' },
        state: { type: 'string', desc: 'State', placeholder: '<state>' },
        'postal-code': { type: 'string', desc: 'Postal code', placeholder: '<zip>' },
        country: { type: 'string', desc: 'Country', placeholder: '<country>' },
      },
      async run(ctx, parsed) {
        const o = parsed.options;
        const body: BillingDetails = {
          ...set('contactName', optStr(o['contact-name'])),
          ...set('companyName', optStr(o['company'])),
          ...set('email', optStr(o['email'])),
          ...set('phone', optStr(o['phone'])),
          ...set('addressLine1', optStr(o['address-line1'])),
          ...set('addressLine2', optStr(o['address-line2'])),
          ...set('city', optStr(o['city'])),
          ...set('state', optStr(o['state'])),
          ...set('postalCode', optStr(o['postal-code'])),
          ...set('country', optStr(o['country'])),
        };
        return ctx.client().updateBilling(body);
      },
    },
  ];
}

function set<K extends string>(key: K, value: string | undefined): Record<K, string> | Record<string, never> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, string>);
}
