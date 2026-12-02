// Tests of the rules of Contaduría's resolution of an alert (UC-05 steps 5 to 7, RN15, D44).
import { Prisma, type Expense } from '../generated/prisma/client.js';
import {
  correctionProblem,
  parseCorrection,
  reportTotal,
  signalReviewProblem,
  type ReportExpense,
} from './alert-resolution-rules.js';

function reportExpense(overrides: Partial<ReportExpense> = {}): ReportExpense {
  return {
    amount: new Prisma.Decimal('1000.00'),
    currency: 'ARS',
    exchangeRate: null,
    active: true,
    verificationStatus: 'VERIFIED',
    verification: { reviewOutcome: null },
    ...overrides,
  };
}

describe('signalReviewProblem (RN15)', () => {
  it('accepts one review per failed signal', () => {
    const reviews = [
      { code: 'S05', review: 'confirmada' as const },
      { code: 'S08', review: 'descartada' as const },
    ];

    expect(signalReviewProblem(['S05', 'S08'], reviews)).toBeNull();
  });

  it('names the failed signals left without review', () => {
    const reviews = [{ code: 'S05', review: 'confirmada' as const }];

    expect(signalReviewProblem(['S05', 'S08'], reviews)).toBe(
      'Faltan revisar las señales en falla: S08 (RN15)',
    );
  });

  it('rejects reviewing a signal that did not fail', () => {
    const reviews = [{ code: 'S04', review: 'descartada' as const }];

    expect(signalReviewProblem([], reviews)).toBe(
      'Solo se revisan señales en falla; no lo están: S04',
    );
  });

  it('rejects reviewing the same signal twice', () => {
    const reviews = [
      { code: 'S05', review: 'confirmada' as const },
      { code: 'S05', review: 'descartada' as const },
    ];

    expect(signalReviewProblem(['S05'], reviews)).toBe(
      'Señales revisadas más de una vez: S05',
    );
  });
});

describe('correctionProblem (UC-05 step 5)', () => {
  it.each([
    ['issuedOn', '2026-11-11'],
    ['amount', '15400.5'],
    ['receiptType', '6'],
    ['pointOfSale', '12'],
    ['receiptNumber', '1234'],
    ['cae', '71234567890123'],
  ] as const)('accepts a well-formed %s', (field, value) => {
    expect(correctionProblem({ field, value })).toBeNull();
  });

  it.each([
    ['issuedOn', '2026-02-30'],
    ['amount', '0'],
    ['amount', '10.123'],
    ['receiptType', 'A'],
    ['pointOfSale', '0'],
    ['receiptNumber', '123456789'],
    ['cae', '123'],
  ] as const)('rejects %s = %s', (field, value) => {
    expect(correctionProblem({ field, value })).toContain(
      `Corrección inválida de ${field}: "${value}"`,
    );
  });
});

describe('parseCorrection (UC-05 step 7)', () => {
  it('keeps the read value as suggested and the corrected one as final', () => {
    const expense = {
      amount: new Prisma.Decimal('15000.50'),
    } as Expense;

    const parsed = parseCorrection(expense, {
      field: 'amount',
      value: '15400.50',
    });

    expect(parsed).toEqual({
      field: 'amount',
      update: { amount: new Prisma.Decimal('15400.50') },
      suggestedValue: '15000.50',
      finalValue: '15400.50',
    });
  });
});

describe('reportTotal (D44)', () => {
  it('adds the active verified expenses, pending alerts included', () => {
    const total = reportTotal([
      reportExpense(),
      reportExpense({ amount: new Prisma.Decimal('500.25') }),
    ]);

    expect(total.toFixed(2)).toBe('1500.25');
  });

  it('leaves out an expense Contaduría rejected', () => {
    const total = reportTotal([
      reportExpense(),
      reportExpense({ verification: { reviewOutcome: 'REJECTED' } }),
    ]);

    expect(total.toFixed(2)).toBe('1000.00');
  });

  it('leaves out inactive and not yet verified expenses', () => {
    const total = reportTotal([
      reportExpense({ active: false }),
      reportExpense({ verificationStatus: 'PENDING', verification: null }),
    ]);

    expect(total.toFixed(2)).toBe('0.00');
  });

  it('converts a foreign receipt with its exchange rate', () => {
    const total = reportTotal([
      reportExpense({
        amount: new Prisma.Decimal('10.00'),
        currency: 'USD',
        exchangeRate: new Prisma.Decimal('1050.5000'),
      }),
    ]);

    expect(total.toFixed(2)).toBe('10505.00');
  });

  it('leaves out a foreign receipt without exchange rate', () => {
    const total = reportTotal([reportExpense({ currency: 'USD' })]);

    expect(total.toFixed(2)).toBe('0.00');
  });
});
