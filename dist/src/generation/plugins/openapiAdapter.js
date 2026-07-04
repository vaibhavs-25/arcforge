// ---------------------------------------------------------------------------
// OpenAPI 3.x Input Adapter concrete plugin implementation
// Requirement 15.3: OpenAPI input adapter
// ---------------------------------------------------------------------------
import { InputAdapter } from './base.js';
import { validateOpenApiSpec } from '../validator.js';
import { parseOpenApiSpec } from '../parser.js';
import { generateToolDefinition } from '../mcpGenerator.js';
export class OpenApiAdapter extends InputAdapter {
    /**
     * Validate that the OpenAPI specification is valid.
     */
    async validateInput(source, contentType) {
        const result = await validateOpenApiSpec(source, contentType);
        return {
            valid: result.valid,
            errors: result.errors.map((e) => `Line ${e.line ?? '?'}: ${e.message}`),
        };
    }
    /**
     * Extract endpoints from the OpenAPI specification.
     */
    async extractEndpoints(source) {
        const parsedSpec = await parseOpenApiSpec(source);
        return parsedSpec.endpoints;
    }
    /**
     * Produce normalized tool descriptors from the OpenAPI specification.
     */
    async produceToolDescriptors(source) {
        const parsedSpec = await parseOpenApiSpec(source);
        return parsedSpec.endpoints.map((ep) => generateToolDefinition(ep, parsedSpec));
    }
}
//# sourceMappingURL=openapiAdapter.js.map