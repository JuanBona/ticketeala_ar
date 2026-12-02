// Response of GET /expenses/{expenseId} (UC-02 steps 4 to 9): where the expense stands against the engine.
import { ApiProperty } from '@nestjs/swagger';
import { VERIFICATION_STATUS_NAMES } from './receipt-upload.responses.js';

/** D05: the engine decisions, as the documents name them. */
export const DECISION_NAMES = ['aceptado', 'revision', 'alerta'] as const;

/** D05, D30: the result of one signal. */
export const SIGNAL_RESULT_NAMES = [
  'ok',
  'advertencia',
  'falla',
  'no_aplica',
] as const;

/** UC-02 step 9: one signal with its explanation. */
export class SignalSummary {
  /** S01 to S12. */
  code: string;
  @ApiProperty({ enum: SIGNAL_RESULT_NAMES })
  result: (typeof SIGNAL_RESULT_NAMES)[number];
  observedValue: string | null;
  penalty: number;
  detail: string | null;
  /** RN15 (D44): Contaduría's review of a failed signal; null until reviewed. */
  @ApiProperty({ enum: ['confirmada', 'descartada'], nullable: true })
  review: 'confirmada' | 'descartada' | null;
}

/** UC-02 steps 8 and 9: score, decision and signals, with the parameter version used. */
export class VerificationSummary {
  parameterVersion: number;
  /** 0 to 100. */
  score: number;
  @ApiProperty({ enum: DECISION_NAMES })
  decision: (typeof DECISION_NAMES)[number];
  signals: SignalSummary[];
  /** UC-05 (D44): Contaduría's decision on an alert; null until resolved. */
  @ApiProperty({ enum: ['aceptado', 'rechazado'], nullable: true })
  reviewOutcome: 'aceptado' | 'rechazado' | null;
  /** RN16: why Contaduría rejected the expense, for the employee to read. */
  rejectionReason: string | null;
}

/** UC-02 step 9: the fields read from the receipt, shown preloaded. */
export class ReadReceiptFields {
  /** YYYY-MM-DD. */
  issuedOn: string;
  /** Text with 2 decimals. */
  amount: string;
  /** ISO 4217. */
  currency: string;
  supplierCuit: string | null;
  /** Official ARCA code (D32). */
  receiptType: string | null;
  pointOfSale: number | null;
  receiptNumber: string | null;
  cae: string | null;
}

export class ExpenseStatusResponse {
  expenseId: number;
  expenseReportId: number;
  @ApiProperty({ enum: VERIFICATION_STATUS_NAMES })
  verificationStatus: (typeof VERIFICATION_STATUS_NAMES)[number];
  /** D21, D25: photos the engine already processed for this expense (an engine error does not count). */
  imageAttempts: number;
  /** Signed link to the photo, valid for a few minutes; null if the expense has no photo. */
  imageUrl: string | null;
  /** UC-02 4a: what to do when the photo was rejected; null otherwise. */
  rejectionMessage: string | null;
  /** Only when verificado (D25). */
  fields: ReadReceiptFields | null;
  /** Only when verificado (D25). */
  verification: VerificationSummary | null;
}
