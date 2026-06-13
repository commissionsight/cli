/** Small shared helpers. */

/** Mask a secret to a short suffix for display (e.g. `…a1b2`). Never logs the token. */
export function maskToken(token: string | undefined): string {
  if (!token) return '(none)';
  if (token.length <= 4) return '…' + token;
  return '…' + token.slice(-4);
}

/** Coerce a parsed option value to a string (last wins for repeated flags). */
export function optStr(v: string | boolean | string[] | undefined): string | undefined {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v[v.length - 1];
  return undefined;
}

/** Coerce a parsed option value to a boolean. */
export function optBool(v: string | boolean | string[] | undefined): boolean {
  return v === true;
}

/** Coerce a parsed option value to a number, or undefined. */
export function optNum(v: string | boolean | string[] | undefined): number | undefined {
  const s = optStr(v);
  if (s === undefined) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n)) return undefined;
  return n;
}

/** Collect a repeatable/comma-separated option into a string array. */
export function optList(v: string | boolean | string[] | undefined): string[] {
  if (Array.isArray(v)) return v.flatMap((x) => x.split(',')).map((s) => s.trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}
