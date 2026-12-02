// Reads of the main dashboard (UC-08 step 2) over the transactional database, already cut and filtered (D46).
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseReportStatus,
  QuoteOrigin,
  TravelRequestStatus,
  VerificationDecision,
  type ExpenseCategory,
} from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  toDateRange,
  toInstantRange,
  type DashboardPeriod,
} from './dashboard-period.js';
import type { AreaScope } from './dashboard-scope.js';
import type {
  QuotedRequest,
  SpendExpense,
  SubmittedTrip,
} from './main-dashboard-rules.js';

const ISO_DATE_LENGTH = 10;

/** Filters already resolved: area scope (RN23), destination and expense category. */
export interface ResolvedFilters {
  areaScope: AreaScope;
  destinationId?: number;
  category?: ExpenseCategory;
}

function requestWhere(
  filters: ResolvedFilters,
): Prisma.TravelRequestWhereInput {
  return {
    destinationId: filters.destinationId,
    employee: filters.areaScope
      ? { areaId: { in: filters.areaScope } }
      : undefined,
  };
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, ISO_DATE_LENGTH);
}

@Injectable()
export class DashboardQueries {
  constructor(private readonly prisma: PrismaService) {}

  /** Areas the viewer manages (2a). */
  async managedAreaIds(employeeNumber: number): Promise<number[]> {
    const areas = await this.prisma.area.findMany({
      where: { managerEmployeeNumber: employeeNumber },
      select: { id: true },
    });
    return areas.map((area) => area.id);
  }

  /** D46: expenses of reports approved in the period, with the employee's area. */
  async spendExpenses(
    period: DashboardPeriod,
    filters: ResolvedFilters,
  ): Promise<SpendExpense[]> {
    const range = toInstantRange(period);
    const expenses = await this.prisma.expense.findMany({
      where: {
        category: filters.category,
        expenseReport: {
          status: ExpenseReportStatus.APPROVED,
          approvedAt: { gte: range.start, lt: range.end },
          travelRequest: requestWhere(filters),
        },
      },
      select: {
        amount: true,
        currency: true,
        exchangeRate: true,
        active: true,
        verificationStatus: true,
        verification: { select: { reviewOutcome: true } },
        expenseReport: {
          select: {
            travelRequest: { select: { employee: { select: { area: true } } } },
          },
        },
      },
    });
    return expenses.map(({ expenseReport, ...expense }) => ({
      ...expense,
      area: expenseReport.travelRequest.employee.area,
    }));
  }

  /** D46: approved requests in the period that went over the policy cap (UC-01 9a). */
  policyDeviations(
    period: DashboardPeriod,
    filters: ResolvedFilters,
  ): Promise<number> {
    const range = toInstantRange(period);
    return this.prisma.travelRequest.count({
      where: {
        ...requestWhere(filters),
        status: TravelRequestStatus.APPROVED,
        overCapJustification: { not: null },
        requestedAt: { gte: range.start, lt: range.end },
      },
    });
  }

  /** D46: active receipts the engine sent to alert in the period. */
  alerts(period: DashboardPeriod, filters: ResolvedFilters): Promise<number> {
    const range = toInstantRange(period);
    return this.prisma.receiptVerification.count({
      where: {
        decision: VerificationDecision.ALERT,
        verifiedAt: { gte: range.start, lt: range.end },
        expense: {
          active: true,
          category: filters.category,
          expenseReport: { travelRequest: requestWhere(filters) },
        },
      },
    });
  }

  /** D46: reports submitted in the period with the end date of their trip. */
  async submittedTrips(
    period: DashboardPeriod,
    filters: ResolvedFilters,
  ): Promise<SubmittedTrip[]> {
    const reports = await this.prisma.expenseReport.findMany({
      where: {
        submittedOn: toDateRange(period),
        travelRequest: requestWhere(filters),
      },
      select: {
        submittedOn: true,
        travelRequest: { select: { endDate: true } },
      },
    });
    return reports.flatMap((report) =>
      report.submittedOn
        ? [
            {
              endDate: isoDate(report.travelRequest.endDate),
              submittedOn: isoDate(report.submittedOn),
            },
          ]
        : [],
    );
  }

  /** D46: approved requests of the period with their chosen agency quote and external references. */
  async quotedRequests(
    period: DashboardPeriod,
    filters: ResolvedFilters,
  ): Promise<QuotedRequest[]> {
    const range = toInstantRange(period);
    const requests = await this.prisma.travelRequest.findMany({
      where: {
        ...requestWhere(filters),
        status: TravelRequestStatus.APPROVED,
        requestedAt: { gte: range.start, lt: range.end },
      },
      select: {
        quotes: { select: { origin: true, amount: true, selected: true } },
      },
    });
    return requests.map(({ quotes }) => ({
      selectedAgencyAmount:
        quotes.find(
          (quote) => quote.selected && quote.origin === QuoteOrigin.AGENCY,
        )?.amount ?? null,
      externalAmounts: quotes
        .filter((quote) => quote.origin === QuoteOrigin.EXTERNAL)
        .map((quote) => quote.amount),
    }));
  }
}
