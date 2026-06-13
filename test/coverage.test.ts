import { describe, test, expect } from 'bun:test';
import { CommissionSightClient } from '@commissionsight/sdk';
import { getCommandTable, SDK_COVERAGE } from '../src/commands/registry.js';

/**
 * Definition of done §14: every public SDK method must be reachable from exactly
 * one command. We enumerate the live SDK surface (top-level + admin.*) and
 * assert each appears in the command table's backing coverage map.
 */

// Methods intentionally out of scope (web-app-only Stripe flows, §1 / Appendix A)
// plus non-API helpers on the client.
const OUT_OF_SCOPE = new Set(['createSetupIntent', 'savePaymentMethod']);
const NON_API = new Set(['constructor', 'request', 'requestText', 'setToken']);

function topLevelMethods(): string[] {
  const proto = CommissionSightClient.prototype as unknown as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto).filter(
    (n) => typeof proto[n] === 'function' && !NON_API.has(n),
  );
}

function adminMethods(): string[] {
  const client = new CommissionSightClient({ baseUrl: 'https://example.test/v1' });
  const admin = (client as unknown as { admin: Record<string, unknown> }).admin;
  return Object.keys(admin).filter((k) => typeof admin[k] === 'function');
}

describe('SDK coverage matrix (§14)', () => {
  // Populate SDK_COVERAGE by building the table once.
  getCommandTable();

  test('every top-level SDK method is reachable (except documented out-of-scope)', () => {
    const missing: string[] = [];
    for (const m of topLevelMethods()) {
      if (OUT_OF_SCOPE.has(m)) continue;
      if (!(m in SDK_COVERAGE)) missing.push(m);
    }
    expect(missing).toEqual([]);
  });

  test('every admin.* method is reachable', () => {
    const missing: string[] = [];
    for (const m of adminMethods()) {
      if (!(`admin.${m}` in SDK_COVERAGE)) missing.push(`admin.${m}`);
    }
    expect(missing).toEqual([]);
  });

  test('out-of-scope methods are deliberately absent from coverage', () => {
    for (const m of OUT_OF_SCOPE) {
      expect(m in SDK_COVERAGE).toBe(false);
    }
  });

  test('every coverage entry points at a real command path', () => {
    const commands = new Set(getCommandTable().map((c) => c.path.join(' ')));
    const orphaned: string[] = [];
    for (const [method, command] of Object.entries(SDK_COVERAGE)) {
      // A coverage value may list multiple owning commands ("a / b"); check each.
      const ok = command
        .split('/')
        .map((s) => s.trim().replace(/^cs /, '').replace(/ --.*$/, ''))
        .some((c) => [...commands].some((cmd) => c.startsWith(cmd) || cmd.startsWith(c)));
      if (!ok) orphaned.push(`${method} → ${command}`);
    }
    expect(orphaned).toEqual([]);
  });
});
