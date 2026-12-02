// UC-04 steps 6 to 9, 7a and 8a: Contaduría lists submitted reports, observes or approves them.
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  auditedChange,
  type AuditedChange,
} from '../auditoria/audited.decorator.js';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ExpenseReportStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { reportTotal } from './alert-resolution-rules.js';
import type { ExpenseReportSummary } from './dto/expense-report-summary.responses.js';
import type { SubmittedReportItem } from './dto/expense-report-review.dto.js';
import {
  pendingAlertExpenses,
  reviewSnapshot,
  toSubmittedReportItem,
} from './expense-report-approval-rules.js';
import { STATUS_NAMES } from './expense-report.service.js';
import { ExpenseReportSummaryService } from './expense-report-summary.service.js';

const ALERT_CHECK_SELECT = {
  id: true,
  active: true,
  verification: { select: { reviewStatus: true } },
} satisfies Prisma.ExpenseSelect;

const REVIEW_SELECT = {
  id: true,
  status: true,
  total: true,
  remark: true,
  travelRequestId: true,
  expenses: {
    select: {
      ...ALERT_CHECK_SELECT,
      amount: true,
      currency: true,
      exchangeRate: true,
      verificationStatus: true,
      verification: { select: { reviewStatus: true, reviewOutcome: true } },
    },
  },
} satisfies Prisma.ExpenseReportSelect;

type ReviewReport = Prisma.ExpenseReportGetPayload<{
  select: typeof REVIEW_SELECT;
}>;

type ReviewChange = Promise<AuditedChange<ExpenseReportSummary>>;

@Injectable()
export class ExpenseReportReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaries: ExpenseReportSummaryService,
  ) {}

  /** UC-04 step 6 (D45): submitted reports, oldest submission first. */
  async listSubmitted(): Promise<SubmittedReportItem[]> {
    const rows = await this.prisma.expenseReport.findMany({
      where: { status: ExpenseReportStatus.SUBMITTED },
      orderBy: [{ submittedOn: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        submittedOn: true,
        total: true,
        travelRequest: {
          select: {
            id: true,
            employee: { select: { employeeNumber: true, fullName: true } },
            destination: { select: { city: true, country: true } },
          },
        },
        expenses: { select: ALERT_CHECK_SELECT },
      },
    });
    return rows.map(toSubmittedReportItem);
  }

  /** UC-04 7a: back to "observada" with the reason the employee reads. */
  async observe(
    accountant: AuthenticatedEmployee,
    expenseReportId: number,
    reason: string,
  ): ReviewChange {
    const report = await this.findSubmitted(expenseReportId);
    await this.prisma.expenseReport.update({
      where: { id: report.id },
      data: { status: ExpenseReportStatus.OBSERVED, remark: reason },
    });
    return this.auditedResult(accountant, report, {
      status: ExpenseReportStatus.OBSERVED,
      total: report.total,
      remark: reason,
    });
  }

  /** UC-04 steps 8 and 9 (RN12, RN13, RN14, D45): total frozen, allowance updated, approver recorded. */
  async approve(
    accountant: AuthenticatedEmployee,
    expenseReportId: number,
  ): ReviewChange {
    const report = await this.findSubmitted(expenseReportId);
    requireNoPendingAlerts(report);
    const total = reportTotal(report.expenses);
    await this.prisma.$transaction(async (transaction) => {
      await transaction.expenseReport.update({
        where: { id: report.id },
        data: {
          status: ExpenseReportStatus.APPROVED,
          total,
          approverEmployeeNumber: accountant.employeeNumber,
          approvedAt: new Date(),
        },
      });
      await transaction.travelAllowance.upsert({
        where: { travelRequestId: report.travelRequestId },
        update: { reportedAmount: total },
        create: {
          travelRequestId: report.travelRequestId,
          reportedAmount: total,
        },
      });
    });
    return this.auditedResult(accountant, report, {
      status: ExpenseReportStatus.APPROVED,
      total,
      remark: report.remark,
    });
  }

  private async findSubmitted(expenseReportId: number): Promise<ReviewReport> {
    const report = await this.prisma.expenseReport.findUnique({
      where: { id: expenseReportId },
      select: REVIEW_SELECT,
    });
    if (!report) {
      throw new NotFoundException(`Rendición ${expenseReportId} inexistente`);
    }
    if (report.status !== ExpenseReportStatus.SUBMITTED) {
      throw new ConflictException(
        `La rendición ${report.id} está ${STATUS_NAMES[report.status]}: Contaduría solo decide sobre presentadas`,
      );
    }
    return report;
  }

  private async auditedResult(
    accountant: AuthenticatedEmployee,
    before: ReviewReport,
    after: Parameters<typeof reviewSnapshot>[0],
  ): ReviewChange {
    return auditedChange({
      entityId: String(before.id),
      previousValue: reviewSnapshot(before),
      newValue: reviewSnapshot(after),
      response: await this.summaries.findSummary(accountant, before.id),
    });
  }
}

/** RN13, 8a: the report stays "presentada" until UC-05 resolves its alerts. */
function requireNoPendingAlerts(report: ReviewReport): void {
  const pending = pendingAlertExpenses(report.expenses);
  if (pending.length > 0) {
    throw new UnprocessableEntityException(
      `La rendición ${report.id} tiene alertas pendientes en los gastos ${pending.join(', ')}: resolvelas en la bandeja de alertas`,
    );
  }
}
