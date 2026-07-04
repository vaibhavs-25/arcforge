import { describe, it, expect, vi } from 'vitest';
import { evaluatePolicy, matchesCapabilityPattern, evaluateConditions, } from '../../src/permissions/policyEngine.js';
import { PolicyDecision } from '../../src/common/constants.js';
function makeSql(policies = []) {
    const fn = vi.fn().mockResolvedValue(policies);
    return fn;
}
describe('policyEngine - matchesCapabilityPattern', () => {
    it('matches exactly', () => {
        expect(matchesCapabilityPattern('get_user', 'get_user')).toBe(true);
        expect(matchesCapabilityPattern('get_user', 'get_posts')).toBe(false);
    });
    it('handles wildcard *', () => {
        expect(matchesCapabilityPattern('*', 'get_user')).toBe(true);
        expect(matchesCapabilityPattern('refund_*', 'refund_payment')).toBe(true);
        expect(matchesCapabilityPattern('refund_*', 'charge_payment')).toBe(false);
    });
    it('handles wildcard ?', () => {
        expect(matchesCapabilityPattern('get_use?', 'get_user')).toBe(true);
        expect(matchesCapabilityPattern('get_use?', 'get_users')).toBe(false);
    });
});
describe('policyEngine - evaluateConditions', () => {
    it('returns true for empty conditions', () => {
        expect(evaluateConditions([], {})).toBe(true);
    });
    it('evaluates eq and neq', () => {
        expect(evaluateConditions([{ field: 'amount', operator: 'eq', value: 100 }], { amount: 100 })).toBe(true);
        expect(evaluateConditions([{ field: 'amount', operator: 'eq', value: 100 }], { amount: 200 })).toBe(false);
        expect(evaluateConditions([{ field: 'amount', operator: 'neq', value: 100 }], { amount: 200 })).toBe(true);
    });
    it('evaluates comparisons (lt, lte, gt, gte)', () => {
        const params = { amount: 100 };
        expect(evaluateConditions([{ field: 'amount', operator: 'lt', value: 200 }], params)).toBe(true);
        expect(evaluateConditions([{ field: 'amount', operator: 'lt', value: 50 }], params)).toBe(false);
        expect(evaluateConditions([{ field: 'amount', operator: 'lte', value: 100 }], params)).toBe(true);
        expect(evaluateConditions([{ field: 'amount', operator: 'gt', value: 50 }], params)).toBe(true);
        expect(evaluateConditions([{ field: 'amount', operator: 'gte', value: 100 }], params)).toBe(true);
    });
    it('coerces numeric strings for ordering comparisons (query/path params)', () => {
        // Params arriving as strings ("600") must still compare numerically
        // against numeric policy thresholds — otherwise a guardrail silently fails.
        expect(evaluateConditions([{ field: 'amount', operator: 'gt', value: 500 }], { amount: '600' })).toBe(true);
        expect(evaluateConditions([{ field: 'amount', operator: 'gt', value: 500 }], { amount: '400' })).toBe(false);
        expect(evaluateConditions([{ field: 'amount', operator: 'lte', value: 500 }], { amount: '500' })).toBe(true);
        // String value on the policy side is coerced too.
        expect(evaluateConditions([{ field: 'amount', operator: 'gte', value: '1000' }], { amount: 1500 })).toBe(true);
        // Non-numeric strings do not match (comparison is false, not a throw).
        expect(evaluateConditions([{ field: 'amount', operator: 'gt', value: 500 }], { amount: 'abc' })).toBe(false);
    });
    it('evaluates in and not_in', () => {
        expect(evaluateConditions([{ field: 'status', operator: 'in', value: ['active', 'pending'] }], { status: 'active' })).toBe(true);
        expect(evaluateConditions([{ field: 'status', operator: 'in', value: ['active', 'pending'] }], { status: 'failed' })).toBe(false);
        expect(evaluateConditions([{ field: 'status', operator: 'not_in', value: ['active', 'pending'] }], { status: 'failed' })).toBe(true);
    });
    it('supports dot notation nested path', () => {
        expect(evaluateConditions([{ field: 'user.profile.age', operator: 'gt', value: 18 }], { user: { profile: { age: 25 } } })).toBe(true);
        expect(evaluateConditions([{ field: 'user.profile.age', operator: 'gt', value: 18 }], { user: { profile: { age: 16 } } })).toBe(false);
    });
});
describe('policyEngine - evaluatePolicy', () => {
    it('returns NO_POLICY if no policies are configured', async () => {
        const sql = makeSql([]);
        const res = await evaluatePolicy(sql, {
            organizationId: 'org-1',
            agentId: 'agent-1',
            capabilityName: 'get_user',
            parameters: {},
        });
        expect(res.decision).toBe(PolicyDecision.NO_POLICY);
        expect(res.matchedPolicyId).toBeNull();
    });
    it('evaluates policy matches and priority (deny takes precedence)', async () => {
        const policies = [
            {
                id: 'policy-allow',
                capability_pattern: '*',
                effect: 'allow',
                requires_approval: false,
                conditions: [],
            },
            {
                id: 'policy-deny',
                capability_pattern: 'delete_*',
                effect: 'deny',
                requires_approval: false,
                conditions: [],
            },
        ];
        const sql = makeSql(policies);
        // Allowing general path
        const resAllow = await evaluatePolicy(sql, {
            organizationId: 'org-1',
            agentId: 'agent-1',
            capabilityName: 'get_user',
            parameters: {},
        });
        expect(resAllow.decision).toBe(PolicyDecision.ALLOW);
        expect(resAllow.matchedPolicyId).toBe('policy-allow');
        // Denying delete path
        const resDeny = await evaluatePolicy(sql, {
            organizationId: 'org-1',
            agentId: 'agent-1',
            capabilityName: 'delete_user',
            parameters: {},
        });
        expect(resDeny.decision).toBe(PolicyDecision.DENY);
        expect(resDeny.matchedPolicyId).toBe('policy-deny');
    });
    it('evaluates APPROVAL_REQUIRED correctly', async () => {
        const policies = [
            {
                id: 'policy-approval',
                capability_pattern: 'transfer_*',
                effect: 'allow',
                requires_approval: true,
                conditions: [{ field: 'amount', operator: 'gt', value: 1000 }],
            },
        ];
        const sql = makeSql(policies);
        // Under amount limit -> no policy matches (returns NO_POLICY)
        const resNoPolicy = await evaluatePolicy(sql, {
            organizationId: 'org-1',
            agentId: 'agent-1',
            capabilityName: 'transfer_funds',
            parameters: { amount: 500 },
        });
        expect(resNoPolicy.decision).toBe(PolicyDecision.NO_POLICY);
        // Over amount limit -> matches approval required
        const resApproval = await evaluatePolicy(sql, {
            organizationId: 'org-1',
            agentId: 'agent-1',
            capabilityName: 'transfer_funds',
            parameters: { amount: 2000 },
        });
        expect(resApproval.decision).toBe(PolicyDecision.APPROVAL_REQUIRED);
        expect(resApproval.matchedPolicyId).toBe('policy-approval');
    });
});
//# sourceMappingURL=policyEngine.test.js.map