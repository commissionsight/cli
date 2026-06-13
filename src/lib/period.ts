/**
 * Period parsing/formatting (plan §9.2). The API splits periods into
 * `periodYear` + `periodMonth`; the CLI accepts `--period YYYY-MM` or the
 * `--year`/`--month` pair.
 */
import { UsageError } from '../errors.js';

export interface Period {
  periodYear: number;
  periodMonth: number;
}

export function parsePeriod(input: string): Period {
  const m = /^(\d{4})-(\d{1,2})$/.exec(input.trim());
  if (!m) throw new UsageError(`invalid --period: "${input}" (expected YYYY-MM, e.g. 2026-05)`);
  return validatePeriod(Number(m[1]), Number(m[2]), input);
}

export function validatePeriod(year: number, month: number, raw?: string): Period {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new UsageError(`invalid period month: ${month} (expected 1–12)`);
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new UsageError(`invalid period year: ${year}${raw ? ` (from "${raw}")` : ''}`);
  }
  return { periodYear: year, periodMonth: month };
}

/** Resolve a period from either --period or --year/--month. */
export function periodFromOptions(opts: {
  period?: string;
  year?: number;
  month?: number;
}): Period {
  if (opts.period) return parsePeriod(opts.period);
  if (opts.year !== undefined && opts.month !== undefined) {
    return validatePeriod(opts.year, opts.month);
  }
  throw new UsageError('a period is required: pass --period YYYY-MM (or --year and --month)');
}

export function formatPeriod(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

/** Infer a "YYYY-MM" period from a filename, or undefined if none is present. */
export function inferPeriodFromFilename(name: string): string | undefined {
  const m = /(\d{4})-(\d{2})/.exec(name);
  if (!m) return undefined;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return undefined;
  return `${m[1]}-${m[2]}`;
}
