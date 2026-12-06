// ---------------------------------------------------------------------------
// Fact-verification STAGE — the handler-facing step for server-held facts.
//
// It is ADDITIVE and OPT-IN: a capability with no `fact_rules` never reaches
// here (the handler skips the call), so existing behavior is unchanged. When a
// capability DOES declare fact rules, this stage resolves the facts through the
// injected FactResolver and evaluates every check. It only ever ADDS
// restriction; it never forces ALLOW on its own.
//
//   - a check that fails on resolved values      -> DENY (FACT_CHECK_FAILED).
//   - an operand that cannot be resolved (unknown
//     fact, or missing request/context value)    -> fail closed per the rule's
//                                                   onUnverifiable: Review
//                                                   (default) or DENY
//                                                   (FACT_UNVERIFIABLE).
//   - all checks pass                             -> PASS (pipeline continues).
//
// The resolver is injected via setFactResolver so the core never imports an
// adapter. When no resolver is wired, every fact is `unknown`, so the stage
// fails closed rather than silently passing.
// ---------------------------------------------------------------------------

import { ErrorCode, type ErrorCodeValue } from '../common/errors.js';
import { evaluateFactChecks, type FactRule } from '../permissions/factRule.js';
import { FactResolver, type FactSet } from '../factsource/factResolver.js';

export type FactVerdict =
  | { kind: 'pass' }
  | { kind: 'deny'; code: ErrorCodeValue; reason: string }
  | { kind: 'review'; reason: string };

// ---------------------------------------------------------------------------
// Injected resolver (composition seam — keeps the core free of adapters).
// ---------------------------------------------------------------------------

let injectedResolver: FactResolver | null = null;

/** Wire the FactResolver the stage uses (startup, or a test). null disables it. */
export function setFactResolver(resolver: FactResolver | null): void {
  injectedResolver = resolver;
}

/** The currently-wired resolver, or null. */
export function getFactResolver(): FactResolver | null {
  return injectedResolver;
}

// ---------------------------------------------------------------------------
// The stage
// ---------------------------------------------------------------------------

export interface FactVerificationInput {
  /** The capability's parsed fact rules (already normalized to FactRule[]). */
  factRules: FactRule[];
  /** The normalized request params. */
  params: Record<string, unknown>;
  /** The caller/auth context exposed to `context` operands. */
  context: Record<string, unknown>;
  /** Override the injected resolver (tests). */
  resolver?: FactResolver | null;
}

/**
 * Run fact verification for a capability's rules. Deny outranks review; review
 * outranks pass. Across multiple rules, the first concrete fail denies; an
 * unverifiable rule contributes review or deny per its onUnverifiable.
 */
export async function runFactVerification(input: FactVerificationInput): Promise<FactVerdict> {
  const { factRules, params, context } = input;
  if (!Array.isArray(factRules) || factRules.length === 0) {
    return { kind: 'pass' };
  }

  const resolver = input.resolver !== undefined ? input.resolver : injectedResolver;
  let sawReview: string | null = null;

  for (const rule of factRules) {
    const facts: FactSet = resolver
      ? await resolver.resolve(rule.factLookups ?? [], params)
      : allUnknown(rule);

    const result = evaluateFactChecks(rule.checks, { params, context, facts });

    if (result.kind === 'fail') {
      // A concrete mismatch on resolved values — hard deny.
      return { kind: 'deny', code: ErrorCode.FACT_CHECK_FAILED, reason: result.reason };
    }
    if (result.kind === 'unverifiable') {
      if ((rule.onUnverifiable ?? 'review') === 'deny') {
        return { kind: 'deny', code: ErrorCode.FACT_UNVERIFIABLE, reason: result.reason };
      }
      if (sawReview === null) sawReview = result.reason;
      // keep scanning: a later rule's concrete fail still outranks this review.
    }
  }

  if (sawReview !== null) {
    return { kind: 'review', reason: sawReview };
  }
  return { kind: 'pass' };
}

/** When no resolver is wired, every declared lookup is treated as unknown. */
function allUnknown(rule: FactRule): FactSet {
  const out: FactSet = {};
  for (const lk of rule.factLookups ?? []) {
    out[lk.alias] = { kind: 'unknown', reason: 'no fact resolver configured' };
  }
  return out;
}
