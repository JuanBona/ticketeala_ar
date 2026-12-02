// UC-05 steps 5 to 7, 6a and 6b: Contaduría accepts, rejects or asks about a receipt in alert (D44).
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
import type { Prisma } from '../generated/prisma/client.js';
import {
  CorrectionOrigin,
  ExpenseReportStatus,
  ReviewOutcome,
  ReviewStatus,
  SignalResult,
  SignalReview,
  VerificationDecision,
} from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AlertDetailService } from './alert-detail.service.js';
import {
  correctionProblem,
  parseCorrection,
  reportTotal,
  SIGNAL_REVIEW_BY_NAME,
  signalReviewProblem,
  type ParsedCorrection,
} from './alert-resolution-rules.js';
import type { AlertDetailResponse } from './dto/alert-detail.responses.js';
import type {
  AcceptAlertRequest,
  CorrectionItem,
} from './dto/alert-resolution.requests.js';

type Transaction = Prisma.TransactionClient;

const PENDING_ALERT_INCLUDE = {
  expenseReport: { select: { id: true, status: true } },
  verification: {
    include: {
      signals: { include: { parameter: { select: { code: true } } } },
    },
  },
} satisfies Prisma.ExpenseInclude;

type PendingAlertExpense = Prisma.ExpenseGetPayload<{
  include: typeof PENDING_ALERT_INCLUDE;
}> & {
  verification: NonNullable<
    Prisma.ExpenseGetPayload<{
      include: typeof PENDING_ALERT_INCLUDE;
    }>['verification']
  >;
};

/** Who resolves and what they decided, written on the verification (D44). */
interface Resolution {
  reviewerEmployeeNumber: number;
  outcome: ReviewOutcome;
  rejectionReason: string | null;
}

/** The corrections of one expense and who made them. */
interface CorrectionBatch {
  expenseId: number;
  reviewerEmployeeNumber: number;
  corrections: ParsedCorrection[];
}

const PREVIOUS_REVIEW = { estado_revision: 'pendiente' };

@Injectable()
export class AlertResolutionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alertDetail: AlertDetailService,
  ) {}

  /** UC-05 steps 5 to 7 (RN15): each failed signal reviewed, corrections recorded, alert closed, total recalculated. */
  async accept(
    reviewerEmployeeNumber: number,
    expenseId: number,
    request: AcceptAlertRequest,
  ): Promise<AuditedChange<AlertDetailResponse>> {
    const expense = await this.findPendingAlert(expenseId);
    const corrections = parseCorrections(expense, request.corrections);
    checkSignalReviews(expense, request);
    await this.prisma.$transaction(async (transaction) => {
      await closeAlert(transaction, expense, {
        reviewerEmployeeNumber,
        outcome: ReviewOutcome.ACCEPTED,
        rejectionReason: null,
      });
      await reviewSignals(transaction, expense, request);
      await applyCorrections(transaction, {
        expenseId: expense.id,
        reviewerEmployeeNumber,
        corrections,
      });
      await recalculateTotal(transaction, expense.expenseReport.id);
    });
    return this.change(expense, acceptedReview(request, corrections));
  }

  /** UC-05 6a (RN16): the expense leaves the total, every failed signal is confirmed and the reason is kept. */
  async reject(
    reviewerEmployeeNumber: number,
    expenseId: number,
    reason: string,
  ): Promise<AuditedChange<AlertDetailResponse>> {
    const expense = await this.findPendingAlert(expenseId);
    await this.prisma.$transaction(async (transaction) => {
      await closeAlert(transaction, expense, {
        reviewerEmployeeNumber,
        outcome: ReviewOutcome.REJECTED,
        rejectionReason: reason,
      });
      await transaction.verificationSignal.updateMany({
        where: {
          verificationId: expense.verification.id,
          result: SignalResult.FAILURE,
        },
        data: { review: SignalReview.CONFIRMED },
      });
      await recalculateTotal(transaction, expense.expenseReport.id);
    });
    return this.change(expense, {
      estado_revision: 'resuelta',
      resultado_revision: 'rechazado',
      motivo_rechazo: reason,
    });
  }

  /** UC-05 6b: the alert stays pending and the report becomes "observada" with the request. */
  async requestInformation(
    expenseId: number,
    message: string,
  ): Promise<AuditedChange<AlertDetailResponse>> {
    const expense = await this.findPendingAlert(expenseId);
    await this.prisma.expenseReport.update({
      where: { id: expense.expenseReport.id },
      data: { status: ExpenseReportStatus.OBSERVED, remark: message },
    });
    return this.change(expense, {
      estado_revision: 'pendiente',
      estado_rendicion: 'observada',
      observacion: message,
    });
  }

  /** D08: only a pending alert of a report whose totals are not frozen can be resolved. */
  private async findPendingAlert(
    expenseId: number,
  ): Promise<PendingAlertExpense> {
    const expense = await this.prisma.expense.findUnique({
      where: { id: expenseId },
      include: PENDING_ALERT_INCLUDE,
    });
    const verification = expense?.verification;
    if (!expense || verification?.decision !== VerificationDecision.ALERT) {
      throw new NotFoundException(`El gasto ${expenseId} no está en alerta`);
    }
    if (verification.reviewStatus !== ReviewStatus.PENDING) {
      throw new ConflictException(
        `La alerta del gasto ${expenseId} ya fue resuelta`,
      );
    }
    if (expense.expenseReport.status === ExpenseReportStatus.APPROVED) {
      throw new ConflictException(
        `La rendición ${expense.expenseReport.id} está aprobada: sus totales están congelados`,
      );
    }
    return { ...expense, verification };
  }

  private async change(
    expense: PendingAlertExpense,
    newValue: Prisma.InputJsonValue,
  ): Promise<AuditedChange<AlertDetailResponse>> {
    return auditedChange({
      entityId: String(expense.verification.id),
      previousValue: PREVIOUS_REVIEW,
      newValue,
      response: await this.alertDetail.find(expense.id),
    });
  }
}

/** What registro_auditoria keeps of an acceptance: each signal verdict and each correction. */
function acceptedReview(
  request: AcceptAlertRequest,
  corrections: ParsedCorrection[],
): Prisma.InputJsonValue {
  return {
    estado_revision: 'resuelta',
    resultado_revision: 'aceptado',
    senales: request.signalReviews.map(({ code, review }) => ({
      code,
      review,
    })),
    correcciones: corrections.map(({ field, suggestedValue, finalValue }) => ({
      field,
      suggestedValue,
      finalValue,
    })),
  };
}

function failedCodes(expense: PendingAlertExpense): string[] {
  return expense.verification.signals
    .filter((signal) => signal.result === SignalResult.FAILURE)
    .map((signal) => signal.parameter.code);
}

function checkSignalReviews(
  expense: PendingAlertExpense,
  request: AcceptAlertRequest,
): void {
  const problem = signalReviewProblem(
    failedCodes(expense),
    request.signalReviews,
  );
  if (problem) {
    throw new UnprocessableEntityException(`Gasto ${expense.id}: ${problem}`);
  }
}

function parseCorrections(
  expense: PendingAlertExpense,
  corrections: CorrectionItem[],
): ParsedCorrection[] {
  const fields = corrections.map((correction) => correction.field);
  const repeated = fields.find(
    (field, index) => fields.indexOf(field) !== index,
  );
  if (repeated) {
    throw new UnprocessableEntityException(
      `Gasto ${expense.id}: el campo ${repeated} se corrige más de una vez`,
    );
  }
  return corrections.map((correction) => {
    const problem = correctionProblem(correction);
    if (problem) {
      throw new UnprocessableEntityException(`Gasto ${expense.id}: ${problem}`);
    }
    return parseCorrection(expense, correction);
  });
}

/** Claims the alert only while still pending, so two reviewers at once cannot both resolve it. */
async function closeAlert(
  transaction: Transaction,
  expense: PendingAlertExpense,
  resolution: Resolution,
): Promise<void> {
  const closed = await transaction.receiptVerification.updateMany({
    where: { id: expense.verification.id, reviewStatus: ReviewStatus.PENDING },
    data: {
      reviewStatus: ReviewStatus.RESOLVED,
      reviewOutcome: resolution.outcome,
      rejectionReason: resolution.rejectionReason,
      reviewerEmployeeNumber: resolution.reviewerEmployeeNumber,
      reviewedAt: new Date(),
    },
  });
  if (closed.count === 0) {
    throw new ConflictException(
      `La alerta del gasto ${expense.id} ya fue resuelta`,
    );
  }
}

async function reviewSignals(
  transaction: Transaction,
  expense: PendingAlertExpense,
  request: AcceptAlertRequest,
): Promise<void> {
  for (const signalReview of request.signalReviews) {
    await transaction.verificationSignal.updateMany({
      where: {
        verificationId: expense.verification.id,
        parameter: { code: signalReview.code },
      },
      data: { review: SIGNAL_REVIEW_BY_NAME[signalReview.review] },
    });
  }
}

/** UC-05 step 7: each correction changes the expense and is recorded with origin "contaduria". */
async function applyCorrections(
  transaction: Transaction,
  batch: CorrectionBatch,
): Promise<void> {
  for (const correction of batch.corrections) {
    await transaction.expense.update({
      where: { id: batch.expenseId },
      data: correction.update,
    });
  }
  await transaction.receiptCorrection.createMany({
    data: batch.corrections.map((correction) => ({
      expenseId: batch.expenseId,
      field: correction.field,
      suggestedValue: correction.suggestedValue,
      finalValue: correction.finalValue,
      origin: CorrectionOrigin.ACCOUNTING,
      employeeNumber: batch.reviewerEmployeeNumber,
    })),
  });
}

/** UC-05 step 7 (D44): the report total after the resolution, from all its expenses. */
async function recalculateTotal(
  transaction: Transaction,
  expenseReportId: number,
): Promise<void> {
  const expenses = await transaction.expense.findMany({
    where: { expenseReportId },
    select: {
      amount: true,
      currency: true,
      exchangeRate: true,
      active: true,
      verificationStatus: true,
      verification: { select: { reviewOutcome: true } },
    },
  });
  await transaction.expenseReport.update({
    where: { id: expenseReportId },
    data: { total: reportTotal(expenses) },
  });
}
