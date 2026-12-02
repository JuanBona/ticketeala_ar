// Pure rules of Contaduría's resolution of an alert (UC-05 steps 5 to 7, 6a, RN15, D44).
import { Prisma, type Expense } from '../generated/prisma/client.js';
import {
  ExpenseVerificationStatus,
  ReviewOutcome,
  SignalReview,
} from '../generated/prisma/enums.js';

/** D44: the read fields Contaduría may correct; the CUIT is the supplier catalog key and stays. */
export const CORRECTABLE_FIELDS = [
  'issuedOn',
  'amount',
  'receiptType',
  'pointOfSale',
  'receiptNumber',
  'cae',
] as const;

export type CorrectableField = (typeof CORRECTABLE_FIELDS)[number];

export const SIGNAL_REVIEW_NAMES = ['confirmada', 'descartada'] as const;

export type SignalReviewName = (typeof SIGNAL_REVIEW_NAMES)[number];

export const SIGNAL_REVIEW_BY_NAME: Record<SignalReviewName, SignalReview> = {
  confirmada: SignalReview.CONFIRMED,
  descartada: SignalReview.DISMISSED,
};

export interface SignalReviewInput {
  code: string;
  review: SignalReviewName;
}

export interface CorrectionInput {
  field: CorrectableField;
  value: string;
}

/** A correction ready to store: the expense change and both values for CORRECCION_COMPROBANTE. */
export interface ParsedCorrection {
  field: CorrectableField;
  update: Prisma.ExpenseUpdateInput;
  suggestedValue: string | null;
  finalValue: string;
}

const AMOUNT_DECIMALS = 2;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;
const RECEIPT_TYPE_PATTERN = /^[1-9]\d{0,2}$/;
const POINT_OF_SALE_PATTERN = /^[1-9]\d{0,4}$/;
const RECEIPT_NUMBER_PATTERN = /^[1-9]\d{0,7}$/;
const CAE_PATTERN = /^\d{14}$/;

/** RN15: every failed signal gets exactly one review, and only failed signals are reviewed. */
export function signalReviewProblem(
  failedCodes: string[],
  reviews: SignalReviewInput[],
): string | null {
  const reviewedCodes = reviews.map((review) => review.code);
  const repeated = reviewedCodes.filter(
    (code, index) => reviewedCodes.indexOf(code) !== index,
  );
  if (repeated.length > 0) {
    return `Señales revisadas más de una vez: ${repeated.join(', ')}`;
  }
  const missing = failedCodes.filter((code) => !reviewedCodes.includes(code));
  if (missing.length > 0) {
    return `Faltan revisar las señales en falla: ${missing.join(', ')} (RN15)`;
  }
  const notFailed = reviewedCodes.filter((code) => !failedCodes.includes(code));
  if (notFailed.length > 0) {
    return `Solo se revisan señales en falla; no lo están: ${notFailed.join(', ')}`;
  }
  return null;
}

function isCalendarDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

const FORMAT_BY_FIELD: Record<
  CorrectableField,
  { isValid: (value: string) => boolean; expected: string }
> = {
  issuedOn: { isValid: isCalendarDate, expected: 'una fecha AAAA-MM-DD' },
  amount: {
    isValid: (value) => AMOUNT_PATTERN.test(value) && Number(value) > 0,
    expected: 'un monto mayor que cero con hasta 2 decimales',
  },
  receiptType: {
    isValid: (value) => RECEIPT_TYPE_PATTERN.test(value),
    expected: 'el código de ARCA del tipo de comprobante (D32)',
  },
  pointOfSale: {
    isValid: (value) => POINT_OF_SALE_PATTERN.test(value),
    expected: 'un punto de venta de hasta 5 dígitos',
  },
  receiptNumber: {
    isValid: (value) => RECEIPT_NUMBER_PATTERN.test(value),
    expected: 'un número de comprobante de hasta 8 dígitos',
  },
  cae: {
    isValid: (value) => CAE_PATTERN.test(value),
    expected: 'un CAE de 14 dígitos',
  },
};

/** The problem of one correction value, or null if it is well formed. */
export function correctionProblem(correction: CorrectionInput): string | null {
  const format = FORMAT_BY_FIELD[correction.field];
  if (format.isValid(correction.value)) {
    return null;
  }
  return `Corrección inválida de ${correction.field}: "${correction.value}" no es ${format.expected}`;
}

/** The value the receipt has now, as text, for `valor_sugerido`. */
export function currentValue(
  expense: Expense,
  field: CorrectableField,
): string | null {
  const readers: Record<CorrectableField, () => string | null> = {
    issuedOn: () => expense.issuedOn.toISOString().slice(0, 10),
    amount: () => expense.amount.toFixed(AMOUNT_DECIMALS),
    receiptType: () => expense.receiptType,
    pointOfSale: () => expense.pointOfSale?.toString() ?? null,
    receiptNumber: () => expense.receiptNumber?.toString() ?? null,
    cae: () => expense.cae,
  };
  return readers[field]();
}

function toExpenseUpdate(
  correction: CorrectionInput,
): Prisma.ExpenseUpdateInput {
  const value = correction.value;
  const updates: Record<CorrectableField, () => Prisma.ExpenseUpdateInput> = {
    issuedOn: () => ({ issuedOn: new Date(`${value}T00:00:00Z`) }),
    amount: () => ({ amount: new Prisma.Decimal(value) }),
    receiptType: () => ({ receiptType: value }),
    pointOfSale: () => ({ pointOfSale: Number(value) }),
    receiptNumber: () => ({ receiptNumber: BigInt(value) }),
    cae: () => ({ cae: value }),
  };
  return updates[correction.field]();
}

/** UC-05 step 7: a well-formed correction turned into the expense change and its record. */
export function parseCorrection(
  expense: Expense,
  correction: CorrectionInput,
): ParsedCorrection {
  return {
    field: correction.field,
    update: toExpenseUpdate(correction),
    suggestedValue: currentValue(expense, correction.field),
    finalValue: correction.value,
  };
}

/** What the total reads of each expense of the report. */
export interface ReportExpense {
  amount: Prisma.Decimal;
  currency: string;
  exchangeRate: Prisma.Decimal | null;
  active: boolean;
  verificationStatus: ExpenseVerificationStatus;
  verification: { reviewOutcome: ReviewOutcome | null } | null;
}

const REPORT_CURRENCY = 'ARS';

/** D44: whether an expense adds to the report total. */
export function countsInTotal(expense: ReportExpense): boolean {
  return (
    expense.active &&
    expense.verificationStatus === ExpenseVerificationStatus.VERIFIED &&
    expense.verification?.reviewOutcome !== ReviewOutcome.REJECTED
  );
}

/** D44: the amount in pesos, or null if a foreign receipt has no exchange rate. */
function amountInPesos(expense: ReportExpense): Prisma.Decimal | null {
  if (expense.currency === REPORT_CURRENCY) {
    return expense.amount;
  }
  return expense.exchangeRate ? expense.amount.mul(expense.exchangeRate) : null;
}

/** UC-05 step 7 (D44): active verified expenses not rejected by Contaduría, in pesos. */
export function reportTotal(expenses: ReportExpense[]): Prisma.Decimal {
  return expenses
    .filter(countsInTotal)
    .map(amountInPesos)
    .reduce<Prisma.Decimal>(
      (total, amount) => (amount ? total.add(amount) : total),
      new Prisma.Decimal(0),
    )
    .toDecimalPlaces(AMOUNT_DECIMALS);
}
