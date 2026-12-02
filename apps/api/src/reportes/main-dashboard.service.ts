// UC-08 steps 1 to 4 (2a, 4a): the main dashboard of the period for the viewer's scope.
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { CATEGORY_BY_EXPENSE_TYPE } from '../rendiciones/dto/upload-receipt.request.js';
import { todayInArgentina } from '../solicitudes/travel-request-rules.js';
import type {
  DashboardFilters,
  MainDashboard,
} from './dto/main-dashboard.dto.js';
import {
  isValidPeriod,
  previousPeriod,
  resolvePeriod,
  type DashboardPeriod,
} from './dashboard-period.js';
import { DashboardQueries, type ResolvedFilters } from './dashboard-queries.js';
import { DashboardScopeError, resolveAreaScope } from './dashboard-scope.js';
import {
  agencySavings,
  averageReportDays,
  spendByArea,
  totalSpend,
  variationPercent,
} from './main-dashboard-rules.js';

const AMOUNT_DECIMALS = 2;

@Injectable()
export class MainDashboardService {
  constructor(private readonly queries: DashboardQueries) {}

  /** UC-08 step 2 (RN23, RN24, D46): every indicator of the period, recalculated with the filters (step 4). */
  async build(
    viewer: AuthenticatedEmployee,
    requested: DashboardFilters,
  ): Promise<MainDashboard> {
    const filters = await this.resolveFilters(viewer, requested);
    const period = resolvePeriod(todayInArgentina(new Date()), requested);
    if (!isValidPeriod(period)) {
      throw new BadRequestException(
        `Período inválido: ${period.from} es posterior a ${period.to} (el tablero corta ayer, RN24)`,
      );
    }
    return this.indicators(period, filters);
  }

  private async indicators(
    period: DashboardPeriod,
    filters: ResolvedFilters,
  ): Promise<MainDashboard> {
    const [current, previous, deviations, alerts, trips, quoted] =
      await Promise.all([
        this.queries.spendExpenses(period, filters),
        this.queries.spendExpenses(previousPeriod(period), filters),
        this.queries.policyDeviations(period, filters),
        this.queries.alerts(period, filters),
        this.queries.submittedTrips(period, filters),
        this.queries.quotedRequests(period, filters),
      ]);
    const spend = totalSpend(current);
    const previousSpend = totalSpend(previous);
    return {
      ...period,
      hasData:
        !spend.isZero() || deviations > 0 || alerts > 0 || trips.length > 0,
      totalSpend: spend.toFixed(AMOUNT_DECIMALS),
      previousTotalSpend: previousSpend.toFixed(AMOUNT_DECIMALS),
      spendVariationPercent: variationPercent(spend, previousSpend),
      spendByArea: spendByArea(current),
      policyDeviations: deviations,
      alerts,
      averageReportDays: averageReportDays(trips),
      agencySavings: agencySavings(quoted).toFixed(AMOUNT_DECIMALS),
    };
  }

  private async resolveFilters(
    viewer: AuthenticatedEmployee,
    requested: DashboardFilters,
  ): Promise<ResolvedFilters> {
    const managedAreaIds = await this.queries.managedAreaIds(
      viewer.employeeNumber,
    );
    return {
      areaScope: scopeOrForbid(viewer, managedAreaIds, requested.areaId),
      destinationId: requested.destinationId,
      category: requested.expenseType
        ? CATEGORY_BY_EXPENSE_TYPE[requested.expenseType]
        : undefined,
    };
  }
}

function scopeOrForbid(
  viewer: AuthenticatedEmployee,
  managedAreaIds: number[],
  areaId?: number,
): ResolvedFilters['areaScope'] {
  try {
    return resolveAreaScope({ ...viewer, managedAreaIds }, areaId);
  } catch (error) {
    if (error instanceof DashboardScopeError) {
      throw new ForbiddenException(error.message);
    }
    throw error;
  }
}
