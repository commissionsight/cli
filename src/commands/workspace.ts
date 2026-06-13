/**
 * Workspace commands (plan §6.1). `create` is gated behind a capability check
 * (§0.1): SDK 2.2.0 has no createWorkspace, so it fails with the exact,
 * actionable message until a newer SDK ships the method — at which point it
 * lights up with no CLI change.
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { getWorkspaces } from '../lib/resolve.js';
import { upsertContext, loadConfig } from '../config/store.js';
import { CliError, UsageError, EXIT } from '../errors.js';

/** Exact capability-gap message from plan §0.1. */
const CREATE_UNAVAILABLE =
  'workspace create is unavailable: SDK method createWorkspace not found — upgrade @commissionsight/sdk or confirm POST /workspaces (see docs.commissionsight.com)';

interface CreatableClient {
  createWorkspace?: (name: string) => Promise<{ id: string; name: string; isDefault: boolean }>;
}

export function workspaceCommands(): Cmd[] {
  cover('listWorkspaces', 'cs workspace list');
  cover('createWorkspace', 'cs workspace create');
  return [
    {
      path: ['workspace', 'list'],
      summary: 'List workspaces for the account',
      async run(ctx) {
        const ws = await ctx.client().listWorkspaces();
        return { enabled: ws.enabled, workspaces: ws.workspaces };
      },
      render(data, ctx) {
        const d = data as {
          enabled: boolean;
          workspaces: { id: string; name: string; isDefault: boolean }[];
        };
        ctx.io.stdout(`multi-workspace: ${d.enabled ? 'enabled' : 'disabled'}\n`);
        for (const w of d.workspaces) {
          ctx.io.stdout(`  ${w.isDefault ? '*' : ' '} ${w.id}  ${w.name}\n`);
        }
      },
    },
    {
      path: ['workspace', 'create'],
      summary: 'Create a workspace (requires SDK createWorkspace; see §0.1)',
      args: [{ name: 'name', required: true }],
      async run(ctx, parsed) {
        const name = parsed.args[0]!;
        const client = ctx.client() as unknown as CreatableClient;
        if (typeof client.createWorkspace !== 'function') {
          throw new CliError(CREATE_UNAVAILABLE, EXIT.ERROR);
        }
        return client.createWorkspace(name);
      },
    },
    {
      path: ['workspace', 'use'],
      summary: 'Set the default workspace for the active context',
      args: [{ name: 'nameOrId', required: true }],
      async run(ctx, parsed) {
        const ref = parsed.args[0]!;
        const ws = await getWorkspaces(ctx);
        const lower = ref.toLowerCase();
        const match =
          ws.workspaces.find((w) => w.id === ref) ??
          ws.workspaces.find((w) => w.name.toLowerCase() === lower);
        if (!match) {
          throw new UsageError(
            `unknown workspace: ${ref}`,
            ws.workspaces.map((w) => `${w.name} → ${w.id}`),
          );
        }
        const contextName = ctx.globals.context || loadConfig(ctx.io).current;
        upsertContext(ctx.io, contextName, {
          defaultWorkspaceId: match.id,
          defaultWorkspaceName: match.name,
        });
        return {
          context: contextName,
          defaultWorkspaceId: match.id,
          defaultWorkspaceName: match.name,
        };
      },
    },
  ];
}
