// Tests of what the employee sees of an expense's verification (UC-02 steps 4 to 9, 4a, D25).
import { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseVerificationStatus,
  SignalResult,
  VerificationDecision,
} from '../generated/prisma/enums.js';
import {
  IMAGE_REJECTED_MESSAGE,
  toExpenseStatus,
} from './expense-status-rules.js';
import type { OwnedExpense } from './expense.service.js';

const IMAGE_URL = 'https://almacenamiento.sintetico/firmada';

function syntheticExpense(overrides: Partial<OwnedExpense> = {}): OwnedExpense {
  return {
    id: 7,
    expenseReportId: 3,
    verificationStatus: ExpenseVerificationStatus.PENDING,
    imageAttempts: 0,
    issuedOn: new Date('2026-11-11T00:00:00Z'),
    amount: new Prisma.Decimal('15400.5'),
    currency: 'ARS',
    supplierCuit: '30712345671',
    receiptType: '6',
    pointOfSale: 1,
    receiptNumber: 1234n,
    cae: '74123456789012',
    verification: null,
    ...overrides,
  } as OwnedExpense;
}

function verification(): NonNullable<OwnedExpense['verification']> {
  const signal = (code: string, result: SignalResult) => ({
    parameter: { code },
    result,
    observedValue: null,
    penalty: 0,
    detail: `Detalle ${code}`,
  });
  return {
    parameterVersion: 1,
    score: 86,
    decision: VerificationDecision.ACCEPTED,
    signals: [
      signal('S02', SignalResult.WARNING),
      signal('S01', SignalResult.OK),
    ],
  } as unknown as NonNullable<OwnedExpense['verification']>;
}

describe('toExpenseStatus', () => {
  it('UC-02 step 4: a pending expense shows no fields, no verification and no message', () => {
    const status = toExpenseStatus(syntheticExpense(), IMAGE_URL);

    expect(status).toMatchObject({
      verificationStatus: 'pendiente',
      imageUrl: IMAGE_URL,
      rejectionMessage: null,
      fields: null,
      verification: null,
    });
  });

  it('UC-02 4a: a rejected photo asks for a new capture', () => {
    const expense = syntheticExpense({
      verificationStatus: ExpenseVerificationStatus.IMAGE_REJECTED,
      imageAttempts: 1,
    });

    const status = toExpenseStatus(expense, IMAGE_URL);

    expect(status.verificationStatus).toBe('imagen_rechazada');
    expect(status.rejectionMessage).toBe(IMAGE_REJECTED_MESSAGE);
    expect(status.imageAttempts).toBe(1);
  });

  it('UC-02 step 9: a verified expense shows the read fields as text', () => {
    const expense = syntheticExpense({
      verificationStatus: ExpenseVerificationStatus.VERIFIED,
      verification: verification(),
    });

    const status = toExpenseStatus(expense, IMAGE_URL);

    expect(status.fields).toEqual({
      issuedOn: '2026-11-11',
      amount: '15400.50',
      currency: 'ARS',
      supplierCuit: '30712345671',
      receiptType: '6',
      pointOfSale: 1,
      receiptNumber: '1234',
      cae: '74123456789012',
    });
  });

  it('UC-02 step 9: a verified expense shows score, decision and signals ordered by code', () => {
    const expense = syntheticExpense({
      verificationStatus: ExpenseVerificationStatus.VERIFIED,
      verification: verification(),
    });

    const status = toExpenseStatus(expense, IMAGE_URL);

    expect(status.verification).toMatchObject({
      parameterVersion: 1,
      score: 86,
      decision: 'aceptado',
    });
    expect(status.verification?.signals.map((signal) => signal.code)).toEqual([
      'S01',
      'S02',
    ]);
    expect(status.verification?.signals[1].result).toBe('advertencia');
  });

  it('D25: a fiscal duplicate shows no read fields', () => {
    const expense = syntheticExpense({
      verificationStatus: ExpenseVerificationStatus.DUPLICATE_REJECTED,
    });

    const status = toExpenseStatus(expense, null);

    expect(status.verificationStatus).toBe('duplicado_rechazado');
    expect(status.fields).toBeNull();
  });
});
