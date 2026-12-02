// Tests of the dashboard period rules (UC-08 step 3, RN24, D46).
import {
  isValidPeriod,
  previousPeriod,
  resolvePeriod,
  toInstantRange,
} from './dashboard-period.js';

describe('resolvePeriod (RN24)', () => {
  it('defaults to the current month up to yesterday', () => {
    expect(resolvePeriod('2026-12-15', {})).toEqual({
      from: '2026-12-01',
      to: '2026-12-14',
    });
  });

  it('cuts a requested end that goes past yesterday', () => {
    const period = resolvePeriod('2026-12-15', {
      from: '2026-11-01',
      to: '2026-12-31',
    });

    expect(period.to).toBe('2026-12-14');
  });

  it('keeps a requested end before yesterday', () => {
    const period = resolvePeriod('2026-12-15', {
      from: '2026-10-01',
      to: '2026-10-31',
    });

    expect(period).toEqual({ from: '2026-10-01', to: '2026-10-31' });
  });

  it('on the first of the month defaults to the whole previous month', () => {
    expect(resolvePeriod('2026-12-01', {})).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });
});

describe('isValidPeriod (UC-08 step 3)', () => {
  it('rejects a period that ends before it starts', () => {
    expect(isValidPeriod({ from: '2026-11-10', to: '2026-11-09' })).toBe(false);
  });
});

describe('previousPeriod (UC-08 step 2)', () => {
  it('is the same number of days right before', () => {
    expect(previousPeriod({ from: '2026-11-01', to: '2026-11-30' })).toEqual({
      from: '2026-10-02',
      to: '2026-10-31',
    });
  });
});

describe('toInstantRange', () => {
  it('starts and ends at midnight in Argentina (03:00 UTC)', () => {
    const range = toInstantRange({ from: '2026-11-01', to: '2026-11-30' });

    expect([range.start.toISOString(), range.end.toISOString()]).toEqual([
      '2026-11-01T03:00:00.000Z',
      '2026-12-01T03:00:00.000Z',
    ]);
  });
});
