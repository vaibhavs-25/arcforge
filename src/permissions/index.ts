// ---------------------------------------------------------------------------
// Permissions module — public exports
// ---------------------------------------------------------------------------

export { evaluatePolicy } from './policyEngine.js';
export { matchesCapabilityPattern, evaluateConditions } from './policyEngine.js';
export type { PolicyEvaluationResult, EvaluationContext } from './policyEngine.js';
export {
  createPolicy,
  getPolicyById,
  listPolicies,
  updatePolicy,
  deletePolicy,
  getApplicablePolicies,
} from './policyRepository.js';
export type { PolicyRow, PolicyCondition, CreatePolicyInput, UpdatePolicyInput } from './policyRepository.js';
