/**
 * Zero-dependency ANSI coloring. Color is enabled only when stdout is a TTY,
 * NO_COLOR is unset, and --no-color was not passed (decided in the router and
 * passed in as `enabled`).
 */
const CODES = {
  reset: 0,
  bold: 1,
  dim: 2,
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  gray: 90,
} as const;

export type ColorName = keyof typeof CODES;

export interface Painter {
  (name: ColorName, s: string): string;
  enabled: boolean;
}

export function makePainter(enabled: boolean): Painter {
  const paint = ((name: ColorName, s: string): string => {
    if (!enabled) return s;
    return `[${CODES[name]}m${s}[0m`;
  }) as Painter;
  paint.enabled = enabled;
  return paint;
}

/** Map a domain status word to a color. */
export function statusColor(status: string): ColorName {
  const s = status.toLowerCase();
  if (['green', 'completed', 'ok', 'active', 'success'].includes(s)) return 'green';
  if (['yellow', 'watch', 'processing', 'queued', 'pending'].includes(s)) return 'yellow';
  if (['red', 'alert', 'failed', 'suspended', 'error'].includes(s)) return 'red';
  return 'gray';
}
