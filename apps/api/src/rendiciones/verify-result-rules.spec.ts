// Tests of the rules that turn the engine result into changes to the expense (D21, D23, D25).
import {
  ExpenseVerificationStatus,
  ReviewStatus,
  VerificationDecision,
} from '../generated/prisma/enums.js';
import {
  countsAsImageAttempt,
  initialReviewStatus,
  isAwaitedResult,
  readFieldsUpdate,
  staysActive,
  type ReadField,
} from './verify-result-rules.js';

const JOB_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_JOB_ID = '22222222-2222-4222-8222-222222222222';

function read(valor: string | null): ReadField {
  return { valor, confianza: 0.9 };
}

describe('isAwaitedResult (D23)', () => {
  it('accepts the result of the job a pending expense waits for', () => {
    const expense = {
      verificationStatus: ExpenseVerificationStatus.PENDING,
      verificationJobId: JOB_ID,
    };

    expect(isAwaitedResult(expense, { job_id: JOB_ID })).toBe(true);
  });

  it('ignores the result of an older job after a re-upload', () => {
    const expense = {
      verificationStatus: ExpenseVerificationStatus.PENDING,
      verificationJobId: OTHER_JOB_ID,
    };

    expect(isAwaitedResult(expense, { job_id: JOB_ID })).toBe(false);
  });

  it('ignores a result delivered twice once the expense left pendiente', () => {
    const expense = {
      verificationStatus: ExpenseVerificationStatus.VERIFIED,
      verificationJobId: JOB_ID,
    };

    expect(isAwaitedResult(expense, { job_id: JOB_ID })).toBe(false);
  });
});

describe('countsAsImageAttempt (D21)', () => {
  it('counts a rejected image as an attempt', () => {
    expect(countsAsImageAttempt('imagen_rechazada')).toBe(true);
  });

  it('does not count an engine error as an attempt', () => {
    expect(countsAsImageAttempt('error')).toBe(false);
  });
});

describe('staysActive (D25)', () => {
  it('deactivates a fiscal duplicate', () => {
    expect(staysActive('duplicado_rechazado')).toBe(false);
  });

  it('keeps a verified expense active', () => {
    expect(staysActive('verificado')).toBe(true);
  });
});

describe('readFieldsUpdate (UC-02 step 6)', () => {
  it('converts dates, amounts and the fiscal key to column types', () => {
    const update = readFieldsUpdate({
      fecha: read('2026-11-20'),
      total: read('15000.50'),
      punto_venta: read('3'),
      numero_comprobante: read('1234'),
    });

    expect(update).toMatchObject({
      issuedOn: new Date('2026-11-20T00:00:00Z'),
      amount: '15000.50',
      pointOfSale: 3,
      receiptNumber: 1234n,
    });
  });

  it('leaves a field that was not read untouched', () => {
    const update = readFieldsUpdate({ total: read(null) });

    expect(update.amount).toBeUndefined();
  });
});

describe('initialReviewStatus (UC-05, D08)', () => {
  it('leaves an alerta pending for Contaduría', () => {
    expect(initialReviewStatus(VerificationDecision.ALERT)).toBe(
      ReviewStatus.PENDING,
    );
  });

  it.each([VerificationDecision.ACCEPTED, VerificationDecision.REVIEW])(
    'needs no review for %s',
    (decision) => {
      expect(initialReviewStatus(decision)).toBe(ReviewStatus.NOT_REQUIRED);
    },
  );
});
