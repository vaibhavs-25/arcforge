import type { Context } from 'aws-lambda';
export interface ParseInput {
    specId: string;
    s3Key: string;
    contentType: string;
    fileSizeBytes: number;
    providerId: string;
    specTitle: string;
}
export interface ParseOutput {
    specId: string;
    parsedModelS3Key: string;
    providerId: string;
    specTitle: string;
    endpointCount: number;
}
/** Internal AST for a parsed OpenAPI spec */
export interface ParsedSpec {
    title: string;
    version: string;
    description: string;
    servers: ServerDefinition[];
    endpoints: EndpointDefinition[];
    securitySchemes: Record<string, SecurityScheme>;
    schemas: Record<string, unknown>;
}
export interface ServerDefinition {
    url: string;
    description?: string;
}
export interface EndpointDefinition {
    path: string;
    method: string;
    operationId?: string;
    summary?: string;
    description?: string;
    parameters: ParameterDefinition[];
    requestBody?: RequestBodyDefinition;
    responses: Record<string, ResponseDefinition>;
    security: SecurityRequirement[];
    tags: string[];
}
export interface ParameterDefinition {
    name: string;
    in: 'query' | 'header' | 'path' | 'cookie';
    required: boolean;
    schema: Record<string, unknown>;
    description?: string;
    example?: unknown;
}
export interface RequestBodyDefinition {
    required: boolean;
    content: Record<string, {
        schema: Record<string, unknown>;
    }>;
    description?: string;
}
export interface ResponseDefinition {
    description: string;
    content?: Record<string, {
        schema: Record<string, unknown>;
    }>;
}
export interface SecurityScheme {
    type: string;
    scheme?: string;
    bearerFormat?: string;
    name?: string;
    in?: string;
    flows?: Record<string, unknown>;
}
export type SecurityRequirement = Record<string, string[]>;
export declare function handler(event: ParseInput, context: Context): Promise<ParseOutput>;
/**
 * Parse an OpenAPI spec string into the internal ParsedSpec AST.
 *
 * Requirement 4.3: extract all endpoints, schemas, security, parameters
 * Requirement 11.1: parse OpenAPI 3.0 and 3.1 specs faithfully
 */
export declare function parseOpenApiSpec(specContent: string): Promise<ParsedSpec>;
/**
 * Serialize ParsedSpec back to an OpenAPI-compatible JSON structure.
 *
 * Requirement 11.3: produce internal AST serializable back to OpenAPI format
 */
export declare function serializeToOpenApi(parsed: ParsedSpec): Record<string, unknown>;
//# sourceMappingURL=parser.d.ts.map