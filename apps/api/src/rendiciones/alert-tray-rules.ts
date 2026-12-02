// Pure rules of Contaduría's alert tray (UC-05 step 2): which signals to show and how a row reads.
import { SignalResult } from '../generated/prisma/enums.js';
import type {
  AlertTrayItem,
  FailedSignal,
} from './dto/alert-tray.responses.js';
import { SIGNAL_RESULT_NAME_BY_RESULT } from './expense-status-rules.js';

/** What the tray query reads for one pending alert. */
export interface PendingAlert {
  score: number;
  verifiedAt: Date;
  expense: {
    id: number;
    amount: { toFixed(digits: number): string };
    currency: string;
    expenseReport: {
      travelRequest: {
        id: number;
        employee: { employeeNumber: number; fullName: string };
        destination: { city: string; country: string };
      };
    };
  };
  signals: {
    result: SignalResult;
    detail: string | null;
    parameter: { code: string };
  }[];
}

const AMOUNT_DECIMALS = 2;

/** UC-05 step 2 and RN15: only the failed signals are listed, the ones Contaduría must resolve. */
export function failedSignals(alert: PendingAlert): FailedSignal[] {
  return alert.signals
    .filter((signal) => signal.result === SignalResult.FAILURE)
    .map((signal) => ({
      code: signal.parameter.code,
      result: SIGNAL_RESULT_NAME_BY_RESULT[signal.result],
      detail: signal.detail,
    }))
    .sort((first, second) => first.code.localeCompare(second.code));
}

/** UC-05 step 2: employee, trip, amount and failed signals of one alert. */
export function toAlertTrayItem(alert: PendingAlert): AlertTrayItem {
  const travelRequest = alert.expense.expenseReport.travelRequest;
  return {
    expenseId: alert.expense.id,
    travelRequestId: travelRequest.id,
    employeeNumber: travelRequest.employee.employeeNumber,
    employeeName: travelRequest.employee.fullName,
    destination: `${travelRequest.destination.city}, ${travelRequest.destination.country}`,
    amount: alert.expense.amount.toFixed(AMOUNT_DECIMALS),
    currency: alert.expense.currency,
    score: alert.score,
    verifiedAt: alert.verifiedAt.toISOString(),
    failedSignals: failedSignals(alert),
  };
}
