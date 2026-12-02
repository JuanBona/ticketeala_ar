// Tests of Contaduría's UC-04 rules (steps 6 to 9, 8a, RN13, RNF11).
import { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseReportStatus,
  ReviewStatus,
} from '../generated/prisma/enums.js';
import {
  pendingAlertExpenses,
  reviewSnapshot,
  toSubmittedReportItem,
  type AlertCheckExpense,
} from './expense-report-approval-rules.js';

function expense(
  overrides: Partial<AlertCheckExpense> = {},
): AlertCheckExpense {
  return {
    id: 1,
    active: true,
    verification: { reviewStatus: ReviewStatus.NOT_REQUIRED },
    ...overrides,
  };
}

const PENDING = { reviewStatus: ReviewStatus.PENDING };

describe('pendingAlertExpenses (RN13, 8a)', () => {
  it('names the active expenses with a pending alert', () => {
    const expenses = [expense(), expense({ id: 2, verification: PENDING })];

    expect(pendingAlertExpenses(expenses)).toEqual([2]);
  });

  it('ignores a resolved alert', () => {
    const resolved = expense({
      verification: { reviewStatus: ReviewStatus.RESOLVED },
    });

    expect(pendingAlertExpenses([resolved])).toEqual([]);
  });

  it('ignores an inactive expense with a pending alert', () => {
    expect(
      pendingAlertExpenses([expense({ active: false, verification: PENDING })]),
    ).toEqual([]);
  });
});

describe('toSubmittedReportItem (UC-04 step 6)', () => {
  it('builds the tray row with employee, destination and pending alerts', () => {
    const item = toSubmittedReportItem({
      id: 4,
      submittedOn: new Date('2026-11-20T00:00:00.000Z'),
      total: new Prisma.Decimal('2000'),
      travelRequest: {
        id: 3,
        employee: { employeeNumber: 1006, fullName: 'Empleado sintético' },
        destination: { city: 'Córdoba', country: 'Argentina' },
      },
      expenses: [expense({ verification: PENDING })],
    });

    expect(item).toEqual({
      expenseReportId: 4,
      travelRequestId: 3,
      employeeNumber: 1006,
      employeeName: 'Empleado sintético',
      destination: 'Córdoba, Argentina',
      submittedOn: '2026-11-20',
      total: '2000.00',
      pendingAlerts: 1,
    });
  });
});

describe('reviewSnapshot (RNF11)', () => {
  it("records status, total and remark with the documents' names", () => {
    const snapshot = reviewSnapshot({
      status: ExpenseReportStatus.OBSERVED,
      total: new Prisma.Decimal('150.5'),
      remark: 'Falta el ticket del taxi',
    });

    expect(snapshot).toEqual({
      estado: 'observada',
      total: '150.50',
      observacion: 'Falta el ticket del taxi',
    });
  });
});
