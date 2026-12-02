// Requests and responses of Contaduría's side of UC-04: tray of submitted reports and observation.
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** `rendicion.observacion` is varchar(500). */
const MAXIMUM_REMARK_LENGTH = 500;

/** UC-04 6: one submitted report waiting for Contaduría. */
export class SubmittedReportItem {
  expenseReportId: number;
  travelRequestId: number;
  employeeNumber: number;
  employeeName: string;
  /** City and country of the trip. */
  destination: string;
  /** YYYY-MM-DD; the tray's age. */
  submittedOn: string;
  /** Pesos, 2 decimals (D44). */
  total: string;
  /** RN13: while above zero the report cannot be approved (8a). */
  pendingAlerts: number;
}

/** UC-04 7a: why Contaduría sends the report back; the employee reads it. */
export class ObserveReportRequest {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMUM_REMARK_LENGTH)
  reason: string;
}
