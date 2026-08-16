import { describe, it, expect } from 'vitest';
import { wouldExceedVelocity } from '../../src/common/velocity.js';

describe('wouldExceedVelocity - count', () => {
  const limit = { windowSeconds: 3600, maxCount: 5 };

  it('allows up to the count limit', () => {
    expect(wouldExceedVelocity({ amount: 0, count: 4 }, 0, limit).exceeded).toBe(false);
  });

  it('denies the call that would exceed the count limit', () => {
    expect(wouldExceedVelocity({ amount: 0, count: 5 }, 0, limit).exceeded).toBe(true);
  });
});

describe('wouldExceedVelocity - amount', () => {
  const limit = { windowSeconds: 86400, maxAmount: 500 };

  it('allows a call within the cumulative budget', () => {
    expect(wouldExceedVelocity({ amount: 400, count: 3 }, 50, limit).exceeded).toBe(false);
  });

  it('denies a call that pushes cumulative spend over the budget', () => {
    expect(wouldExceedVelocity({ amount: 480, count: 3 }, 50, limit).exceeded).toBe(true);
  });

  // The community's example: many small charges must not bypass a small cap.
  it('blocks death-by-a-thousand-small-calls (201 x $49 vs a $50 window)', () => {
    // Two $49 calls already made this window; a $50 window budget is now spent.
    const usage = { amount: 98, count: 2 };
    const limit50 = { windowSeconds: 60, maxAmount: 50 };
    expect(wouldExceedVelocity(usage, 49, limit50).exceeded).toBe(true);
  });
});
