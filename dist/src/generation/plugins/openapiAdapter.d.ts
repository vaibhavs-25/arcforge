import { InputAdapter, InputValidationResult } from './base.js';
import { EndpointDefinition } from '../parser.js';
import { ToolDefinition } from '../mcpGenerator.js';
export declare class OpenApiAdapter extends InputAdapter {
    /**
     * Validate that the OpenAPI specification is valid.
     */
    validateInput(source: string, contentType: string): Promise<InputValidationResult>;
    /**
     * Extract endpoints from the OpenAPI specification.
     */
    extractEndpoints(source: string): Promise<EndpointDefinition[]>;
    /**
     * Produce normalized tool descriptors from the OpenAPI specification.
     */
    produceToolDescriptors(source: string): Promise<ToolDefinition[]>;
}
//# sourceMappingURL=openapiAdapter.d.ts.map