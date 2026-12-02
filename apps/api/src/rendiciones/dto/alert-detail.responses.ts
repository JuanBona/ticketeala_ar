// Response of GET /receipt-alerts/{expenseId} (UC-05 step 4): all the evidence of one receipt in alert.
import { ApiProperty } from '@nestjs/swagger';
import {
  ReadReceiptFields,
  VerificationSummary,
} from './expense-status.responses.js';

/** D05: review states of a verification. */
export const REVIEW_STATUS_NAMES = [
  'sin_revision',
  'pendiente',
  'resuelta',
] as const;

/** UC-05 step 4: where the photo was taken; the web draws the map. */
export class CaptureLocation {
  /** Decimal degrees, as text to keep every digit. */
  latitude: string;
  longitude: string;
  /** ISO 8601; null if the phone did not send it. */
  capturedAt: string | null;
}

/** UC-05 step 4 (D43): the earlier receipt whose image looks like this one. */
export class SimilarExpense {
  expenseId: number;
  /** Signed link to its photo, valid for a few minutes; null if it has no photo. */
  imageUrl: string | null;
  /** YYYY-MM-DD. */
  issuedOn: string;
  /** Text with 2 decimals. */
  amount: string;
  /** ISO 4217. */
  currency: string;
}

export class AlertDetailResponse {
  expenseId: number;
  travelRequestId: number;
  employeeNumber: number;
  employeeName: string;
  /** City and country of the trip. */
  destination: string;
  @ApiProperty({ enum: REVIEW_STATUS_NAMES })
  reviewStatus: (typeof REVIEW_STATUS_NAMES)[number];
  /** Signed link to the photo, valid for a few minutes (RNF08: shown, not downloaded); null without photo. */
  imageUrl: string | null;
  fields: ReadReceiptFields;
  /** Fiscal QR as ARCA defines it; null without QR. */
  @ApiProperty({ type: 'object', nullable: true, additionalProperties: true })
  qr: Record<string, unknown> | null;
  verification: VerificationSummary;
  /** Null without the employee's consent (Ley 25.326). */
  capture: CaptureLocation | null;
  /** Null unless S08 failed and the engine named the original (D43). */
  similarExpense: SimilarExpense | null;
}
