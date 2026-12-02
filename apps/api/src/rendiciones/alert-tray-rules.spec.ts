// Tests of the alert tray rules (UC-05 step 2, RN15).
import { SignalResult } from '../generated/prisma/enums.js';
import {
  failedSignals,
  toAlertTrayItem,
  type PendingAlert,
} from './alert-tray-rules.js';

function alertWith(signals: PendingAlert['signals']): PendingAlert {
  return {
    score: 35,
    verifiedAt: new Date('2026-11-20T13:00:00.000Z'),
    expense: {
      id: 7,
      amount: { toFixed: () => '15400.50' },
      currency: 'ARS',
      expenseReport: {
        travelRequest: {
          id: 3,
          employee: { employeeNumber: 1006, fullName: 'Empleado sintético' },
          destination: { city: 'Córdoba', country: 'Argentina' },
        },
      },
    },
    signals,
  };
}

function signal(code: string, result: SignalResult) {
  return { result, detail: `Detalle ${code}`, parameter: { code } };
}

describe('failedSignals (UC-05 step 2, RN15)', () => {
  it('keeps only the failed signals', () => {
    const alert = alertWith([
      signal('S04', SignalResult.OK),
      signal('S05', SignalResult.FAILURE),
      signal('S10', SignalResult.WARNING),
      signal('S11', SignalResult.NOT_APPLICABLE),
    ]);

    expect(failedSignals(alert).map((failed) => failed.code)).toEqual(['S05']);
  });

  it('lists the failed signals by code', () => {
    const alert = alertWith([
      signal('S08', SignalResult.FAILURE),
      signal('S03', SignalResult.FAILURE),
    ]);

    expect(failedSignals(alert).map((failed) => failed.code)).toEqual([
      'S03',
      'S08',
    ]);
  });
});

describe('toAlertTrayItem (UC-05 step 2)', () => {
  it('shows employee, trip, amount, score and age of the alert', () => {
    const item = toAlertTrayItem(alertWith([]));

    expect(item).toEqual({
      expenseId: 7,
      travelRequestId: 3,
      employeeNumber: 1006,
      employeeName: 'Empleado sintético',
      destination: 'Córdoba, Argentina',
      amount: '15400.50',
      currency: 'ARS',
      score: 35,
      verifiedAt: '2026-11-20T13:00:00.000Z',
      failedSignals: [],
    });
  });

  it('names a failed signal as the documents do', () => {
    const item = toAlertTrayItem(
      alertWith([signal('S05', SignalResult.FAILURE)]),
    );

    expect(item.failedSignals).toEqual([
      { code: 'S05', result: 'falla', detail: 'Detalle S05' },
    ]);
  });
});
