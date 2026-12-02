// Tests of the submission rules (UC-04 steps 3 to 5, 4a).
import {
  ExpenseVerificationStatus,
  VerificationDecision,
} from '../generated/prisma/enums.js';
import {
  expensesAwaitingVerification,
  expensesInReview,
  hasActiveExpense,
  type SubmissionExpense,
} from './expense-report-submission-rules.js';

function expense(
  overrides: Partial<SubmissionExpense> = {},
): SubmissionExpense {
  return {
    id: 1,
    active: true,
    verificationStatus: ExpenseVerificationStatus.VERIFIED,
    verification: { decision: VerificationDecision.ACCEPTED },
    ...overrides,
  };
}

const IN_REVIEW = { decision: VerificationDecision.REVIEW };

describe('expensesInReview (UC-04 4a)', () => {
  it('names the active expenses the engine left in review', () => {
    const expenses = [expense(), expense({ id: 2, verification: IN_REVIEW })];

    expect(expensesInReview(expenses)).toEqual([2]);
  });

  it('ignores an inactive expense in review', () => {
    const expenses = [
      expense({ id: 2, active: false, verification: IN_REVIEW }),
    ];

    expect(expensesInReview(expenses)).toEqual([]);
  });

  it('does not count an alert as review: UC-05 handles it', () => {
    const alert = expense({
      verification: { decision: VerificationDecision.ALERT },
    });

    expect(expensesInReview([alert])).toEqual([]);
  });
});

describe('expensesAwaitingVerification (UC-04 precondition)', () => {
  it('names the active expenses still waiting for the engine', () => {
    const pending = expense({
      id: 3,
      verificationStatus: ExpenseVerificationStatus.PENDING,
      verification: null,
    });

    expect(expensesAwaitingVerification([expense(), pending])).toEqual([3]);
  });
});

describe('hasActiveExpense (UC-04 precondition)', () => {
  it('is false when every expense is inactive', () => {
    expect(hasActiveExpense([expense({ active: false })])).toBe(false);
  });

  it('is true with one active expense', () => {
    expect(hasActiveExpense([expense()])).toBe(true);
  });
});
