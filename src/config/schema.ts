/**
 * Config file schema (plan §4.2) + validation. One file holds many named
 * contexts (environments); `current` selects the active one.
 */
export interface Context {
  baseUrl: string;
  /** Omitted when the user relies on env/flags for the token. */
  token?: string;
  defaultWorkspaceId?: string;
  defaultWorkspaceName?: string;
  defaultCarrierId?: string;
}

export interface Config {
  version: 1;
  current: string;
  contexts: Record<string, Context>;
}

export const DEFAULT_CONTEXT_NAME = 'default';

export function emptyConfig(): Config {
  return { version: 1, current: DEFAULT_CONTEXT_NAME, contexts: {} };
}

/** Coerce unknown parsed JSON into a valid Config, dropping junk. */
export function validateConfig(raw: unknown): Config {
  if (!raw || typeof raw !== 'object') return emptyConfig();
  const r = raw as Record<string, unknown>;
  const contexts: Record<string, Context> = {};
  if (r['contexts'] && typeof r['contexts'] === 'object') {
    for (const [name, v] of Object.entries(r['contexts'] as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const c = v as Record<string, unknown>;
      contexts[name] = {
        baseUrl: typeof c['baseUrl'] === 'string' ? c['baseUrl'] : '',
        ...(typeof c['token'] === 'string' ? { token: c['token'] } : {}),
        ...(typeof c['defaultWorkspaceId'] === 'string'
          ? { defaultWorkspaceId: c['defaultWorkspaceId'] }
          : {}),
        ...(typeof c['defaultWorkspaceName'] === 'string'
          ? { defaultWorkspaceName: c['defaultWorkspaceName'] }
          : {}),
        ...(typeof c['defaultCarrierId'] === 'string'
          ? { defaultCarrierId: c['defaultCarrierId'] }
          : {}),
      };
    }
  }
  const current = typeof r['current'] === 'string' ? r['current'] : DEFAULT_CONTEXT_NAME;
  return { version: 1, current, contexts };
}
