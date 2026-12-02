// Pure rules that turn a stored expense into what the employee sees of its verification (UC-02 steps 4 to 9).
import {
  ExpenseVerificationStatus,
  type ReviewOutcome,
  SignalResult,
  type SignalReview,
  VerificationDecision,
} from '../generated/prisma/enums.js';
import type {
  DECISION_NAMES,
  ExpenseStatusResponse,
  ReadReceiptFields,
  SIGNAL_RESULT_NAMES,
  VerificationSummary,
} from './dto/expense-status.responses.js';
import type { VERIFICATION_STATUS_NAMES } from './dto/receipt-upload.responses.js';
import type { Expense } from '../generated/prisma/client.js';
import type { OwnedExpense } from './expense.service.js';

/** UC-02 4a: the engine does not say which check failed (D21 stores no detail), so the message covers both. */
export const IMAGE_REJECTED_MESSAGE =
  'La foto salió borrosa u oscura: sacá otra con buena luz y el comprobante entero.';

export const STATUS_NAME_BY_STATUS: Record<
  ExpenseVerificationStatus,
  (typeof VERIFICATION_STATUS_NAMES)[number]
> = {
  PENDING: 'pendiente',
  VERIFIED: 'verificado',
  IMAGE_REJECTED: 'imagen_rechazada',
  DUPLICATE_REJECTED: 'duplicado_rechazado',
  ERROR: 'error',
};

export const DECISION_NAME_BY_DECISION: Record<
  VerificationDecision,
  (typeof DECISION_NAMES)[number]
> = { ACCEPTED: 'aceptado', REVIEW: 'revision', ALERT: 'alerta' };

const REVIEW_OUTCOME_NAME: Record<ReviewOutcome, 'aceptado' | 'rechazado'> = {
  ACCEPTED: 'aceptado',
  REJECTED: 'rechazado',
};

const SIGNAL_REVIEW_NAME: Record<SignalReview, 'confirmada' | 'descartada'> = {
  CONFIRMED: 'confirmada',
  DISMISSED: 'descartada',
};

export const SIGNAL_RESULT_NAME_BY_RESULT: Record<
  SignalResult,
  (typeof SIGNAL_RESULT_NAMES)[number]
> = {
  OK: 'ok',
  WARNING: 'advertencia',
  FAILURE: 'falla',
  NOT_APPLICABLE: 'no_aplica',
};

/** UC-02 step 9, D25: read fields and verification exist only for "verificado". */
export function toExpenseStatus(
  expense: OwnedExpense,
  imageUrl: string | null,
): ExpenseStatusResponse {
  const verified =
    expense.verificationStatus === ExpenseVerificationStatus.VERIFIED;
  return {
    expenseId: expense.id,
    expenseReportId: expense.expenseReportId,
    verificationStatus: STATUS_NAME_BY_STATUS[expense.verificationStatus],
    imageAttempts: expense.imageAttempts,
    imageUrl,
    rejectionMessage:
      expense.verificationStatus === ExpenseVerificationStatus.IMAGE_REJECTED
        ? IMAGE_REJECTED_MESSAGE
        : null,
    fields: verified ? toReadFields(expense) : null,
    verification:
      verified && expense.verification
        ? toVerificationSummary(expense.verification)
        : null,
  };
}

/** UC-02 step 9 and UC-05 step 4: the fields read from the receipt. */
export function toReadFields(expense: Expense): ReadReceiptFields {
  return {
    // Date columns come back at UTC midnight, so the first 10 characters are the calendar date.
    issuedOn: expense.issuedOn.toISOString().slice(0, 10),
    amount: expense.amount.toFixed(2),
    currency: expense.currency,
    supplierCuit: expense.supplierCuit,
    receiptType: expense.receiptType,
    pointOfSale: expense.pointOfSale,
    // BigInt does not fit in JSON numbers; the receipt number travels as text.
    receiptNumber: expense.receiptNumber?.toString() ?? null,
    cae: expense.cae,
  };
}

/** UC-02 step 9 and UC-05 step 4: score, decision and each signal with its explanation. */
export function toVerificationSummary(
  verification: NonNullable<OwnedExpense['verification']>,
): VerificationSummary {
  return {
    parameterVersion: verification.parameterVersion,
    score: verification.score,
    decision: DECISION_NAME_BY_DECISION[verification.decision],
    reviewOutcome: verification.reviewOutcome
      ? REVIEW_OUTCOME_NAME[verification.reviewOutcome]
      : null,
    rejectionReason: verification.rejectionReason,
    signals: verification.signals
      .map((signal) => ({
        code: signal.parameter.code,
        result: SIGNAL_RESULT_NAME_BY_RESULT[signal.result],
        observedValue: signal.observedValue,
        penalty: signal.penalty,
        detail: signal.detail,
        review: signal.review ? SIGNAL_REVIEW_NAME[signal.review] : null,
      }))
      .sort((first, second) => first.code.localeCompare(second.code)),
  };
}
