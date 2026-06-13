import { describe, test, expect } from 'bun:test';
import {
  parsePeriod,
  periodFromOptions,
  formatPeriod,
  inferPeriodFromFilename,
} from '../src/lib/period.js';
import { UsageError } from '../src/errors.js';

describe('parsePeriod', () => {
  test('parses YYYY-MM', () => {
    expect(parsePeriod('2026-05')).toEqual({ periodYear: 2026, periodMonth: 5 });
  });
  test('accepts single-digit month', () => {
    expect(parsePeriod('2026-1')).toEqual({ periodYear: 2026, periodMonth: 1 });
  });
  test('rejects bad format', () => {
    expect(() => parsePeriod('2026/05')).toThrow(UsageError);
    expect(() => parsePeriod('May 2026')).toThrow(UsageError);
  });
  test('rejects month out of range', () => {
    expect(() => parsePeriod('2026-13')).toThrow(UsageError);
    expect(() => parsePeriod('2026-00')).toThrow(UsageError);
  });
  test('rejects insane year', () => {
    expect(() => parsePeriod('1800-05')).toThrow(UsageError);
  });
});

describe('periodFromOptions', () => {
  test('prefers --period', () => {
    expect(periodFromOptions({ period: '2026-05', year: 1999, month: 1 })).toEqual({
      periodYear: 2026,
      periodMonth: 5,
    });
  });
  test('falls back to year/month', () => {
    expect(periodFromOptions({ year: 2025, month: 12 })).toEqual({
      periodYear: 2025,
      periodMonth: 12,
    });
  });
  test('throws when nothing provided', () => {
    expect(() => periodFromOptions({})).toThrow(UsageError);
  });
});

describe('formatPeriod', () => {
  test('zero-pads', () => {
    expect(formatPeriod(2026, 5)).toBe('2026-05');
    expect(formatPeriod(2026, 11)).toBe('2026-11');
  });
});

describe('inferPeriodFromFilename', () => {
  test('finds an embedded period', () => {
    expect(inferPeriodFromFilename('aetna-2026-05.xlsx')).toBe('2026-05');
    expect(inferPeriodFromFilename('2026-12_uhc.csv')).toBe('2026-12');
  });
  test('returns undefined when absent or invalid', () => {
    expect(inferPeriodFromFilename('statement.xlsx')).toBeUndefined();
    expect(inferPeriodFromFilename('2026-99.csv')).toBeUndefined();
  });
});
