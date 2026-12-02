// Query and response of GET /dashboards/main (UC-08 steps 2 to 4, 4a).
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { EXPENSE_TYPE_NAMES } from '../../rendiciones/dto/upload-receipt.request.js';

/** UC-08 step 3: period, area, destination or category. Every filter is optional. */
export class DashboardFilters {
  /** YYYY-MM-DD; defaults to the first day of the month of `to`. */
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  /** YYYY-MM-DD; defaults to yesterday and never goes past it (RN24, D46). */
  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  areaId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  destinationId?: number;

  @ApiPropertyOptional({ enum: EXPENSE_TYPE_NAMES })
  @IsOptional()
  @IsIn(EXPENSE_TYPE_NAMES)
  expenseType?: (typeof EXPENSE_TYPE_NAMES)[number];
}

export class AreaSpend {
  areaId: number;
  areaName: string;
  /** Pesos, 2 decimals. */
  amount: string;
}

export class MainDashboard {
  /** The period actually used, after defaults and the RN24 cut (YYYY-MM-DD). */
  from: string;
  to: string;
  /** UC-08 4a: false when nothing matches the filters; the filters are kept. */
  hasData: boolean;
  /** Pesos, 2 decimals: approved reports in the period (D46). */
  totalSpend: string;
  /** Same-length period right before. */
  previousTotalSpend: string;
  /** Percent with 1 decimal; null when the previous period spent nothing. */
  @ApiProperty({ nullable: true, type: Number })
  spendVariationPercent: number | null;
  spendByArea: AreaSpend[];
  /** Approved requests above the policy cap (UC-01 9a). */
  policyDeviations: number;
  /** Receipts the engine sent to alert. */
  alerts: number;
  /** Days from trip end to report submission, 1 decimal; null without submissions. */
  @ApiProperty({ nullable: true, type: Number })
  averageReportDays: number | null;
  /** Pesos, 2 decimals: cheapest external reference minus the chosen agency quote. */
  agencySavings: string;
}
