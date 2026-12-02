// Pure rules that turn the engine result (verify.results, D23) into changes to the expense (D21, D25).
import type { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseVerificationStatus,
  ReviewStatus,
  type SignalResult,
  VerificationDecision,
} from '../generated/prisma/enums.js';

export type ResultStatus =
  'verificado' | 'imagen_rechazada' | 'duplicado_rechazado' | 'error';

export type SignalCode = `S${string}`;

/** One field read from the receipt; `valor` is null when the engine could not read it. */
export interface ReadField {
  valor: string | null;
  confianza: number | null;
}

export interface ResultSignal {
  codigo: SignalCode;
  resultado: 'ok' | 'advertencia' | 'falla' | 'no_aplica';
  valor_observado: string | null;
  penalizacion: number;
  detalle: string;
}

/** `Resultado` of docs/contratos/verifier.schema.json; only the parts the API stores. */
export interface VerifyResult {
  job_id: string;
  gasto_id: number;
  estado: ResultStatus;
  version_parametros?: number;
  calidad_imagen?: { nitidez: number; iluminacion: number; forzada: boolean };
  dhash?: string;
  campos?: Record<string, ReadField>;
  qr?: object | null;
  senales?: ResultSignal[];
  puntaje?: number;
  decision?: 'aceptado' | 'revision' | 'alerta';
  respuesta_ocr?: object | null;
  duplicado_de?: number;
  /** D43: the expense with the closest image, only when S08 fails. */
  similar_a?: number;
  detalle?: string;
}

/** What the API knows about the expense when the result arrives. */
export interface AwaitingExpense {
  verificationStatus: ExpenseVerificationStatus;
  verificationJobId: string | null;
}

export const STATUS_BY_RESULT: Record<ResultStatus, ExpenseVerificationStatus> =
  {
    verificado: ExpenseVerificationStatus.VERIFIED,
    imagen_rechazada: ExpenseVerificationStatus.IMAGE_REJECTED,
    duplicado_rechazado: ExpenseVerificationStatus.DUPLICATE_REJECTED,
    error: ExpenseVerificationStatus.ERROR,
  };

export const DECISION_BY_RESULT: Record<
  NonNullable<VerifyResult['decision']>,
  VerificationDecision
> = { aceptado: 'ACCEPTED', revision: 'REVIEW', alerta: 'ALERT' };

/** UC-05 precondition (D08): an "alerta" waits for Contaduría; other decisions need no review. */
export function initialReviewStatus(
  decision: VerificationDecision,
): ReviewStatus {
  return decision === VerificationDecision.ALERT
    ? ReviewStatus.PENDING
    : ReviewStatus.NOT_REQUIRED;
}

export const SIGNAL_RESULT_BY_RESULT: Record<
  ResultSignal['resultado'],
  SignalResult
> = {
  ok: 'OK',
  advertencia: 'WARNING',
  falla: 'FAILURE',
  no_aplica: 'NOT_APPLICABLE',
};

/**
 * D23: the stream can deliver a result twice, and a re-upload sends a new job. Only the result of
 * the job the expense is waiting for, while still "pendiente", changes anything.
 */
export function isAwaitedResult(
  expense: AwaitingExpense,
  result: Pick<VerifyResult, 'job_id'>,
): boolean {
  return (
    expense.verificationStatus === ExpenseVerificationStatus.PENDING &&
    expense.verificationJobId === result.job_id
  );
}

/**
 * D21: an engine error is not an image attempt, every other result is: the API counts attempts
 * up to N (`intentos_maximos_imagen`).
 */
export function countsAsImageAttempt(status: ResultStatus): boolean {
  return status !== 'error';
}

/** D25: a fiscal duplicate is kept with logical deletion, which also takes it out of S07's index. */
export function staysActive(status: ResultStatus): boolean {
  return status !== 'duplicado_rechazado';
}

/** UC-02 step 6: the read fields replace the provisional ones; a field that was not read keeps its value. */
export function readFieldsUpdate(
  fields: Record<string, ReadField>,
): Prisma.ExpenseUncheckedUpdateInput {
  const value = (name: string): string | undefined =>
    fields[name]?.valor ?? undefined;
  return {
    issuedOn: toDate(value('fecha')),
    amount: value('total'),
    netAmount: value('neto'),
    vatAmount: value('iva'),
    currency: value('moneda'),
    receiptType: value('tipo_comprobante'),
    pointOfSale: toInteger(value('punto_venta')),
    receiptNumber: toBigInteger(value('numero_comprobante')),
    cae: value('cae'),
    caeExpiresOn: toDate(value('cae_vencimiento')),
    foreignTaxId: value('id_fiscal_extranjero'),
  };
}

function toDate(isoDate: string | undefined): Date | undefined {
  return isoDate === undefined ? undefined : new Date(`${isoDate}T00:00:00Z`);
}

function toInteger(digits: string | undefined): number | undefined {
  return digits === undefined ? undefined : Number(digits);
}

function toBigInteger(digits: string | undefined): bigint | undefined {
  return digits === undefined ? undefined : BigInt(digits);
}
