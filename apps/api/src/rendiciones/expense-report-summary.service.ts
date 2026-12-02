// UC-04 steps 1 and 2: loads a report and checks who may see it.
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { AuthenticatedEmployee } from '../auth/authenticated-employee.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ExpenseReportSummary } from './dto/expense-report-summary.responses.js';
import {
  toExpenseReportSummary,
  type SummaryReport,
} from './expense-report-summary-rules.js';

const ACCOUNTANT_ROLE = 'contaduria';

const SUMMARY_SELECT = {
  id: true,
  status: true,
  submittedOn: true,
  remark: true,
  total: true,
  travelRequest: { select: { id: true, employeeNumber: true } },
  expenses: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      category: true,
      issuedOn: true,
      amount: true,
      currency: true,
      exchangeRate: true,
      active: true,
      verificationStatus: true,
      verification: { select: { decision: true, reviewOutcome: true } },
    },
  },
} satisfies Prisma.ExpenseReportSelect;

@Injectable()
export class ExpenseReportSummaryService {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-04 step 2: the owner employee or Contaduría (step 6) see the summary. */
  async findSummary(
    viewer: AuthenticatedEmployee,
    expenseReportId: number,
  ): Promise<ExpenseReportSummary> {
    const report = await this.findReport(expenseReportId);
    requireViewer(viewer, report);
    const allowance = await this.prisma.travelAllowance.findUnique({
      where: { travelRequestId: report.travelRequest.id },
      select: { advancedAmount: true },
    });
    return toExpenseReportSummary(
      report,
      allowance?.advancedAmount ?? new Prisma.Decimal(0),
    );
  }

  private async findReport(expenseReportId: number): Promise<SummaryReport> {
    const report = await this.prisma.expenseReport.findUnique({
      where: { id: expenseReportId },
      select: SUMMARY_SELECT,
    });
    if (!report) {
      throw new NotFoundException(`Rendición ${expenseReportId} inexistente`);
    }
    return report;
  }
}

/** Only the trip's employee or Contaduría; checked against the token, never the client. */
function requireViewer(
  viewer: AuthenticatedEmployee,
  report: SummaryReport,
): void {
  if (viewer.roles.includes(ACCOUNTANT_ROLE)) {
    return;
  }
  if (report.travelRequest.employeeNumber !== viewer.employeeNumber) {
    throw new ForbiddenException(
      `La rendición ${report.id} no es del empleado ${viewer.employeeNumber}`,
    );
  }
}
