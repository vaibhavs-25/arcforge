import { InputAdapter, type InputValidationResult } from './base.js';
import type { EndpointDefinition } from '../parser.js';
interface Swagger2Spec {
    swagger: string;
    info: {
        title: string;
        version: string;
        description?: string;
    };
    host?: string;
    basePath?: string;
    schemes?: string[];
    consumes?: string[];
    produces?: string[];
    paths: Record<string, Swagger2PathItem>;
    definitions?: Record<string, unknown>;
    securityDefinitions?: Record<string, Swagger2SecurityDef>;
    security?: Swagger2SecurityRequirement[];
}
interface Swagger2PathItem {
    get?: Swagger2Operation;
    post?: Swagger2Operation;
    put?: Swagger2Operation;
    patch?: Swagger2Operation;
    delete?: Swagger2Operation;
    head?: Swagger2Operation;
    options?: Swagger2Operation;
    parameters?: Swagger2Parameter[];
}
interface Swagger2Operation {
    operationId?: string;
    summary?: string;
    description?: string;
    tags?: string[];
    parameters?: Swagger2Parameter[];
    responses?: Record<string, Swagger2Response>;
    security?: Swagger2SecurityRequirement[];
    consumes?: string[];
    produces?: string[];
}
interface Swagger2Parameter {
    name: string;
    in: 'query' | 'path' | 'header' | 'body' | 'formData';
    required?: boolean;
    description?: string;
    schema?: Record<string, unknown>;
    type?: string;
    format?: string;
    default?: unknown;
    enum?: unknown[];
}
interface Swagger2Response {
    description?: string;
    schema?: Record<string, unknown>;
}
interface Swagger2SecurityDef {
    type: 'apiKey' | 'basic' | 'oauth2';
    in?: 'query' | 'header';
    name?: string;
}
type Swagger2SecurityRequirement = Record<string, string[]>;
export declare class SwaggerAdapter extends InputAdapter {
    /**
     * Validate that the source is a valid Swagger 2.x document.
     * Checks for `swagger: "2.0"` key and required top-level fields.
     */
    validateInput(source: string, _contentType: string): Promise<InputValidationResult>;
    /**
     * Extract raw endpoint objects (Swagger 2.x operation objects).
     */
    extractEndpoints(source: string): Promise<unknown[]>;
    /**
     * Produce normalized EndpointDefinition objects (same shape as OpenAPI adapter output).
     */
    produceToolDescriptors(source: string): Promise<EndpointDefinition[]>;
}
/**
 * Convert a Swagger 2.x spec into an array of EndpointDefinition objects
 * compatible with the OpenAPI 3.x processing pipeline.
 */
export declare function swagger2ToEndpoints(spec: Swagger2Spec): EndpointDefinition[];
/**
 * Detect if a raw spec string is a Swagger 2.x document.
 * Returns true if the parsed object has `swagger: "2.x"`.
 */
export declare function isSwagger2Spec(source: string): boolean;
export {};
//# sourceMappingURL=swaggerAdapter.d.ts.map