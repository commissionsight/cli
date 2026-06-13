/**
 * Human renderer: a minimal table + key/value printer (plan §9.6). Zero deps.
 * All output goes through the injected IO so tests can capture it.
 */
import type { IO } from '../io.js';
import { makePainter, statusColor, type Painter } from './color.js';

export interface Printer {
  paint: Painter;
  line(s?: string): void;
  kv(obj: Record<string, unknown>): void;
  table(rows: Record<string, unknown>[], columns?: string[]): void;
  raw(s: string): void;
}

export function makePrinter(io: IO, colorEnabled: boolean): Printer {
  const paint = makePainter(colorEnabled);
  const line = (s = '') => io.stdout(s + '\n');
  return {
    paint,
    line,
    raw: (s) => io.stdout(s),
    kv(obj) {
      const keys = Object.keys(obj);
      const width = keys.reduce((m, k) => Math.max(m, k.length), 0);
      for (const k of keys) {
        const label = paint('gray', k.padEnd(width));
        line(`${label}  ${fmtValue(obj[k], paint)}`);
      }
    },
    table(rows, columns) {
      if (rows.length === 0) {
        line(paint('dim', '(no rows)'));
        return;
      }
      const cols = columns ?? unionKeys(rows);
      const widths = cols.map((c) =>
        Math.max(
          c.length,
          ...rows.map((r) => plain(fmtValue(r[c], paint)).length),
        ),
      );
      const header = cols
        .map((c, i) => paint('bold', c.padEnd(widths[i] ?? c.length)))
        .join('  ');
      line(header);
      line(paint('dim', cols.map((_, i) => '─'.repeat(widths[i] ?? 1)).join('  ')));
      for (const r of rows) {
        line(
          cols
            .map((c, i) => {
              const cell = fmtValue(r[c], paint);
              return pad(cell, widths[i] ?? 0);
            })
            .join('  '),
        );
      }
    },
  };
}

function unionKeys(rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) seen.add(k);
  return [...seen];
}

function fmtValue(v: unknown, paint: Painter): string {
  if (v === null || v === undefined) return paint('dim', '—');
  if (typeof v === 'boolean') return v ? paint('green', 'yes') : paint('gray', 'no');
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  // Color known status words inline.
  if (['green', 'yellow', 'red', 'ok', 'watch', 'alert', 'completed', 'failed', 'queued', 'processing'].includes(s.toLowerCase())) {
    return paint(statusColor(s), s);
  }
  return s;
}

/** Strip ANSI codes to measure visible width. */
function plain(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\[[0-9;]*m/g, '');
}

/** Pad accounting for invisible ANSI sequences. */
function pad(s: string, width: number): string {
  const visible = plain(s).length;
  return s + ' '.repeat(Math.max(0, width - visible));
}
