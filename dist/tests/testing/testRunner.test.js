import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runApiValidationTest, runMcpComplianceTest, getLatestTestReport, } from '../../src/testing/testRunner.js';
// Setup fetch mock
const mockFetch = vi.fn();
const originalFetch = globalThis.fetch;
describe('testing/testRunner', () => {
    beforeEach(() => {
        mockFetch.mockReset();
        globalThis.fetch = mockFetch;
    });
    afterEach(() => {
        globalThis.fetch = originalFetch;
    });
    describe('runMcpComplianceTest', () => {
        it('passes validation for compliant capabilities', async () => {
            const mockCapability = {
                id: 'cap-1',
                provider_id: 'org-1',
                name: 'get_user_profile',
                description: 'Retrieves user profile details.',
                input_schema: {
                    type: 'object',
                    properties: {
                        userId: { type: 'string' },
                    },
                    required: ['userId'],
                },
                risk_level: 'low',
                requires_approval: false,
            };
            const sql = vi.fn()
                .mockResolvedValueOnce([mockCapability]) // getCapabilityById check
                .mockResolvedValueOnce([]); // insert into test_runs
            const res = await runMcpComplianceTest(sql, 'cap-1', 'org-1');
            expect(res.status).toBe('passed');
            expect(res.report.errors).toHaveLength(0);
            expect(sql).toHaveBeenCalledTimes(2);
        });
        it('fails validation for non-compliant capabilities (invalid name, too long description)', async () => {
            const mockCapability = {
                id: 'cap-2',
                provider_id: 'org-1',
                name: 'get-user-profile!', // invalid chars
                description: 'a'.repeat(205), // too long
                input_schema: {
                    type: 'string', // must be object
                },
                risk_level: 'invalid-risk', // invalid risk
                requires_approval: false,
            };
            const sql = vi.fn()
                .mockResolvedValueOnce([mockCapability]) // getCapabilityById check
                .mockResolvedValueOnce([]); // insert into test_runs
            const res = await runMcpComplianceTest(sql, 'cap-2', 'org-1');
            expect(res.status).toBe('failed');
            expect(res.report.errors.length).toBeGreaterThan(0);
        });
    });
    describe('runApiValidationTest', () => {
        it('passes when endpoint returns 2xx and valid JSON schema', async () => {
            const mockCapability = {
                id: 'cap-3',
                provider_id: 'org-1',
                name: 'test_endpoint',
                description: 'Desc',
                input_schema: { type: 'object', properties: {} },
                output_schema: {
                    type: 'object',
                    properties: {
                        success: { type: 'boolean' },
                    },
                    required: ['success'],
                },
                invocation_method: {
                    path: '/test',
                    baseUrl: 'https://api.example.com',
                    method: 'POST',
                    parameters: [],
                    hasRequestBody: true,
                },
            };
            const sql = vi.fn()
                .mockResolvedValueOnce([mockCapability]) // getCapabilityById
                .mockResolvedValueOnce([]) // getLatestActiveVersion (returns empty, fallback to capability schemas)
                .mockResolvedValueOnce([]); // insert test_runs
            mockFetch.mockResolvedValueOnce({
                ok: true,
                status: 200,
                text: () => Promise.resolve('{"success": true}'),
            });
            const res = await runApiValidationTest(sql, 'cap-3', 'org-1', {});
            expect(res.status).toBe('passed');
            expect(res.report.responseStatus).toBe(200);
            expect(res.report.errors).toHaveLength(0);
        });
        it('fails when endpoint response fails schema validation', async () => {
            const mockCapability = {
                id: 'cap-4',
                provider_id: 'org-1',
                name: 'test_endpoint',
                description: 'Desc',
                input_schema: { type: 'object', properties: {} },
                output_schema: {
                    type: 'object',
                    properties: {
                        success: { type: 'boolean' },
                    },
                    required: ['success'],
                },
                invocation_method: {
                    path: '/test',
                    baseUrl: 'https://api.example.com',
                    method: 'POST',
                    parameters: [],
                    hasRequestBody: true,
                },
            };
            const sql = vi.fn()
                .mockResolvedValueOnce([mockCapability])
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([]);
            mockFetch.mockResolvedValueOnce({
                ok: true,
                status: 200,
                text: () => Promise.resolve('{"success": "not-a-boolean"}'),
            });
            const res = await runApiValidationTest(sql, 'cap-4', 'org-1', {});
            expect(res.status).toBe('failed');
            expect(res.report.errors.length).toBeGreaterThan(0);
        });
    });
    describe('getLatestTestReport', () => {
        it('returns null if capability not owned by organization', async () => {
            const sql = vi.fn().mockResolvedValueOnce([]); // capCheck empty
            const report = await getLatestTestReport(sql, 'cap-5', 'org-1');
            expect(report).toBeNull();
        });
        it('returns latest report details', async () => {
            const mockReport = {
                id: 'rep-1',
                capability_id: 'cap-6',
                test_type: 'api_validation',
                status: 'passed',
                report: { status: 200 },
                created_at: new Date(),
            };
            const sql = vi.fn()
                .mockResolvedValueOnce([{ exists: 1 }]) // capCheck exists
                .mockResolvedValueOnce([mockReport]); // select test_runs
            const report = await getLatestTestReport(sql, 'cap-6', 'org-1');
            expect(report).not.toBeNull();
            expect(report.status).toBe('passed');
            expect(report.testType).toBe('api_validation');
        });
    });
});
//# sourceMappingURL=testRunner.test.js.map