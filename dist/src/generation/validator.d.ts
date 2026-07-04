import type { Context } from 'aws-lambda';
export interface ValidateInput {
    specContent: string;
    contentType: 'application/json' | 'application/yaml';
    providerId: string;
    specTitle: string;
}
export interface ValidateOutput {
    specId: string;
    s3Key: string;
    contentType: string;
    fileSizeBytes: number;
    providerId: string;
    specTitle: string;
    /** 'openapi3' for OpenAPI 3.x specs, 'swagger2' for Swagger 2.x specs */
    specVersion: 'openapi3' | 'swagger2';
}
export interface ValidationResult {
    valid: boolean;
    errors: Array<{
        line?: number;
        message: string;
    }>;
}
export declare function handler(event: ValidateInput, context: Context): Promise<ValidateOutput>;
/**
 * Validate an OpenAPI 3.x specification.
 * Uses @readme/openapi-parser for full schema validation.
 *
 * Requirement 4.1: validate within 5 seconds
 */
export declare function validateOpenApiSpec(specContent: string, contentType: string): Promise<ValidationResult>;
//# sourceMappingURL=validator.d.ts.map