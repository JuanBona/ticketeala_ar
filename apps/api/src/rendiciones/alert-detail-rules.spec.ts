// Tests of the rules that build the evidence of a receipt in alert (UC-05 step 4, D43, Ley 25.326).
import { Prisma, type Expense } from '../generated/prisma/client.js';
import {
  toAlertDetail,
  toCaptureLocation,
  type VerifiedAlertExpense,
} from './alert-detail-rules.js';

function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 7,
    expenseReportId: 2,
    supplierCuit: '30712345678',
    foreignTaxId: null,
    receiptType: '6',
    pointOfSale: 1,
    receiptNumber: 1234n,
    issuedOn: new Date('2026-11-11T00:00:00Z'),
    amount: new Prisma.Decimal('15400.50'),
    netAmount: null,
    vatAmount: null,
    currency: 'ARS',
    exchangeRate: null,
    category: 'MEALS',
    cae: '71234567890123',
    caeExpiresOn: null,
    latitude: null,
    longitude: null,
    capturedAt: null,
    receiptUrl: 'rendiciones/2/foto.jpg',
    dhash: 'a1b2c3d4e5f60718',
    verificationStatus: 'VERIFIED',
    imageAttempts: 1,
    verificationJobId: null,
    active: true,
    ...overrides,
  };
}

function alertExpense(similarExpense: Expense | null): VerifiedAlertExpense {
  return {
    ...expense(),
    expenseReport: {
      travelRequest: {
        id: 3,
        employee: { employeeNumber: 1006, fullName: 'Empleado sintético' },
        destination: { city: 'Córdoba', country: 'Argentina' },
      },
    },
    verification: {
      id: 1,
      expenseId: 7,
      parameterVersion: 1,
      verifiedAt: new Date('2026-11-20T10:00:00Z'),
      imageQuality: new Prisma.Decimal('72.00'),
      score: 30,
      decision: 'ALERT',
      reviewStatus: 'PENDING',
      ocrResponse: null,
      qrData: { ver: 1, cuit: 30712345678 },
      similarExpenseId: similarExpense?.id ?? null,
      reviewOutcome: null,
      rejectionReason: null,
      reviewerEmployeeNumber: null,
      reviewedAt: null,
      similarExpense,
      signals: [],
    },
  };
}

const LINKS = { imageUrl: 'https://firmada/foto', similarImageUrl: null };

describe('toCaptureLocation (UC-05 step 4, Ley 25.326)', () => {
  it('has no location when the employee did not consent', () => {
    expect(toCaptureLocation(expense())).toBeNull();
  });

  it('keeps every digit of the coordinates and the capture time', () => {
    const located = expense({
      latitude: new Prisma.Decimal('-31.41350000'),
      longitude: new Prisma.Decimal('-64.18105000'),
      capturedAt: new Date('2026-11-11T14:30:00Z'),
    });

    expect(toCaptureLocation(located)).toEqual({
      latitude: '-31.4135',
      longitude: '-64.18105',
      capturedAt: '2026-11-11T14:30:00.000Z',
    });
  });
});

describe('toAlertDetail (UC-05 step 4)', () => {
  it('shows the review status, the photo link and the decoded QR', () => {
    const detail = toAlertDetail(alertExpense(null), LINKS);

    expect(detail).toMatchObject({
      reviewStatus: 'pendiente',
      imageUrl: 'https://firmada/foto',
      qr: { ver: 1, cuit: 30712345678 },
      destination: 'Córdoba, Argentina',
    });
  });

  it('has no similar expense when the engine named none (D43)', () => {
    expect(toAlertDetail(alertExpense(null), LINKS).similarExpense).toBeNull();
  });

  it('shows the original the engine named as similar (D43)', () => {
    const original = expense({ id: 4, amount: new Prisma.Decimal('9000') });

    const detail = toAlertDetail(alertExpense(original), {
      ...LINKS,
      similarImageUrl: 'https://firmada/original',
    });

    expect(detail.similarExpense).toEqual({
      expenseId: 4,
      imageUrl: 'https://firmada/original',
      issuedOn: '2026-11-11',
      amount: '9000.00',
      currency: 'ARS',
    });
  });
});
