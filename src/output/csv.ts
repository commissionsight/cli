/**
 * Deterministic, RFC-4180 CSV writer (plan §9.6). Column order is fixed per
 * known result type so exports are stable/diff-friendly. Arrays render
 * pipe-joined; nested objects are flattened with dotted keys.
 */

/** Canonical column orders for the exportable result types. */
export const RESULT_ROW_COLUMNS = [
  'memberRefId',
  'policyRefId',
  'status',
  'flags',
  'commissionAmount',
  'prevCommissionAmount',
  'commissionOwed',
  'comparedAgainstPeriod',
  'memberExternalId',
  'memberName',
  'email',
  'planName',
  'policyNumber',
  'premiumAmount',
] as const;

export const CHARGEBACK_COLUMNS = [
  'memberRefId',
  'policyRefId',
  'memberExternalId',
  'policyNumber',
  'planName',
  'chargebackAmount',
  'paidOut',
  'originalPayout.period',
  'originalPayout.amount',
  'originalPayout.fileName',
  'fullyReversed',
] as const;

export const ATTRITION_COLUMNS = [
  'period',
  'year',
  'month',
  'red',
  'memberCount',
  'attritionRate',
  'commissionAtRisk',
] as const;

export const CUMULATIVE_COLUMNS = [
  'period',
  'memberCount',
  'commissionOwed',
  'commissionAtRisk',
  'chargebackAmount',
  'chargebackCount',
  'owedEvaluated',
  'owedTotal',
  'owedCoverage',
  'red',
  'new',
  'reappeared',
] as const;

export const COMPARISON_COLUMNS = [
  'memberRefId',
  'status',
  'flags',
  'commissionAmount',
  'prevCommissionAmount',
  'comparedAgainstPeriod',
  'memberName',
  'memberExternalId',
  'policyNumber',
] as const;

function getPath(obj: Record<string, unknown>, path: string): unknown {
  if (!path.includes('.')) return obj[path];
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.join('|');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** RFC-4180 field quoting. */
function quote(field: string): string {
  if (/[",\r\n]/.test(field)) {
    return '"' + field.replace(/"/g, '""') + '"';
  }
  return field;
}

/**
 * Render rows to CSV text. When `columns` is omitted, the union of keys (in
 * first-seen order) is used.
 */
export function toCSV(rows: Record<string, unknown>[], columns?: readonly string[]): string {
  const cols = columns ?? unionKeys(rows);
  const lines: string[] = [];
  lines.push(cols.map((c) => quote(c)).join(','));
  for (const row of rows) {
    lines.push(cols.map((c) => quote(cell(getPath(row, c)))).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

/**
 * Emit CSV to a file (when `outPath` is set) or to stdout. Returns a short
 * status object for the command to surface. Keeps stdout CSV-only in --csv mode.
 */
export function emitCSV(
  io: { stdout(s: string): void },
  rows: Record<string, unknown>[],
  columns: readonly string[] | undefined,
  outPath: string | undefined,
  writeFile: (path: string, data: string) => void,
): { rows: number; out: string } {
  const csv = toCSV(rows, columns);
  if (outPath) {
    writeFile(outPath, csv);
    return { rows: rows.length, out: outPath };
  }
  io.stdout(csv);
  return { rows: rows.length, out: '(stdout)' };
}

function unionKeys(rows: Record<string, unknown>[]): string[] {
  const seen: string[] = [];
  const set = new Set<string>();
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!set.has(k)) {
        set.add(k);
        seen.push(k);
      }
    }
  }
  return seen;
}
