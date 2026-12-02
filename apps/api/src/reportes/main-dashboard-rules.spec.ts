// Tests of the main dashboard indicators (UC-08 step 2, D46).
import { Prisma } from '../generated/prisma/client.js';
import {
  ExpenseVerificationStatus,
  ReviewOutcome,
} from '../generated/prisma/enums.js';
import {
  agencySavings,
  averageReportDays,
  spendByArea,
  totalSpend,
  variationPercent,
  type SpendExpense,
} from './main-dashboard-rules.js';

const TOURISM = { id: 1, name: 'Turismo' };
const QUALITY = { id: 2, name: 'Calidad' };

function expense(
  amount: string,
  overrides: Partial<SpendExpense> = {},
): SpendExpense {
  return {
    amount: new Prisma.Decimal(amount),
    currency: 'ARS',
    exchangeRate: null,
    active: true,
    verificationStatus: ExpenseVerificationStatus.VERIFIED,
    verification: { reviewOutcome: null },
    area: TOURISM,
    ...overrides,
  };
}

const decimal = (value: string) => new Prisma.Decimal(value);

describe('totalSpend (D46)', () => {
  it('adds verified expenses and converts foreign ones', () => {
    const dollars = expense('10', {
      currency: 'USD',
      exchangeRate: decimal('1000'),
    });

    expect(totalSpend([expense('500'), dollars]).toFixed(2)).toBe('10500.00');
  });

  it('leaves out an expense rejected by Contaduría (RN14)', () => {
    const rejected = expense('900', {
      verification: { reviewOutcome: ReviewOutcome.REJECTED },
    });

    expect(totalSpend([expense('500'), rejected]).toFixed(2)).toBe('500.00');
  });
});

describe('spendByArea (UC-08 step 2)', () => {
  it('groups by area, largest first', () => {
    const areas = spendByArea([
      expense('100'),
      expense('700', { area: QUALITY }),
      expense('200'),
    ]);

    expect(areas).toEqual([
      { areaId: 2, areaName: 'Calidad', amount: '700.00' },
      { areaId: 1, areaName: 'Turismo', amount: '300.00' },
    ]);
  });
});

describe('variationPercent (UC-08 step 2)', () => {
  it('gives the change against the previous period with 1 decimal', () => {
    expect(variationPercent(decimal('1200'), decimal('900'))).toBe(33.3);
  });

  it('is null when the previous period spent nothing', () => {
    expect(variationPercent(decimal('1200'), decimal('0'))).toBeNull();
  });
});

describe('averageReportDays (D46)', () => {
  it('averages days from trip end to submission', () => {
    const average = averageReportDays([
      { endDate: '2026-11-12', submittedOn: '2026-11-15' },
      { endDate: '2026-11-20', submittedOn: '2026-11-24' },
    ]);

    expect(average).toBe(3.5);
  });

  it('is null without submissions', () => {
    expect(averageReportDays([])).toBeNull();
  });
});

describe('agencySavings (D46)', () => {
  it('adds the cheapest external minus the chosen agency quote', () => {
    const savings = agencySavings([
      {
        selectedAgencyAmount: decimal('800'),
        externalAmounts: [decimal('1000'), decimal('950')],
      },
      {
        selectedAgencyAmount: decimal('500'),
        externalAmounts: [decimal('450')],
      },
    ]);

    expect(savings.toFixed(2)).toBe('100.00');
  });

  it('skips requests without an agency choice or an external reference', () => {
    const savings = agencySavings([
      { selectedAgencyAmount: null, externalAmounts: [decimal('1000')] },
      { selectedAgencyAmount: decimal('800'), externalAmounts: [] },
    ]);

    expect(savings.toFixed(2)).toBe('0.00');
  });
});
