/**
 * Read/write the config file (plan §4.2). Directory created 0700, file 0600.
 * On write we re-assert perms and warn (to stderr) if they had been loosened.
 * All paths flow through the injected IO so tests sandbox to a temp dir.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, statSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join } from 'node:path';
import type { IO } from '../io.js';
import { type Config, type Context, emptyConfig, validateConfig, DEFAULT_CONTEXT_NAME } from './schema.js';

export function configFilePath(io: IO): string {
  if (io.configPath) return io.configPath;
  const base = io.env['XDG_CONFIG_HOME'] || join(homedir(), '.config');
  return join(base, 'commissionsight', 'config.json');
}

export function loadConfig(io: IO): Config {
  const path = configFilePath(io);
  if (!existsSync(path)) return emptyConfig();
  try {
    return validateConfig(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return emptyConfig();
  }
}

const isPosix = platform() !== 'win32';

export function saveConfig(io: IO, config: Config): void {
  const path = configFilePath(io);
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  // Warn if an existing file had looser-than-0600 perms (POSIX only).
  if (isPosix && existsSync(path)) {
    try {
      const mode = statSync(path).mode & 0o777;
      if (mode & 0o077) {
        io.stderr(`warning: ${path} had loose permissions (${mode.toString(8)}); tightening to 600\n`);
      }
    } catch {
      /* ignore */
    }
  }

  writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  if (isPosix) {
    try {
      chmodSync(dir, 0o700);
      chmodSync(path, 0o600);
    } catch {
      /* best effort */
    }
  }
}

/** The active context name (CLI --context flag wins, else config.current). */
export function activeContextName(io: IO, config: Config, override?: string): string {
  return override || config.current || DEFAULT_CONTEXT_NAME;
}

/** Get (name, context) for the active context, or null if it doesn't exist. */
export function activeContext(
  io: IO,
  override?: string,
): { name: string; context: Context | undefined; config: Config } {
  const config = loadConfig(io);
  const name = activeContextName(io, config, override);
  return { name, context: config.contexts[name], config };
}

/** Mutate + persist a context by name, creating it if absent. */
export function upsertContext(
  io: IO,
  name: string,
  patch: Partial<Context>,
  opts: { setCurrent?: boolean } = {},
): Config {
  const config = loadConfig(io);
  const existing = config.contexts[name] ?? { baseUrl: '' };
  config.contexts[name] = { ...existing, ...patch };
  if (opts.setCurrent) config.current = name;
  saveConfig(io, config);
  return config;
}
