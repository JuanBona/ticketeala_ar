// Response of GET /expense-reports/{id} (UC-04 steps 1 and 2): the consolidated report summary.
import { ApiProperty } from '@nestjs/swagger';
import { DECISION_NAMES } from './expense-status.responses.js';
import { VERIFICATION_STATUS_NAMES } from './receipt-upload.responses.js';
import { EXPENSE_TYPE_NAMES } from './upload-receipt.request.js';

export const REPORT_STATUS_NAMES = [
  'borrador',
  'presentada',
  'aprobada',
  'observada',
] as const;

export const REVIEW_OUTCOME_NAMES = ['aceptado', 'rechazado'] as const;

/** UC-04 step 2: one expense with its verification decision. */
export class ReportExpenseItem {
  expenseId: number;
  @ApiProperty({ enum: EXPENSE_TYPE_NAMES, nullable: true, type: String })
  expenseType: (typeof EXPENSE_TYPE_NAMES)[number] | null;
  @ApiProperty({ enum: VERIFICATION_STATUS_NAMES })
  verificationStatus: (typeof VERIFICATION_STATUS_NAMES)[number];
  /** Receipt date (YYYY-MM-DD); null until the engine reads it. */
  @ApiProperty({ nullable: true, type: String })
  issuedOn: string | null;
  /** Text with 2 decimals; null until the engine reads it. */
  @ApiProperty({ nullable: true, type: String })
  amount: string | null;
  /** ISO 4217. */
  currency: string;
  @ApiProperty({ enum: DECISION_NAMES, nullable: true, type: String })
  decision: (typeof DECISION_NAMES)[number] | null;
  /** Contaduría's resolution of an alert (UC-05); null if not reviewed. */
  @ApiProperty({ enum: REVIEW_OUTCOME_NAMES, nullable: true, type: String })
  reviewOutcome: (typeof REVIEW_OUTCOME_NAMES)[number] | null;
  /** D44: whether it adds to the total. */
  countsInTotal: boolean;
}

export class ExpenseReportSummary {
  expenseReportId: number;
  travelRequestId: number;
  employeeNumber: number;
  @ApiProperty({ enum: REPORT_STATUS_NAMES })
  status: (typeof REPORT_STATUS_NAMES)[number];
  /** YYYY-MM-DD; null until submitted. */
  @ApiProperty({ nullable: true, type: String })
  submittedOn: string | null;
  /** Contaduría's last remark (UC-04 7a, UC-05 6b). */
  @ApiProperty({ nullable: true, type: String })
  remark: string | null;
  /** Pesos, 2 decimals. RN12: recalculated until approved, frozen afterwards. */
  total: string;
  /** Advance received, pesos, 2 decimals. */
  advancedAmount: string;
  /** Advance minus total: positive, the employee returns it; negative, the Mutual owes it. */
  estimatedBalance: string;
  expenses: ReportExpenseItem[];
}
