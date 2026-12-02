// UC-02 steps 5 to 9 (API side): stores the engine result on the expense (D21, D23, D25).
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { SupplierCatalog } from '../administracion/supplier-catalog.service.js';
import { EngineParametersService } from '../politicas/engine-parameters.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  countsAsImageAttempt,
  DECISION_BY_RESULT,
  initialReviewStatus,
  isAwaitedResult,
  readFieldsUpdate,
  SIGNAL_RESULT_BY_RESULT,
  STATUS_BY_RESULT,
  staysActive,
  type VerifyResult,
} from './verify-result-rules.js';

type Transaction = Prisma.TransactionClient;

@Injectable()
export class VerifyResultService {
  private readonly logger = new Logger(VerifyResultService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly suppliers: SupplierCatalog,
    private readonly engineParameters: EngineParametersService,
  ) {}

  /**
   * D23: applies the result once. A repeated or stale result (another job_id) changes nothing, so
   * the caller can always acknowledge the message afterwards. Returns whether it was applied.
   */
  async apply(result: VerifyResult): Promise<boolean> {
    const expense = await this.prisma.expense.findUnique({
      where: { id: result.gasto_id },
    });
    if (!expense || !isAwaitedResult(expense, result)) {
      this.logger.warn(
        `Resultado descartado: job ${result.job_id} no es el que espera el gasto ${result.gasto_id}`,
      );
      return false;
    }
    // Catalog rows are read or written before the transaction: they belong to other modules.
    const supplierCuit = await this.registerSupplier(result);
    const signalIds = await this.signalIdsFor(result);
    await this.prisma.$transaction(async (transaction) => {
      await this.updateExpense(transaction, result, supplierCuit);
      // D25: only "verificado" creates VERIFICACION_COMPROBANTE.
      if (result.estado === 'verificado') {
        await createVerification(transaction, result, signalIds);
      }
    });
    return true;
  }

  /** UC-02 step 6: the supplier's CUIT read from the receipt, registered in the catalog if new. */
  private async registerSupplier(
    result: VerifyResult,
  ): Promise<string | undefined> {
    const cuit = result.campos?.cuit?.valor;
    if (result.estado !== 'verificado' || !cuit) {
      return undefined;
    }
    const legalName = result.campos?.razon_social?.valor ?? `CUIT ${cuit}`;
    await this.suppliers.registerFromReceipt(cuit, legalName);
    return cuit;
  }

  private async signalIdsFor(
    result: VerifyResult,
  ): Promise<Map<string, number>> {
    if (result.estado !== 'verificado') {
      return new Map();
    }
    return this.engineParameters.findSignalIds(result.version_parametros!);
  }

  /** D21, D25: new status, image attempts, logical deletion of duplicates and, if verified, the read fields. */
  private async updateExpense(
    transaction: Transaction,
    result: VerifyResult,
    supplierCuit: string | undefined,
  ): Promise<void> {
    const verified = result.estado === 'verificado';
    await transaction.expense.update({
      where: { id: result.gasto_id },
      data: {
        ...(verified ? readFieldsUpdate(result.campos!) : {}),
        supplierCuit,
        dhash: result.dhash,
        verificationStatus: STATUS_BY_RESULT[result.estado],
        active: staysActive(result.estado),
        imageAttempts: countsAsImageAttempt(result.estado)
          ? { increment: 1 }
          : undefined,
      },
    });
  }
}

/** UC-02 steps 8 and 9: score, decision and the twelve signal rows, tied to the parameter version used. */
async function createVerification(
  transaction: Transaction,
  result: VerifyResult,
  signalIds: Map<string, number>,
): Promise<void> {
  const decision = DECISION_BY_RESULT[result.decision!];
  await transaction.receiptVerification.create({
    data: {
      expenseId: result.gasto_id,
      parameterVersion: result.version_parametros!,
      imageQuality: result.calidad_imagen!.nitidez,
      score: result.puntaje!,
      decision,
      reviewStatus: initialReviewStatus(decision),
      ocrResponse: (result.respuesta_ocr ?? undefined) as Prisma.InputJsonValue,
      qrData: (result.qr ?? undefined) as Prisma.InputJsonValue,
      similarExpenseId: result.similar_a,
      signals: { create: toSignalRows(result, signalIds) },
    },
  });
}

function toSignalRows(
  result: VerifyResult,
  signalIds: Map<string, number>,
): Prisma.VerificationSignalUncheckedCreateWithoutVerificationInput[] {
  return result.senales!.map((signal) => {
    const parameterId = signalIds.get(signal.codigo);
    if (parameterId === undefined) {
      throw new Error(
        `Señal ${signal.codigo} sin parámetro en la versión ${result.version_parametros} (job ${result.job_id})`,
      );
    }
    return {
      parameterId,
      result: SIGNAL_RESULT_BY_RESULT[signal.resultado],
      observedValue: signal.valor_observado,
      penalty: signal.penalizacion,
      detail: signal.detalle,
    };
  });
}
