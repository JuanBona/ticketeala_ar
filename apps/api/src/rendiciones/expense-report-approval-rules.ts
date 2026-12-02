// Pure rules of Contaduría's side of UC-04 (steps 6 to 9, 7a, 8a): tray rows, RN13 and audit values.
import type { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseReportStatus,
  ReviewStatus,
} from '../generated/prisma/enums.js';
import type { SubmittedReportItem } from './dto/expense-report-review.dto.js';
import { STATUS_NAMES } from './expense-report.service.js';

const ISO_DATE_LENGTH = 10;
const AMOUNT_DECIMALS = 2;

export interface AlertCheckExpense {
  id: number;
  active: boolean;
  verification: { reviewStatus: ReviewStatus } | null;
}

/** RN13, 8a: active expenses whose alert Contaduría has not resolved yet (UC-05). */
export function pendingAlertExpenses(expenses: AlertCheckExpense[]): number[] {
  return expenses
    .filter(
      (expense) =>
        expense.active &&
        expense.verification?.reviewStatus === ReviewStatus.PENDING,
    )
    .map((expense) => expense.id);
}

export interface SubmittedReportRow {
  id: number;
  submittedOn: Date | null;
  total: Prisma.Decimal;
  travelRequest: {
    id: number;
    employee: { employeeNumber: number; fullName: string };
    destination: { city: string; country: string };
  };
  expenses: AlertCheckExpense[];
}

/** UC-04 step 6: what Contaduría sees of each submitted report in the tray. */
export function toSubmittedReportItem(
  row: SubmittedReportRow,
): SubmittedReportItem {
  const { travelRequest } = row;
  return {
    expenseReportId: row.id,
    travelRequestId: travelRequest.id,
    employeeNumber: travelRequest.employee.employeeNumber,
    employeeName: travelRequest.employee.fullName,
    destination: `${travelRequest.destination.city}, ${travelRequest.destination.country}`,
    submittedOn: row.submittedOn
      ? row.submittedOn.toISOString().slice(0, ISO_DATE_LENGTH)
      : '',
    total: row.total.toFixed(AMOUNT_DECIMALS),
    pendingAlerts: pendingAlertExpenses(row.expenses).length,
  };
}

export interface ReviewState {
  status: ExpenseReportStatus;
  total: Prisma.Decimal;
  remark: string | null;
}

/** RNF11: the part of the report the audit log records before and after a decision. */
export function reviewSnapshot(state: ReviewState): Prisma.InputJsonValue {
  return {
    estado: STATUS_NAMES[state.status],
    total: state.total.toFixed(AMOUNT_DECIMALS),
    observacion: state.remark,
  };
}
