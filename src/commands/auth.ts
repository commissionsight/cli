/**
 * Auth commands (plan §4.3): login (store + verify), status, logout, and the
 * admin-only `token issue`. Tokens are stored in the config file (0600) and
 * never printed except as a masked suffix.
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import {
  resolveExplicitToken,
  resolveBaseUrl,
  resolveToken,
  clientFor,
} from '../context.js';
import { upsertContext, loadConfig, saveConfig, activeContextName } from '../config/store.js';
import { DEFAULT_CONTEXT_NAME } from '../config/schema.js';
import { UsageError } from '../errors.js';
import { maskToken, optStr } from '../util.js';

export function authCommands(): Cmd[] {
  cover('admin.issueToken', 'cs auth token issue');
  return [
    {
      path: ['auth', 'login'],
      summary: 'Store an API token in a context and verify it via me()',
      options: {
        // token sources + base-url + context are global flags.
      },
      async run(ctx) {
        const { globals, io } = ctx;
        const token = resolveExplicitToken(globals, io);
        if (!token) {
          throw new UsageError(
            'no token provided. pass --token-stdin, --token-file <f>, --token <t>, or set COMMISSIONSIGHT_TOKEN',
          );
        }
        if (globals.token && io.isTTY) {
          io.stderr('warning: --token is visible in shell history; prefer --token-stdin\n');
        }
        const name = globals.context || DEFAULT_CONTEXT_NAME;
        const baseUrl = resolveBaseUrl(globals, io);
        upsertContext(io, name, { baseUrl, token }, { setCurrent: true });

        // Verify against the API with the captured token (avoids re-reading stdin).
        const me = await clientFor(baseUrl, token, io).me();
        ctx.log(`logged in to context "${name}" (${baseUrl})`);
        return {
          context: name,
          baseUrl,
          token: maskToken(token),
          accountId: me.accountId,
          name: me.name,
          status: me.status,
        };
      },
    },
    {
      path: ['auth', 'status'],
      summary: 'Verify the resolved token via me() and show account + context',
      async run(ctx) {
        const { globals, io } = ctx;
        const token = resolveToken(globals, io);
        const baseUrl = resolveBaseUrl(globals, io);
        const config = loadConfig(io);
        const name = activeContextName(io, config, globals.context);
        const me = await ctx.client().me();
        return {
          context: name,
          baseUrl,
          token: maskToken(token),
          accountId: me.accountId,
          name: me.name,
          status: me.status,
        };
      },
    },
    {
      path: ['auth', 'logout'],
      summary: 'Remove the stored token from a context (keep the context)',
      options: {
        all: { type: 'boolean', desc: 'Remove the token from every context' },
      },
      async run(ctx, parsed) {
        const { globals, io } = ctx;
        const config = loadConfig(io);
        if (parsed.options['all'] === true) {
          let cleared = 0;
          for (const c of Object.values(config.contexts)) {
            if (c.token) {
              delete c.token;
              cleared++;
            }
          }
          saveConfig(io, config);
          return { cleared };
        }
        const name = activeContextName(io, config, globals.context);
        const target = config.contexts[name];
        if (!target) throw new UsageError(`unknown context: ${name}`);
        const had = Boolean(target.token);
        delete target.token;
        saveConfig(io, config);
        return { context: name, cleared: had ? 1 : 0 };
      },
    },
    {
      path: ['auth', 'token', 'issue'],
      summary: 'Admin-only: issue an API token for an account (printed once)',
      args: [{ name: 'accountId', required: true }],
      options: {
        label: { type: 'string', desc: 'Human label for the token', placeholder: '<l>' },
      },
      async run(ctx, parsed) {
        const accountId = parsed.args[0]!;
        const label = optStr(parsed.options['label']);
        const res = await ctx.client().admin.issueToken(accountId, label);
        ctx.log('this token is shown once and is not stored — copy it now');
        return res;
      },
    },
  ];
}
