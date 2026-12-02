// Tests of the report summary rules (UC-04 step 2, RN12, RN14, D44).
import { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseCategory,
  ExpenseReportStatus,
  ExpenseVerificationStatus,
  ReviewOutcome,
  VerificationDecision,
} from '../generated/prisma/enums.js';
import {
  currentTotal,
  toExpenseReportSummary,
  toReportExpenseItem,
  type SummaryExpense,
  type SummaryReport,
} from './expense-report-summary-rules.js';

function verifiedExpense(
  overrides: Partial<SummaryExpense> = {},
): SummaryExpense {
  return {
    id: 1,
    category: ExpenseCategory.LODGING,
    issuedOn: new Date('2026-11-11T00:00:00.000Z'),
    amount: new Prisma.Decimal('1000.00'),
    currency: 'ARS',
    exchangeRate: null,
    active: true,
    verificationStatus: ExpenseVerificationStatus.VERIFIED,
    verification: {
      decision: VerificationDecision.ACCEPTED,
      reviewOutcome: null,
    },
    ...overrides,
  };
}

function reportWith(overrides: Partial<SummaryReport> = {}): SummaryReport {
  return {
    id: 4,
    status: ExpenseReportStatus.DRAFT,
    submittedOn: null,
    remark: null,
    total: new Prisma.Decimal('0'),
    travelRequest: { id: 3, employeeNumber: 1006 },
    expenses: [verifiedExpense()],
    ...overrides,
  };
}

describe('currentTotal (RN12)', () => {
  it('recalculates the total of a draft report from its expenses', () => {
    const report = reportWith({ total: new Prisma.Decimal('99') });

    expect(currentTotal(report).toFixed(2)).toBe('1000.00');
  });

  it('keeps the frozen total of an approved report', () => {
    const report = reportWith({
      status: ExpenseReportStatus.APPROVED,
      total: new Prisma.Decimal('750.00'),
    });

    expect(currentTotal(report).toFixed(2)).toBe('750.00');
  });

  it('leaves out an expense rejected by Contaduría (RN14)', () => {
    const rejected = verifiedExpense({
      id: 2,
      verification: {
        decision: VerificationDecision.ALERT,
        reviewOutcome: ReviewOutcome.REJECTED,
      },
    });
    const report = reportWith({ expenses: [verifiedExpense(), rejected] });

    expect(currentTotal(report).toFixed(2)).toBe('1000.00');
  });
});

describe('toReportExpenseItem (UC-04 step 2)', () => {
  it('shows date, amount and decision of a verified expense', () => {
    const item = toReportExpenseItem(verifiedExpense());

    expect(item).toEqual({
      expenseId: 1,
      expenseType: 'alojamiento',
      verificationStatus: 'verificado',
      issuedOn: '2026-11-11',
      amount: '1000.00',
      currency: 'ARS',
      decision: 'aceptado',
      reviewOutcome: null,
      countsInTotal: true,
    });
  });

  it('hides the provisional date and amount of a pending expense (D25)', () => {
    const pending = verifiedExpense({
      verificationStatus: ExpenseVerificationStatus.PENDING,
      verification: null,
    });

    const item = toReportExpenseItem(pending);

    expect([item.issuedOn, item.amount, item.decision]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it('shows the review outcome of a rejected alert and that it does not count', () => {
    const rejected = verifiedExpense({
      verification: {
        decision: VerificationDecision.ALERT,
        reviewOutcome: ReviewOutcome.REJECTED,
      },
    });

    const item = toReportExpenseItem(rejected);

    expect([item.decision, item.reviewOutcome, item.countsInTotal]).toEqual([
      'alerta',
      'rechazado',
      false,
    ]);
  });
});

describe('toExpenseReportSummary (UC-04 step 2)', () => {
  it('estimates the balance as advance minus total', () => {
    const summary = toExpenseReportSummary(
      reportWith(),
      new Prisma.Decimal('1500.00'),
    );

    expect([
      summary.total,
      summary.advancedAmount,
      summary.estimatedBalance,
    ]).toEqual(['1000.00', '1500.00', '500.00']);
  });

  it('gives a negative balance when the expenses exceed the advance', () => {
    const summary = toExpenseReportSummary(
      reportWith(),
      new Prisma.Decimal('0'),
    );

    expect(summary.estimatedBalance).toBe('-1000.00');
  });

  it('names the status and submission date as the documents do', () => {
    const report = reportWith({
      status: ExpenseReportStatus.SUBMITTED,
      submittedOn: new Date('2026-11-20T00:00:00.000Z'),
    });

    const summary = toExpenseReportSummary(report, new Prisma.Decimal('0'));

    expect([summary.status, summary.submittedOn]).toEqual([
      'presentada',
      '2026-11-20',
    ]);
  });
});
