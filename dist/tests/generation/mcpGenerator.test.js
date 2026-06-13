import { describe, it, expect } from 'vitest';
import { classifyRisk } from '../../src/generation/mcpGenerator.js';
import { RiskLevel } from '../../src/common/constants.js';
describe('mcpGenerator - classifyRisk', () => {
    it('classifies DELETE methods as high risk', () => {
        const ep = {
            path: '/v1/users/{id}',
            method: 'DELETE',
            operationId: 'deleteUser',
            summary: 'Delete user',
            description: 'Delete user',
            tags: [],
            parameters: [],
            responses: {},
            security: [],
        };
        const res = classifyRisk(ep);
        expect(res.risk_level).toBe(RiskLevel.HIGH);
        expect(res.requires_approval).toBe(true);
    });
    it('classifies financial endpoints as medium risk', () => {
        const ep = {
            path: '/v1/refunds',
            method: 'POST',
            operationId: 'refundPayment',
            summary: 'Refund a payment',
            description: 'Refund a payment',
            tags: [],
            parameters: [],
            responses: {},
            security: [],
        };
        const res = classifyRisk(ep);
        expect(res.risk_level).toBe(RiskLevel.MEDIUM);
        expect(res.requires_approval).toBe(false);
    });
    it('classifies GET methods as low risk', () => {
        const ep = {
            path: '/v1/users',
            method: 'GET',
            operationId: 'listUsers',
            summary: 'List users',
            description: 'List users',
            tags: [],
            parameters: [],
            responses: {},
            security: [],
        };
        const res = classifyRisk(ep);
        expect(res.risk_level).toBe(RiskLevel.LOW);
        expect(res.requires_approval).toBe(false);
    });
});
//# sourceMappingURL=mcpGenerator.test.js.map