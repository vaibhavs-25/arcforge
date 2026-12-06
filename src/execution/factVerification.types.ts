// ---------------------------------------------------------------------------
// Types for the fact-verification stage. Kept in their own module so the stage
// and its callers can import the shapes without pulling in the stage's logic.
// ---------------------------------------------------------------------------

import type { ErrorCodeValue } from '../common/errors.js';
import type { FactRule } from '../permissions/factRule.js';
import type { FactResolving } from '../factsource/factResolver.js';

/** The outcome of running fact verification for a capability's rules. */
export type FactVerdict =
  | { kind: 'pass' }
  | { kind: 'deny'; code: ErrorCodeValue; reason: string }
  | { kind: 'review'; reason: string };

export interface FactVerificationInput {
  /** The capability's parsed fact rules (already normalized to FactRule[]). */
  factRules: FactRule[];
  /** The normalized request params. */
  params: Record<string, unknown>;
  /** The caller/auth context exposed to `context` operands. */
  context: Record<string, unknown>;
  /** Override the injected resolver (tests). */
  resolver?: FactResolving | null;
}
