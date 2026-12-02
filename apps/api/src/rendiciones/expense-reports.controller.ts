// HTTP endpoints of UC-04 (expense report): summary for the employee and Contaduría.
import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiForbiddenResponse, ApiNotFoundResponse } from '@nestjs/swagger';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { CurrentEmployee, Roles } from '../auth/decorators.js';
import { ExpenseReportSummary } from './dto/expense-report-summary.responses.js';
import { ExpenseReportSummaryService } from './expense-report-summary.service.js';

@Controller('expense-reports')
export class ExpenseReportsController {
  constructor(private readonly summaries: ExpenseReportSummaryService) {}

  // UC-04 steps 1-2 for the employee; step 6 for Contaduría.
  @Roles('empleado', 'contaduria')
  @ApiForbiddenResponse({ description: 'La rendición no es del empleado.' })
  @ApiNotFoundResponse({ description: 'La rendición no existe.' })
  @Get(':expenseReportId')
  findSummary(
    @CurrentEmployee() employee: AuthenticatedEmployee,
    @Param('expenseReportId', ParseIntPipe) expenseReportId: number,
  ): Promise<ExpenseReportSummary> {
    return this.summaries.findSummary(employee, expenseReportId);
  }
}
