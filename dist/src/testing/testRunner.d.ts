import type postgres from 'postgres';
export interface TestRunReport {
    id: string;
    capabilityId: string;
    testType: 'api_validation' | 'mcp_compliance';
    status: 'passed' | 'failed' | 'error';
    report: Record<string, unknown>;
    createdAt: Date;
}
/**
 * Execute a test call against the capability's external API endpoint and validate the response
 * against the capability's defined output JSON schema.
 */
export declare function runApiValidationTest(sql: postgres.Sql, capabilityId: string, organizationId: string, inputParams: Record<string, unknown>, forwardHeaders?: Record<string, string>): Promise<{
    status: 'passed' | 'failed' | 'error';
    report: Record<string, unknown>;
}>;
/**
 * Validate compliance of a capability's metadata with the Model Context Protocol (MCP) tool schema specifications.
 */
export declare function runMcpComplianceTest(sql: postgres.Sql, capabilityId: string, organizationId: string): Promise<{
    status: 'passed' | 'failed' | 'error';
    report: Record<string, unknown>;
}>;
/**
 * Fetch the latest test run report for a capability.
 */
export declare function getLatestTestReport(sql: postgres.Sql, capabilityId: string, organizationId: string): Promise<TestRunReport | null>;
//# sourceMappingURL=testRunner.d.ts.map