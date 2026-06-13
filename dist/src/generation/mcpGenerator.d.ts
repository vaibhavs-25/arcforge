import type { Context } from 'aws-lambda';
import type { ParsedSpec, EndpointDefinition, ParameterDefinition } from './parser.js';
export interface GenerateInput {
    specId: string;
    parsedModelS3Key: string;
    providerId: string;
    specTitle: string;
    endpointCount: number;
}
export interface GenerateOutput {
    specId: string;
    mcpServerS3Key: string;
    providerId: string;
    specTitle: string;
    toolCount: number;
    endpointCount: number;
}
export declare function handler(event: GenerateInput, context: Context): Promise<GenerateOutput>;
/**
 * Generate a Model Context Protocol (MCP) server wrapper from the parsed spec.
 *
 * Requirements:
 *   5.1 — one tool per endpoint, auto-named from operationId or path+method
 *   5.2 — generate input schemas from OpenAPI request parameters
 *   5.3 — map security schemes to MCP auth
 *   5.4 — embed server base URL
 *   5.5 — inline JSON examples
 *   5.6 — export tool list metadata
 *   5.7 — deterministic output (same spec ↦ same code)
 */
export declare function generateMcpServer(spec: ParsedSpec): string;
export interface ToolDefinition {
    name: string;
    description: string;
    path: string;
    method: string;
    parameters: ParameterDefinition[];
    hasRequestBody: boolean;
    inputSchema: Record<string, unknown>;
    security: Record<string, string[]>[];
    /** Heuristic risk classification: 'low' | 'medium' | 'high' */
    risk_level: string;
    /** True when risk is high or policy requires human approval before execution */
    requires_approval: boolean;
}
/**
 * Classify the risk level of an endpoint using heuristic rules.
 *
 * Rules (in priority order):
 *   1. DELETE → always high
 *   2. POST/PATCH/PUT with financial keywords in path or params → medium
 *   3. GET/HEAD/OPTIONS → low
 *   4. All other POST/PATCH/PUT → medium
 *   5. Default → low
 */
export declare function classifyRisk(endpoint: EndpointDefinition): {
    risk_level: string;
    requires_approval: boolean;
};
/**
 * Generate a tool definition for a single endpoint.
 *
 * Requirement 5.1: tool name derived from operationId or path+method
 */
export declare function generateToolDefinition(endpoint: EndpointDefinition, _spec: ParsedSpec): ToolDefinition;
//# sourceMappingURL=mcpGenerator.d.ts.map