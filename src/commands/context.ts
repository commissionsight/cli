/**
 * Context (multi-environment) commands (plan §4.4). A context bundles a base
 * URL + optional token + default workspace/carrier. `current` selects one.
 */
import type { Cmd } from '../types.js';
import { loadConfig, saveConfig, upsertContext } from '../config/store.js';
import { DEFAULT_BASE_URL, resolveExplicitToken } from '../context.js';
import { UsageError } from '../errors.js';
import { maskToken } from '../util.js';

export function contextCommands(): Cmd[] {
  return [
    {
      path: ['context', 'list'],
      summary: 'List configured contexts',
      async run(ctx) {
        const config = loadConfig(ctx.io);
        return Object.entries(config.contexts).map(([name, c]) => ({
          current: name === config.current,
          name,
          baseUrl: c.baseUrl || DEFAULT_BASE_URL,
          token: maskToken(c.token),
          workspace: c.defaultWorkspaceName ?? c.defaultWorkspaceId ?? null,
        }));
      },
    },
    {
      path: ['context', 'current'],
      summary: 'Print the active context name',
      async run(ctx) {
        return { current: loadConfig(ctx.io).current };
      },
    },
    {
      path: ['context', 'use'],
      summary: 'Switch the active context',
      args: [{ name: 'name', required: true }],
      async run(ctx, parsed) {
        const name = parsed.args[0]!;
        const config = loadConfig(ctx.io);
        if (!config.contexts[name]) {
          throw new UsageError(
            `unknown context: ${name}`,
            Object.keys(config.contexts).map((n) => `cs context use ${n}`),
          );
        }
        config.current = name;
        saveConfig(ctx.io, config);
        return { current: name };
      },
    },
    {
      path: ['context', 'add'],
      summary: 'Add a context (--base-url, optional token via --token-stdin)',
      args: [{ name: 'name', required: true }],
      async run(ctx, parsed) {
        const name = parsed.args[0]!;
        const baseUrl = ctx.globals.baseUrl ?? DEFAULT_BASE_URL;
        const token = resolveExplicitToken(ctx.globals, ctx.io);
        upsertContext(ctx.io, name, { baseUrl, ...(token ? { token } : {}) });
        return { name, baseUrl, token: maskToken(token) };
      },
    },
    {
      path: ['context', 'remove'],
      summary: 'Remove a context',
      args: [{ name: 'name', required: true }],
      async run(ctx, parsed) {
        const name = parsed.args[0]!;
        const config = loadConfig(ctx.io);
        if (!config.contexts[name]) throw new UsageError(`unknown context: ${name}`);
        delete config.contexts[name];
        if (config.current === name) {
          config.current = Object.keys(config.contexts)[0] ?? 'default';
        }
        saveConfig(ctx.io, config);
        return { removed: name, current: config.current };
      },
    },
  ];
}
