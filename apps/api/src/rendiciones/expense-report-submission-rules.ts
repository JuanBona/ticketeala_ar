// Pure rules of UC-04 steps 3 to 5: when a report may be submitted.
import {
  ExpenseReportStatus,
  ExpenseVerificationStatus,
  VerificationDecision,
} from '../generated/prisma/enums.js';

/** UC-04 system precondition: only "borrador" or "observada" reports are submitted. */
export const SUBMITTABLE_STATUSES: ExpenseReportStatus[] = [
  ExpenseReportStatus.DRAFT,
  ExpenseReportStatus.OBSERVED,
];

export interface SubmissionExpense {
  id: number;
  active: boolean;
  verificationStatus: ExpenseVerificationStatus;
  verification: { decision: VerificationDecision } | null;
}

/** UC-04 4a: active expenses the engine left in "revision"; the employee must correct them first. */
export function expensesInReview(expenses: SubmissionExpense[]): number[] {
  return expenses
    .filter(
      (expense) =>
        expense.active &&
        expense.verification?.decision === VerificationDecision.REVIEW,
    )
    .map((expense) => expense.id);
}

/** UC-04 complementary precondition (UC-02): every active expense already went through the engine. */
export function expensesAwaitingVerification(
  expenses: SubmissionExpense[],
): number[] {
  return expenses
    .filter(
      (expense) =>
        expense.active &&
        expense.verificationStatus === ExpenseVerificationStatus.PENDING,
    )
    .map((expense) => expense.id);
}

/** UC-04 primary precondition: at least one active expense. */
export function hasActiveExpense(expenses: SubmissionExpense[]): boolean {
  return expenses.some((expense) => expense.active);
}
