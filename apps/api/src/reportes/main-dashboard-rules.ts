// Pure rules of the main dashboard indicators (UC-08 step 2, D46).
import { Prisma } from '../generated/prisma/client.js';
import {
  countsInTotal,
  type ReportExpense,
} from '../rendiciones/alert-resolution-rules.js';
import { savingsAgainst } from '../cotizaciones/quote-rules.js';
import { daysBetween } from '../solicitudes/travel-request-rules.js';
import type { AreaSpend } from './dto/main-dashboard.dto.js';

const AMOUNT_DECIMALS = 2;
const PERCENT = 100;
const ONE_DECIMAL = 10;
const REPORT_CURRENCY = 'ARS';

export interface SpendExpense extends ReportExpense {
  area: { id: number; name: string };
}

/** D44: the amount in pesos; a foreign receipt without exchange rate adds nothing. */
function pesos(expense: ReportExpense): Prisma.Decimal {
  if (expense.currency === REPORT_CURRENCY) {
    return expense.amount;
  }
  return expense.exchangeRate
    ? expense.amount.mul(expense.exchangeRate)
    : new Prisma.Decimal(0);
}

/** D46: spend is what approved reports count (D44), so a category filter can split it. */
export function totalSpend(expenses: ReportExpense[]): Prisma.Decimal {
  return expenses
    .filter(countsInTotal)
    .reduce(
      (total, expense) => total.add(pesos(expense)),
      new Prisma.Decimal(0),
    )
    .toDecimalPlaces(AMOUNT_DECIMALS);
}

/** UC-08 step 2: spend per area of the employee, largest first. */
export function spendByArea(expenses: SpendExpense[]): AreaSpend[] {
  const byArea = new Map<number, { name: string; expenses: SpendExpense[] }>();
  for (const expense of expenses) {
    const group = byArea.get(expense.area.id) ?? {
      name: expense.area.name,
      expenses: [],
    };
    group.expenses.push(expense);
    byArea.set(expense.area.id, group);
  }
  return [...byArea.entries()]
    .map(([areaId, group]) => ({
      areaId,
      areaName: group.name,
      total: totalSpend(group.expenses),
    }))
    .filter((area) => area.total.greaterThan(0))
    .sort((left, right) => right.total.comparedTo(left.total))
    .map((area) => ({
      areaId: area.areaId,
      areaName: area.areaName,
      amount: area.total.toFixed(AMOUNT_DECIMALS),
    }));
}

/** UC-08 step 2: change against the previous period; null when there is nothing to compare with. */
export function variationPercent(
  current: Prisma.Decimal,
  previous: Prisma.Decimal,
): number | null {
  if (previous.isZero()) {
    return null;
  }
  const percent = current.sub(previous).div(previous).mul(PERCENT);
  return percent.toDecimalPlaces(1).toNumber();
}

export interface SubmittedTrip {
  endDate: string;
  submittedOn: string;
}

/** D46: average days from the end of the trip to the report submission. */
export function averageReportDays(trips: SubmittedTrip[]): number | null {
  if (trips.length === 0) {
    return null;
  }
  const days = trips.reduce(
    (sum, trip) => sum + daysBetween(trip.endDate, trip.submittedOn),
    0,
  );
  return Math.round((days / trips.length) * ONE_DECIMAL) / ONE_DECIMAL;
}

export interface QuotedRequest {
  selectedAgencyAmount: Prisma.Decimal | null;
  externalAmounts: Prisma.Decimal[];
}

function lowest(amounts: Prisma.Decimal[]): Prisma.Decimal | null {
  return amounts.reduce<Prisma.Decimal | null>(
    (minimum, amount) =>
      minimum === null || amount.lessThan(minimum) ? amount : minimum,
    null,
  );
}

/** D46: savings of each chosen agency quote against its cheapest external reference (UC-03 step 10). */
export function agencySavings(requests: QuotedRequest[]): Prisma.Decimal {
  return requests.reduce((total, request) => {
    if (!request.selectedAgencyAmount) {
      return total;
    }
    const saving = savingsAgainst(
      request.selectedAgencyAmount,
      lowest(request.externalAmounts),
    );
    return saving ? total.add(saving) : total;
  }, new Prisma.Decimal(0));
}
