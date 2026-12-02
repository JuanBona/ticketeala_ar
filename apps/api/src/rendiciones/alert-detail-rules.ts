// Pure rules that turn a receipt in alert into the evidence Contaduría sees (UC-05 step 4).
import type { Expense, Prisma } from '../generated/prisma/client.js';
import type { ReviewStatus } from '../generated/prisma/enums.js';
import type {
  AlertDetailResponse,
  CaptureLocation,
  REVIEW_STATUS_NAMES,
  SimilarExpense,
} from './dto/alert-detail.responses.js';
import { toReadFields, toVerificationSummary } from './expense-status-rules.js';

export const ALERT_DETAIL_INCLUDE = {
  expenseReport: {
    select: {
      travelRequest: {
        select: {
          id: true,
          employee: { select: { employeeNumber: true, fullName: true } },
          destination: { select: { city: true, country: true } },
        },
      },
    },
  },
  verification: {
    include: {
      signals: { include: { parameter: { select: { code: true } } } },
      similarExpense: true,
    },
  },
} satisfies Prisma.ExpenseInclude;

export type AlertExpense = Prisma.ExpenseGetPayload<{
  include: typeof ALERT_DETAIL_INCLUDE;
}>;

/** An expense in alert always has its verification. */
export type VerifiedAlertExpense = AlertExpense & {
  verification: NonNullable<AlertExpense['verification']>;
};

/** Signed photo links, made by the image store before the pure mapping. */
export interface PhotoLinks {
  imageUrl: string | null;
  similarImageUrl: string | null;
}

const AMOUNT_DECIMALS = 2;

const REVIEW_STATUS_NAME: Record<
  ReviewStatus,
  (typeof REVIEW_STATUS_NAMES)[number]
> = {
  NOT_REQUIRED: 'sin_revision',
  PENDING: 'pendiente',
  RESOLVED: 'resuelta',
};

/** Ley 25.326: the location exists only if the employee consented; without both coordinates there is no map. */
export function toCaptureLocation(expense: Expense): CaptureLocation | null {
  if (expense.latitude === null || expense.longitude === null) {
    return null;
  }
  return {
    latitude: expense.latitude.toString(),
    longitude: expense.longitude.toString(),
    capturedAt: expense.capturedAt?.toISOString() ?? null,
  };
}

function toSimilarExpense(
  similar: Expense | null,
  imageUrl: string | null,
): SimilarExpense | null {
  if (!similar) {
    return null;
  }
  return {
    expenseId: similar.id,
    imageUrl,
    issuedOn: similar.issuedOn.toISOString().slice(0, 10),
    amount: similar.amount.toFixed(AMOUNT_DECIMALS),
    currency: similar.currency,
  };
}

/** UC-05 step 4: image, read fields, QR, each signal explained, the possible original and the capture place. */
export function toAlertDetail(
  expense: VerifiedAlertExpense,
  links: PhotoLinks,
): AlertDetailResponse {
  const travelRequest = expense.expenseReport.travelRequest;
  const verification = expense.verification;
  return {
    expenseId: expense.id,
    travelRequestId: travelRequest.id,
    employeeNumber: travelRequest.employee.employeeNumber,
    employeeName: travelRequest.employee.fullName,
    destination: `${travelRequest.destination.city}, ${travelRequest.destination.country}`,
    reviewStatus: REVIEW_STATUS_NAME[verification.reviewStatus],
    imageUrl: links.imageUrl,
    fields: toReadFields(expense),
    qr: (verification.qrData as Record<string, unknown> | null) ?? null,
    verification: toVerificationSummary(verification),
    capture: toCaptureLocation(expense),
    similarExpense: toSimilarExpense(
      verification.similarExpense,
      links.similarImageUrl,
    ),
  };
}
