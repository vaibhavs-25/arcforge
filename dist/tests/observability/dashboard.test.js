import { describe, it, expect, vi } from 'vitest';
import { getActiveAgentsSummary, getAgentTimeline, getCapabilityUsageStats, getBlockedInvocations, } from '../../src/observability/repository.js';
function makeSql(rows = [], countValue = 0) {
    const fn = vi.fn((strings, ..._values) => {
        // If the query contains COUNT, return the count structure
        const query = strings.join(' ').toLowerCase();
        if (query.includes('select count(*)') && countValue !== undefined) {
            return Promise.resolve([{ total: countValue }]);
        }
        return Promise.resolve(rows);
    });
    return fn;
}
describe('observability/repository', () => {
    it('getActiveAgentsSummary returns formatted summaries', async () => {
        const mockRows = [
            {
                agent_id: 'agent-1',
                total_calls: 10,
                success_calls: 8,
                failed_calls: 2,
                last_active: new Date('2026-06-13T12:00:00Z'),
            },
        ];
        const sql = makeSql(mockRows);
        const summaries = await getActiveAgentsSummary(sql, 'org-1');
        expect(summaries).toHaveLength(1);
        expect(summaries[0]).toEqual({
            agentId: 'agent-1',
            totalCalls: 10,
            successCalls: 8,
            failedCalls: 2,
            lastActive: mockRows[0].last_active,
        });
    });
    it('getAgentTimeline retrieves paginated agent calls', async () => {
        const mockRows = [
            {
                id: 'rec-1',
                capability_id: 'cap-1',
                capability_name: 'test-cap',
                version_number: 1,
                status: 'success',
                latency_ms: 120,
                error_code: null,
                policy_decision: 'allow',
                parameters: { param1: 'val1' },
                invoked_at: new Date('2026-06-13T12:05:00Z'),
            },
        ];
        const sql = makeSql(mockRows, 1);
        const timeline = await getAgentTimeline(sql, 'org-1', 'agent-1', 1, 10);
        expect(timeline.total).toBe(1);
        expect(timeline.rows).toHaveLength(1);
        expect(timeline.rows[0].capabilityName).toBe('test-cap');
        expect(timeline.rows[0].status).toBe('success');
    });
    it('getCapabilityUsageStats returns stats and correct reliability', async () => {
        const sql = vi.fn()
            .mockResolvedValueOnce([{ exists: 1 }]) // ownership check passes
            .mockResolvedValueOnce([
            {
                total_calls: 100,
                success_calls: 95,
                failed_calls: 5,
                avg_latency: 150.4,
            },
        ]); // stats query
        const stats = await getCapabilityUsageStats(sql, 'org-1', 'cap-1');
        expect(stats).not.toBeNull();
        expect(stats.totalCalls).toBe(100);
        expect(stats.avgLatencyMs).toBe(150.4);
        expect(stats.reliabilityScore).toBe(0.95);
    });
    it('getBlockedInvocations retrieves rejected/denied calls', async () => {
        const mockRows = [
            {
                id: 'rec-2',
                capability_id: 'cap-2',
                capability_name: 'delete-user',
                agent_id: 'agent-bad',
                policy_decision: 'deny',
                parameters: {},
                error_code: 'POLICY_DENIED',
                invoked_at: new Date('2026-06-13T12:10:00Z'),
            },
        ];
        const sql = makeSql(mockRows, 1);
        const blocked = await getBlockedInvocations(sql, 'org-1', 1, 10);
        expect(blocked.total).toBe(1);
        expect(blocked.rows).toHaveLength(1);
        expect(blocked.rows[0].policyDecision).toBe('deny');
    });
});
//# sourceMappingURL=dashboard.test.js.map