/**
 * Resolve the CLI's own version (from package.json) and the installed SDK
 * version — both read from disk at runtime so they never drift from reality.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function cliVersion(): string {
  try {
    const url = new URL('../package.json', import.meta.url);
    const pkg = JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as { version: string };
    return pkg.version;
  } catch {
    return '0.0.0';
  }
}

export function sdkVersion(): string {
  // The SDK is ESM-only with an `exports` map that omits a CJS entry, so
  // `require.resolve` fails. Walk up from this module looking for the package's
  // installed package.json under node_modules instead.
  try {
    let dir = dirname(fileURLToPath(import.meta.url));
    for (let i = 0; i < 8; i++) {
      const p = join(dir, 'node_modules', '@commissionsight', 'sdk', 'package.json');
      if (existsSync(p)) {
        const j = JSON.parse(readFileSync(p, 'utf8')) as { version?: string };
        if (j.version) return j.version;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    /* ignore */
  }
  return 'unknown';
}
