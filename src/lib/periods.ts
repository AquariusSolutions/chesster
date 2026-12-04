/**
 * Scoreboard periods. Shared verbatim with Cloud Functions (copied into
 * functions/src at build time), so the app and the server always agree on
 * which bucket a score lands in. Pure — no imports.
 *
 * Buckets are UTC: weeks are ISO weeks (Monday to Sunday), e.g. "2026-W49";
 * months "2026-12"; years "2026"; and a single "all" bucket for all time.
 */

export type Period = 'week' | 'month' | 'year' | 'all';

export const PERIODS: readonly Period[] = ['week', 'month', 'year', 'all'];

const pad = (n: number) => String(n).padStart(2, '0');
const DAY_MS = 24 * 60 * 60 * 1000;

/** ISO week-numbering year and week of a UTC instant. */
function isoWeek(at: number): { year: number; week: number } {
  const d = new Date(at);
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  // Move to the Thursday of this week: its year is the week's year.
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / DAY_MS + 1) / 7);
  return { year: day.getUTCFullYear(), week };
}

/** The bucket a moment falls in for one period. */
export function periodKey(period: Period, at: number): string {
  const d = new Date(at);
  switch (period) {
    case 'week': {
      const { year, week } = isoWeek(at);
      return `${year}-W${pad(week)}`;
    }
    case 'month':
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
    case 'year':
      return String(d.getUTCFullYear());
    case 'all':
      return 'all';
  }
}

/** Every bucket a moment counts toward, one per period. */
export function periodKeys(at: number): Record<Period, string> {
  return {
    week: periodKey('week', at),
    month: periodKey('month', at),
    year: periodKey('year', at),
    all: 'all',
  };
}

/** Human label for the period containing `at`, e.g. "Nov 30 – Dec 6". */
export function periodLabel(period: Period, at: number): string {
  const d = new Date(at);
  const fmt = (t: number, opts: Intl.DateTimeFormatOptions) =>
    new Date(t).toLocaleDateString(undefined, { timeZone: 'UTC', ...opts });
  switch (period) {
    case 'week': {
      const weekday = d.getUTCDay() || 7;
      const monday =
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - (weekday - 1) * DAY_MS;
      const sunday = monday + 6 * DAY_MS;
      const opts = { month: 'short', day: 'numeric' } as const;
      return `${fmt(monday, opts)} – ${fmt(sunday, opts)}`;
    }
    case 'month':
      return fmt(at, { month: 'long', year: 'numeric' });
    case 'year':
      return String(d.getUTCFullYear());
    case 'all':
      return 'Since the beginning';
  }
}
