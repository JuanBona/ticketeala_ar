// Pure rules of the dashboard period (UC-08 step 3, RN24, D46): defaults, the daily cut and the previous period.
import { daysBetween } from '../solicitudes/travel-request-rules.js';

/** Argentina has no daylight saving: its day always starts at 03:00 UTC. */
const ARGENTINA_UTC_OFFSET = '-03:00';
const MONTH_PREFIX_LENGTH = 7;
const ISO_DATE_LENGTH = 10;

export interface DashboardPeriod {
  from: string;
  to: string;
}

/** Instants that cover a period of Argentine dates, for timestamptz columns: [start, end). */
export interface InstantRange {
  start: Date;
  end: Date;
}

export function addDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, ISO_DATE_LENGTH);
}

/** RN24: analytical dashboards cut at the end of yesterday; `to` never goes past it. */
export function resolvePeriod(
  today: string,
  requested: Partial<DashboardPeriod>,
): DashboardPeriod {
  const yesterday = addDays(today, -1);
  const to =
    requested.to && requested.to < yesterday ? requested.to : yesterday;
  const from = requested.from ?? `${to.slice(0, MONTH_PREFIX_LENGTH)}-01`;
  return { from, to };
}

/** UC-08 step 3: a period must not end before it starts. */
export function isValidPeriod(period: DashboardPeriod): boolean {
  return period.from <= period.to;
}

/** UC-08 step 2: the same number of days right before the period. */
export function previousPeriod(period: DashboardPeriod): DashboardPeriod {
  const length = daysBetween(period.from, period.to) + 1;
  return {
    from: addDays(period.from, -length),
    to: addDays(period.from, -1),
  };
}

export function toInstantRange(period: DashboardPeriod): InstantRange {
  return {
    start: new Date(`${period.from}T00:00:00${ARGENTINA_UTC_OFFSET}`),
    end: new Date(`${addDays(period.to, 1)}T00:00:00${ARGENTINA_UTC_OFFSET}`),
  };
}

/** Date columns (no time) of the period, both ends included. */
export function toDateRange(period: DashboardPeriod): { gte: Date; lte: Date } {
  return {
    gte: new Date(`${period.from}T00:00:00Z`),
    lte: new Date(`${period.to}T00:00:00Z`),
  };
}
