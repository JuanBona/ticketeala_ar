// Pure rules that build the report summary of UC-04 step 2 from stored rows.
import { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseReportStatus,
  ExpenseVerificationStatus,
  type ExpenseCategory,
  type ReviewOutcome,
  type VerificationDecision,
} from '../generated/prisma/enums.js';
import {
  countsInTotal,
  reportTotal,
  type ReportExpense,
} from './alert-resolution-rules.js';
import type {
  ExpenseReportSummary,
  ReportExpenseItem,
  REVIEW_OUTCOME_NAMES,
} from './dto/expense-report-summary.responses.js';
import type { EXPENSE_TYPE_NAMES } from './dto/upload-receipt.request.js';
import { STATUS_NAMES } from './expense-report.service.js';
import {
  DECISION_NAME_BY_DECISION,
  STATUS_NAME_BY_STATUS,
} from './expense-status-rules.js';
import { EXPENSE_TYPE_BY_CATEGORY } from './verify-request-rules.js';

const ISO_DATE_LENGTH = 10;
const AMOUNT_DECIMALS = 2;

const REVIEW_OUTCOME_NAME: Record<
  ReviewOutcome,
  (typeof REVIEW_OUTCOME_NAMES)[number]
> = {
  ACCEPTED: 'aceptado',
  REJECTED: 'rechazado',
};

export interface SummaryExpense extends ReportExpense {
  id: number;
  category: ExpenseCategory | null;
  issuedOn: Date;
  verification: {
    decision: VerificationDecision;
    reviewOutcome: ReviewOutcome | null;
  } | null;
}

export interface SummaryReport {
  id: number;
  status: ExpenseReportStatus;
  submittedOn: Date | null;
  remark: string | null;
  total: Prisma.Decimal;
  travelRequest: { id: number; employeeNumber: number };
  expenses: SummaryExpense[];
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, ISO_DATE_LENGTH);
}

/** RN12: an approved report shows its frozen total; any other, the live D44 total. */
export function currentTotal(report: SummaryReport): Prisma.Decimal {
  if (report.status === ExpenseReportStatus.APPROVED) {
    return report.total;
  }
  return reportTotal(report.expenses);
}

/** UC-04 step 2: date and amount come from the engine, so they are hidden until it reads them (D25). */
export function toReportExpenseItem(
  expense: SummaryExpense,
): ReportExpenseItem {
  const verified =
    expense.verificationStatus === ExpenseVerificationStatus.VERIFIED;
  const outcome = expense.verification?.reviewOutcome;
  return {
    expenseId: expense.id,
    expenseType: expense.category
      ? (EXPENSE_TYPE_BY_CATEGORY[
          expense.category
        ] as (typeof EXPENSE_TYPE_NAMES)[number])
      : null,
    verificationStatus: STATUS_NAME_BY_STATUS[expense.verificationStatus],
    issuedOn: verified ? isoDate(expense.issuedOn) : null,
    amount: verified ? expense.amount.toFixed(AMOUNT_DECIMALS) : null,
    currency: expense.currency,
    decision: expense.verification
      ? DECISION_NAME_BY_DECISION[expense.verification.decision]
      : null,
    reviewOutcome: outcome ? REVIEW_OUTCOME_NAME[outcome] : null,
    countsInTotal: countsInTotal(expense),
  };
}

/** UC-04 step 2: expenses with their decision, total, advance and estimated balance. */
export function toExpenseReportSummary(
  report: SummaryReport,
  advancedAmount: Prisma.Decimal,
): ExpenseReportSummary {
  const total = currentTotal(report);
  return {
    expenseReportId: report.id,
    travelRequestId: report.travelRequest.id,
    employeeNumber: report.travelRequest.employeeNumber,
    status: STATUS_NAMES[report.status] as ExpenseReportSummary['status'],
    submittedOn: report.submittedOn ? isoDate(report.submittedOn) : null,
    remark: report.remark,
    total: total.toFixed(AMOUNT_DECIMALS),
    advancedAmount: advancedAmount.toFixed(AMOUNT_DECIMALS),
    estimatedBalance: advancedAmount.sub(total).toFixed(AMOUNT_DECIMALS),
    expenses: report.expenses.map(toReportExpenseItem),
  };
}
