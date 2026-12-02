// UC-04 steps 3 to 5: the employee submits the report to Contaduría.
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseReportStatus,
  TravelRequestStatus,
} from '../generated/prisma/enums.js';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { todayInArgentina } from '../solicitudes/travel-request-rules.js';
import { reportTotal } from './alert-resolution-rules.js';
import type { ExpenseReportSummary } from './dto/expense-report-summary.responses.js';
import { STATUS_NAMES } from './expense-report.service.js';
import { ExpenseReportSummaryService } from './expense-report-summary.service.js';
import {
  expensesAwaitingVerification,
  expensesInReview,
  hasActiveExpense,
  SUBMITTABLE_STATUSES,
} from './expense-report-submission-rules.js';

const SUBMISSION_SELECT = {
  id: true,
  status: true,
  travelRequest: { select: { employeeNumber: true, status: true } },
  expenses: {
    select: {
      id: true,
      amount: true,
      currency: true,
      exchangeRate: true,
      active: true,
      verificationStatus: true,
      verification: { select: { decision: true, reviewOutcome: true } },
    },
  },
} satisfies Prisma.ExpenseReportSelect;

type SubmissionReport = Prisma.ExpenseReportGetPayload<{
  select: typeof SUBMISSION_SELECT;
}>;

@Injectable()
export class ExpenseReportSubmissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaries: ExpenseReportSummaryService,
  ) {}

  /** UC-04 steps 3 to 5 (4a, RN12): checks, then "presentada" with today's date and the total updated. */
  async submit(
    employee: AuthenticatedEmployee,
    expenseReportId: number,
  ): Promise<ExpenseReportSummary> {
    const report = await this.findOwned(
      employee.employeeNumber,
      expenseReportId,
    );
    requireSubmittable(report);
    await this.prisma.expenseReport.update({
      where: { id: report.id },
      data: {
        status: ExpenseReportStatus.SUBMITTED,
        submittedOn: new Date(`${todayInArgentina(new Date())}T00:00:00Z`),
        total: reportTotal(report.expenses),
      },
    });
    return this.summaries.findSummary(employee, report.id);
  }

  private async findOwned(
    employeeNumber: number,
    expenseReportId: number,
  ): Promise<SubmissionReport> {
    const report = await this.prisma.expenseReport.findUnique({
      where: { id: expenseReportId },
      select: SUBMISSION_SELECT,
    });
    if (!report) {
      throw new NotFoundException(`Rendición ${expenseReportId} inexistente`);
    }
    if (report.travelRequest.employeeNumber !== employeeNumber) {
      throw new ForbiddenException(
        `La rendición ${expenseReportId} no es del empleado ${employeeNumber}`,
      );
    }
    return report;
  }
}

/** UC-04 preconditions and step 4: status, approved request, expenses verified and none in review. */
function requireSubmittable(report: SubmissionReport): void {
  if (!SUBMITTABLE_STATUSES.includes(report.status)) {
    throw new ConflictException(
      `La rendición ${report.id} está ${STATUS_NAMES[report.status]}: solo se presenta en borrador u observada`,
    );
  }
  if (report.travelRequest.status !== TravelRequestStatus.APPROVED) {
    throw new UnprocessableEntityException(
      `La solicitud de la rendición ${report.id} no está aprobada`,
    );
  }
  if (!hasActiveExpense(report.expenses)) {
    throw new UnprocessableEntityException(
      `La rendición ${report.id} no tiene gastos para presentar`,
    );
  }
  requireNoPendingExpenses(report);
}

function requireNoPendingExpenses(report: SubmissionReport): void {
  const awaiting = expensesAwaitingVerification(report.expenses);
  if (awaiting.length > 0) {
    throw new UnprocessableEntityException(
      `Gastos ${awaiting.join(', ')} de la rendición ${report.id} todavía se están verificando`,
    );
  }
  const inReview = expensesInReview(report.expenses);
  if (inReview.length > 0) {
    throw new UnprocessableEntityException(
      `Gastos ${inReview.join(', ')} de la rendición ${report.id} están en revisión: corregilos volviendo a cargarlos`,
    );
  }
}
