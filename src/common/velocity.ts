// ---------------------------------------------------------------------------
// Velocity / cumulative limits — stops "death by a thousand small calls".
//
// The gap this closes (raised by the community): a per-transaction cap like
// "deny amount > $500" is trivially bypassed by splitting one big charge into
// many small ones. 201 charges of $49 total $9,849 and every single call passes
// the per-transaction check.
//
// Fix: a policy can declare a rolling window budget (max total amount and/or max
// call count over N seconds). Before allowing a call, we add the current call to
// the usage already seen in the window and deny if it would exceed the budget.
// ---------------------------------------------------------------------------

import type postgres from 'postgres';

export interface VelocityLimit {
  /** Rolling window length in seconds (e.g. 86400 for a daily budget). */
  windowSeconds: number;
  /** Maximum cumulative amount allowed in the window (optional). */
  maxAmount?: number;
  /** Maximum number of calls allowed in the window (optional). */
  maxCount?: number;
  /** Dot-path into the parameters holding the amount (e.g. "_body.amount"). */
  amountField?: string;
}

export interface VelocityUsage {
  /** Cumulative amount already spent in the window (successful calls). */
  amount: number;
  /** Number of calls already made in the window. */
  count: number;
}

export interface VelocityCheck {
  exceeded: boolean;
  reason?: string;
}

/**
 * Pure decision: given prior usage in the window, the current call's amount, and
 * the limit, would this call breach the budget? The current call is counted, so
 * a maxCount of 5 allows the 5th call and denies the 6th.
 */
export function wouldExceedVelocity(
  usage: VelocityUsage,
  currentAmount: number,
  limit: VelocityLimit,
): VelocityCheck {
  if (limit.maxCount !== undefined && usage.count + 1 > limit.maxCount) {
    return {
      exceeded: true,
      reason: `Rate limit: ${limit.maxCount} calls per ${limit.windowSeconds}s already reached`,
    };
  }
  if (limit.maxAmount !== undefined && usage.amount + currentAmount > limit.maxAmount) {
    return {
      exceeded: true,
      reason: `Spend limit: ${usage.amount + currentAmount} exceeds ${limit.maxAmount} over ${limit.windowSeconds}s`,
    };
  }
  return { exceeded: false };
}

/**
 * Read cumulative usage for an agent + capability within the rolling window,
 * from the successful invocation records.
 */
export async function getWindowUsage(
  sql: postgres.Sql,
  params: { capabilityId: string; agentId: string; windowSeconds: number },
): Promise<VelocityUsage> {
  const rows = await sql<{ total_amount: string | null; total_count: string }[]>`
    SELECT
      COALESCE(SUM(amount), 0) AS total_amount,
      COUNT(*)                 AS total_count
    FROM invocation_records
    WHERE capability_id = ${params.capabilityId}
      AND agent_id = ${params.agentId}
      AND status = 'success'
      AND created_at >= NOW() - (${params.windowSeconds} * INTERVAL '1 second')
  `;
  const row = rows[0] ?? { total_amount: '0', total_count: '0' };
  return {
    amount: Number(row.total_amount ?? 0),
    count: Number(row.total_count ?? 0),
  };
}
