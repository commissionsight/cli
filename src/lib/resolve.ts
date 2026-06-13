/**
 * Reference resolvers (plan §9.1). Carrier: id|slug|name → id. Workspace:
 * id|name → id, with the "workspace required when enabled" rule. Both cache
 * their list on the RunCtx so a batch resolves once.
 */
import type { RunCtx } from '../types.js';
import { UsageError, CliError, EXIT } from '../errors.js';
import { activeContext } from '../config/store.js';

interface Carrier {
  id: string;
  name: string;
  slug: string;
}

interface WorkspaceList {
  enabled: boolean;
  workspaces: { id: string; name: string; isDefault: boolean }[];
}

async function carriersCached(ctx: RunCtx): Promise<Carrier[]> {
  const hit = ctx.cache.get('carriers') as Carrier[] | undefined;
  if (hit) return hit;
  const page = await ctx.client().listCarriers();
  const list = page.data;
  ctx.cache.set('carriers', list);
  return list;
}

async function workspacesCached(ctx: RunCtx): Promise<WorkspaceList> {
  const hit = ctx.cache.get('workspaces') as WorkspaceList | undefined;
  if (hit) return hit;
  const ws = await ctx.client().listWorkspaces();
  ctx.cache.set('workspaces', ws);
  return ws;
}

/** Looks like an opaque server id rather than a slug/name. */
function looksLikeId(ref: string): boolean {
  return /_/.test(ref) && /^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9]{6,}$/.test(ref);
}

export async function resolveCarrierEntry(ctx: RunCtx, ref: string): Promise<Carrier> {
  const carriers = await carriersCached(ctx);
  const byId = carriers.find((c) => c.id === ref);
  if (byId) return byId;

  const lower = ref.toLowerCase();
  const bySlug = carriers.filter((c) => c.slug.toLowerCase() === lower);
  if (bySlug.length === 1) return bySlug[0]!;
  if (bySlug.length > 1) {
    throw new UsageError(
      `ambiguous carrier slug "${ref}"`,
      bySlug.map((c) => `${c.name} (${c.slug}) → ${c.id}`),
    );
  }
  const byName = carriers.filter((c) => c.name.toLowerCase() === lower);
  if (byName.length === 1) return byName[0]!;
  if (byName.length > 1) {
    throw new UsageError(
      `ambiguous carrier name "${ref}"`,
      byName.map((c) => `${c.name} (${c.slug}) → ${c.id}`),
    );
  }

  // Unknown but id-shaped → pass through and let the API validate.
  if (looksLikeId(ref)) return { id: ref, name: ref, slug: ref };
  throw new CliError(
    `carrier not found: ${ref} (known: ${carriers.map((c) => c.slug).join(', ') || 'none'})`,
    EXIT.NOTFOUND,
  );
}

export async function resolveCarrier(ctx: RunCtx, ref: string): Promise<string> {
  return (await resolveCarrierEntry(ctx, ref)).id;
}

/**
 * Resolve a workspace id (or undefined for single-workspace accounts).
 * When the account has multi-workspace enabled and no ref/default is set, this
 * fails with exit 6 and actionable guidance.
 */
export async function resolveWorkspace(ctx: RunCtx, ref?: string): Promise<string | undefined> {
  const ws = await workspacesCached(ctx);

  if (ref) {
    const byId = ws.workspaces.find((w) => w.id === ref);
    if (byId) return byId.id;
    const lower = ref.toLowerCase();
    const byName = ws.workspaces.filter((w) => w.name.toLowerCase() === lower);
    if (byName.length === 1) return byName[0]!.id;
    if (byName.length > 1) {
      throw new UsageError(
        `ambiguous workspace name "${ref}"`,
        byName.map((w) => `${w.name} → ${w.id}`),
      );
    }
    throw new CliError(`workspace not found: ${ref}`, EXIT.NOTFOUND);
  }

  if (!ws.enabled) return undefined; // single-workspace account — nothing to target

  // Multi-workspace enabled: fall back to the context default.
  const def = activeContext(ctx.io, ctx.globals.context).context?.defaultWorkspaceId;
  if (def) return def;
  throw new CliError(
    'workspace required (this account has multiple workspaces). Set one with `cs workspace use <name|id>` or pass --workspace',
    EXIT.VALIDATION,
  );
}

/** Expose the cached workspace metadata (used by `workspace list/use`). */
export async function getWorkspaces(ctx: RunCtx): Promise<WorkspaceList> {
  return workspacesCached(ctx);
}
