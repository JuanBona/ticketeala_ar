// HTTP endpoints of UC-04 (expense report): summary, submission and Contaduría's decision.
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Audited, type AuditedChange } from '../auditoria/audited.decorator.js';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { CurrentEmployee, Roles } from '../auth/decorators.js';
import { ExpenseReportSummary } from './dto/expense-report-summary.responses.js';
import {
  ObserveReportRequest,
  SubmittedReportItem,
} from './dto/expense-report-review.dto.js';
import { ExpenseReportReviewService } from './expense-report-review.service.js';
import { ExpenseReportSubmissionService } from './expense-report-submission.service.js';
import { ExpenseReportSummaryService } from './expense-report-summary.service.js';

@Controller('expense-reports')
export class ExpenseReportsController {
  constructor(
    private readonly summaries: ExpenseReportSummaryService,
    private readonly submissions: ExpenseReportSubmissionService,
    private readonly reviews: ExpenseReportReviewService,
  ) {}

  // Declared before ':expenseReportId' so "submitted" is not read as an id. UC-04 step 6.
  @Roles('contaduria')
  @Get('submitted')
  listSubmitted(): Promise<SubmittedReportItem[]> {
    return this.reviews.listSubmitted();
  }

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

  // @Audited: the interceptor records status, total and remark before and after (RNF11).
  @Roles('contaduria')
  @Audited({ entity: 'rendicion', action: 'observar' })
  @ApiCreatedResponse({ type: ExpenseReportSummary })
  @ApiNotFoundResponse({ description: 'La rendición no existe.' })
  @ApiConflictResponse({ description: 'La rendición no está presentada.' })
  @Post(':expenseReportId/observation')
  observe(
    @CurrentEmployee() accountant: AuthenticatedEmployee,
    @Param('expenseReportId', ParseIntPipe) expenseReportId: number,
    @Body() request: ObserveReportRequest,
  ): Promise<AuditedChange<ExpenseReportSummary>> {
    return this.reviews.observe(accountant, expenseReportId, request.reason);
  }

  @Roles('contaduria')
  @Audited({ entity: 'rendicion', action: 'aprobar' })
  @ApiCreatedResponse({ type: ExpenseReportSummary })
  @ApiNotFoundResponse({ description: 'La rendición no existe.' })
  @ApiConflictResponse({ description: 'La rendición no está presentada.' })
  @ApiUnprocessableEntityResponse({
    description: 'Tiene alertas pendientes (RN13, 8a).',
  })
  @Post(':expenseReportId/approval')
  approve(
    @CurrentEmployee() accountant: AuthenticatedEmployee,
    @Param('expenseReportId', ParseIntPipe) expenseReportId: number,
  ): Promise<AuditedChange<ExpenseReportSummary>> {
    return this.reviews.approve(accountant, expenseReportId);
  }
}
