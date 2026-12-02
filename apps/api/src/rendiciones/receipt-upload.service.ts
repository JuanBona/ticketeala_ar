// UC-02 steps 1 to 4 and 4a (API side): checks the request, stores the photo, creates or restarts the expense and queues it.
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Expense } from '../generated/prisma/client.js';
import {
  ExpenseVerificationStatus,
  TravelRequestStatus,
} from '../generated/prisma/enums.js';
import { todayInArgentina } from '../solicitudes/travel-request-rules.js';
import { TravelRequestsService } from '../solicitudes/travel-requests.service.js';
import {
  CATEGORY_BY_EXPENSE_TYPE,
  type UploadReceiptRequest,
} from './dto/upload-receipt.request.js';
import type { ReceiptUploadResponse } from './dto/receipt-upload.responses.js';
import { ExpenseReportService } from './expense-report.service.js';
import { STATUS_NAME_BY_STATUS } from './expense-status-rules.js';
import { ExpenseService, type NewPendingExpense } from './expense.service.js';
import {
  buildImageKey,
  contentTypeOf,
  detectImageFormat,
  type ImageFormat,
} from './receipt-image-rules.js';
import { ReceiptImageStore } from './receipt-image-store.js';
import { VerifyQueue } from './verify-queue.js';
import {
  VerifyRequestBuilder,
  type ExpenseOwner,
} from './verify-request-builder.js';
import type { VerifyRequest } from './verify-request-rules.js';

const DEFAULT_CURRENCY = 'ARS';

@Injectable()
export class ReceiptUploadService {
  constructor(
    private readonly travelRequests: TravelRequestsService,
    private readonly reports: ExpenseReportService,
    private readonly expenses: ExpenseService,
    private readonly imageStore: ReceiptImageStore,
    private readonly requestBuilder: VerifyRequestBuilder,
    private readonly verifyQueue: VerifyQueue,
  ) {}

  /**
   * D25: the expense is created when the photo is uploaded, "pendiente" and with no image
   * attempts, because the engine job (D23) needs its id. The photo is stored first: if the
   * database fails afterwards, an unused private file is left over, which is harmless; the
   * other order could leave an expense with no image.
   */
  async upload(
    employeeNumber: number,
    request: UploadReceiptRequest,
    image: Express.Multer.File | undefined,
  ): Promise<ReceiptUploadResponse> {
    // Cheap checks first, so a bad request never reaches the storage or the database.
    const format = requireImageFormat(image);
    await this.requireApprovedOwnRequest(employeeNumber, request);
    const report = await this.reports.requireOpenReport(
      request.travelRequestId,
    );
    const imageKey = buildImageKey(report.id, format);
    await this.imageStore.save(imageKey, image!.buffer, contentTypeOf(format));
    const expense = await this.expenses.createPending(
      toPendingExpense(report.id, imageKey, request),
    );
    return this.queueVerification(expense, {
      employeeNumber,
      travelRequestId: request.travelRequestId,
    });
  }

  /**
   * UC-02 4a: after "imagen_rechazada" the employee sends another photo for the SAME expense, so the
   * attempt count keeps growing and the engine forces a decision at attempt N (D21).
   */
  async replaceImage(
    employeeNumber: number,
    expenseId: number,
    image: Express.Multer.File | undefined,
  ): Promise<ReceiptUploadResponse> {
    const format = requireImageFormat(image);
    const owned = await this.expenses.findOwned(employeeNumber, expenseId);
    requireImageRejected(owned);
    const travelRequestId = owned.expenseReport.travelRequestId;
    const report = await this.reports.requireOpenReport(travelRequestId);
    const imageKey = buildImageKey(report.id, format);
    await this.imageStore.save(imageKey, image!.buffer, contentTypeOf(format));
    const expense = await this.expenses.restartWithImage(expenseId, imageKey);
    return this.queueVerification(expense, { employeeNumber, travelRequestId });
  }

  /** UC-02 step 4: hand the job to the engine. If the queue is down the expense stays "pendiente" (502). */
  private async queueVerification(
    expense: Expense,
    owner: ExpenseOwner,
  ): Promise<ReceiptUploadResponse> {
    const verifyRequest = await this.requestBuilder.build(expense, owner);
    // The job id is saved before publishing, so the result can never arrive before the API knows it.
    await this.expenses.recordVerificationJob(expense.id, verifyRequest.job_id);
    await this.publishOrFail(verifyRequest);
    return {
      expenseId: expense.id,
      expenseReportId: expense.expenseReportId,
      verificationStatus: 'pendiente',
      imageAttempts: expense.imageAttempts,
    };
  }

  /** A queue failure is the gateway's problem, not the employee's: 502, and the expense stays "pendiente". */
  private async publishOrFail(verifyRequest: VerifyRequest): Promise<void> {
    try {
      await this.verifyQueue.publish(verifyRequest);
    } catch (error) {
      throw new BadGatewayException(
        `No se pudo encolar la verificación del gasto ${verifyRequest.gasto_id} (job ${verifyRequest.job_id}): ${String(error)}`,
      );
    }
  }

  /** UC-02 business precondition: the trip was approved (UC-01) and belongs to the caller. */
  private async requireApprovedOwnRequest(
    employeeNumber: number,
    request: UploadReceiptRequest,
  ): Promise<void> {
    const travelRequest = await this.travelRequests.findReceiptContext(
      request.travelRequestId,
    );
    // The owner is checked against the token, never against a number sent by the client.
    if (travelRequest.employeeNumber !== employeeNumber) {
      throw new ForbiddenException(
        `La solicitud ${travelRequest.id} no es del empleado ${employeeNumber}`,
      );
    }
    if (travelRequest.status !== TravelRequestStatus.APPROVED) {
      throw new UnprocessableEntityException(
        `La solicitud ${travelRequest.id} no está aprobada: solo se cargan comprobantes de viajes aprobados`,
      );
    }
  }
}

function requireImageFormat(
  image: Express.Multer.File | undefined,
): ImageFormat {
  if (!image) {
    throw new BadRequestException(
      'Falta la foto: enviá el archivo en la parte "image"',
    );
  }
  const format = detectImageFormat(image.buffer);
  if (!format) {
    throw new UnsupportedMediaTypeException(
      `El archivo "${image.originalname}" no es una foto JPEG o PNG`,
    );
  }
  return format;
}

/** UC-02 4a: only a rejected photo is replaced; any other state already has its answer or is waiting for it. */
function requireImageRejected(expense: Expense): void {
  if (expense.verificationStatus === ExpenseVerificationStatus.IMAGE_REJECTED) {
    return;
  }
  throw new ConflictException(
    `El gasto ${expense.id} está ${STATUS_NAME_BY_STATUS[expense.verificationStatus]}: solo se cambia la foto si fue rechazada`,
  );
}

function toPendingExpense(
  expenseReportId: number,
  imageKey: string,
  request: UploadReceiptRequest,
): NewPendingExpense {
  const hasLocation =
    request.latitude !== undefined && request.longitude !== undefined;
  return {
    expenseReportId,
    category: CATEGORY_BY_EXPENSE_TYPE[request.expenseType],
    currency: request.currency ?? DEFAULT_CURRENCY,
    imageKey,
    provisionalDate: new Date(`${todayInArgentina(new Date())}T00:00:00Z`),
    // Ley 25.326: the location is kept only if the employee sent it (UC-02 2a).
    capture: hasLocation
      ? {
          latitude: request.latitude!,
          longitude: request.longitude!,
          capturedAt: request.capturedAt
            ? new Date(request.capturedAt)
            : undefined,
        }
      : undefined,
  };
}
