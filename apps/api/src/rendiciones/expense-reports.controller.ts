// HTTP endpoints of UC-04 (expense report): summary and submission.
import { Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { CurrentEmployee, Roles } from '../auth/decorators.js';
import { ExpenseReportSummary } from './dto/expense-report-summary.responses.js';
import { ExpenseReportSubmissionService } from './expense-report-submission.service.js';
import { ExpenseReportSummaryService } from './expense-report-summary.service.js';

@Controller('expense-reports')
export class ExpenseReportsController {
  constructor(
    private readonly summaries: ExpenseReportSummaryService,
    private readonly submissions: ExpenseReportSubmissionService,
  ) {}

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

  // UC-04 steps 3 to 5: only the trip's employee submits.
  @Roles('empleado')
  @ApiForbiddenResponse({ description: 'La rendición no es del empleado.' })
  @ApiNotFoundResponse({ description: 'La rendición no existe.' })
  @ApiConflictResponse({
    description: 'La rendición no está en borrador ni observada.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Solicitud no aprobada, sin gastos, gastos verificándose o en revisión (4a).',
  })
  @Post(':expenseReportId/submission')
  submit(
    @CurrentEmployee() employee: AuthenticatedEmployee,
    @Param('expenseReportId', ParseIntPipe) expenseReportId: number,
  ): Promise<ExpenseReportSummary> {
    return this.submissions.submit(employee, expenseReportId);
  }
}
