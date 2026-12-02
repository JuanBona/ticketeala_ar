// Response of GET /receipt-alerts (UC-05 step 2): one row of Contaduría's alert tray.
import { ApiProperty } from '@nestjs/swagger';
import { SIGNAL_RESULT_NAMES } from './expense-status.responses.js';

/** UC-05 step 2: a signal that failed, with the engine's explanation. */
export class FailedSignal {
  /** S01 to S12. */
  code: string;
  @ApiProperty({ enum: SIGNAL_RESULT_NAMES })
  result: (typeof SIGNAL_RESULT_NAMES)[number];
  detail: string | null;
}

export class AlertTrayItem {
  expenseId: number;
  travelRequestId: number;
  employeeNumber: number;
  employeeName: string;
  /** City and country of the trip. */
  destination: string;
  /** Text with 2 decimals. */
  amount: string;
  /** ISO 4217. */
  currency: string;
  /** 0 to 100. */
  score: number;
  /** When the engine decided the alert (ISO 8601); the tray's age. */
  verifiedAt: string;
  failedSignals: FailedSignal[];
}
