// ---------------------------------------------------------------------------
// Swagger 2.x Input Adapter
// Converts Swagger 2.0 / 2.x API specs into the same internal endpoint
// representation used by the OpenAPI 3.x adapter.
//
// Swagger 2.x key differences from OpenAPI 3.x:
//   - Top-level `swagger: "2.0"` key (vs `openapi: "3.x"`)
//   - `host` + `basePath` + `schemes` instead of `servers[]`
//   - `definitions` instead of `components/schemas`
//   - `parameters` at path/operation level with `in: body` for request body
//   - `produces`/`consumes` arrays instead of per-operation content negotiation
//   - Response schemas under `responses.{code}.schema` directly
// ---------------------------------------------------------------------------
import { InputAdapter } from './base.js';
// ---------------------------------------------------------------------------
// Adapter implementation
// ---------------------------------------------------------------------------
export class SwaggerAdapter extends InputAdapter {
    /**
     * Validate that the source is a valid Swagger 2.x document.
     * Checks for `swagger: "2.0"` key and required top-level fields.
     */
    async validateInput(source, _contentType) {
        const errors = [];
        let spec;
        try {
            spec = JSON.parse(source);
        }
        catch {
            // Try YAML — simple key: value detection
            try {
                spec = parseSimpleYaml(source);
            }
            catch {
                errors.push('Unable to parse spec as JSON or YAML');
                return { valid: false, errors };
            }
        }
        if (!spec || typeof spec !== 'object') {
            errors.push('Spec must be a JSON/YAML object');
            return { valid: false, errors };
        }
        const s = spec;
        if (!s['swagger'] || !String(s['swagger']).startsWith('2.')) {
            errors.push(`Expected swagger: "2.x", got: ${JSON.stringify(s['swagger'])}`);
        }
        if (!s['info'] || typeof s['info'] !== 'object') {
            errors.push('Missing required field: info');
        }
        if (!s['paths'] || typeof s['paths'] !== 'object') {
            errors.push('Missing required field: paths');
        }
        return { valid: errors.length === 0, errors };
    }
    /**
     * Extract raw endpoint objects (Swagger 2.x operation objects).
     */
    async extractEndpoints(source) {
        const spec = parseSpec(source);
        return collectOperations(spec);
    }
    /**
     * Produce normalized EndpointDefinition objects (same shape as OpenAPI adapter output).
     */
    async produceToolDescriptors(source) {
        const spec = parseSpec(source);
        return swagger2ToEndpoints(spec);
    }
}
// ---------------------------------------------------------------------------
// Core conversion logic
// ---------------------------------------------------------------------------
/**
 * Convert a Swagger 2.x spec into an array of EndpointDefinition objects
 * compatible with the OpenAPI 3.x processing pipeline.
 */
export function swagger2ToEndpoints(spec) {
    const endpoints = [];
    const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
    for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
        // Path-level parameters (shared across operations)
        const pathParams = pathItem.parameters ?? [];
        for (const method of HTTP_METHODS) {
            const operation = pathItem[method];
            if (!operation)
                continue;
            // Merge path-level + operation-level parameters, operation takes precedence
            const mergedParams = mergeParameters(pathParams, operation.parameters ?? []);
            // Separate body parameters from location-based parameters
            const bodyParam = mergedParams.find((p) => p.in === 'body');
            const locationParams = mergedParams.filter((p) => p.in !== 'body' && p.in !== 'formData');
            const parameters = locationParams.map((p) => ({
                name: p.name,
                in: p.in,
                required: p.required ?? p.in === 'path',
                description: p.description,
                schema: buildParamSchema(p),
                default: p.default,
            }));
            let requestBody;
            if (bodyParam) {
                requestBody = {
                    required: bodyParam.required ?? false,
                    description: bodyParam.description,
                    content: {
                        'application/json': {
                            schema: (bodyParam.schema ?? {}),
                        },
                    },
                };
            }
            // Collect form-data params as a synthetic body
            const formParams = mergedParams.filter((p) => p.in === 'formData');
            if (!requestBody && formParams.length > 0) {
                const formProps = {};
                const formRequired = [];
                for (const fp of formParams) {
                    formProps[fp.name] = buildParamSchema(fp);
                    if (fp.required)
                        formRequired.push(fp.name);
                }
                requestBody = {
                    required: formRequired.length > 0,
                    description: 'Form data parameters',
                    content: {
                        'application/x-www-form-urlencoded': {
                            schema: { type: 'object', properties: formProps, required: formRequired },
                        },
                    },
                };
            }
            // Build response schemas
            const responses = {};
            for (const [code, response] of Object.entries(operation.responses ?? {})) {
                responses[code] = {
                    description: response.description ?? '',
                    schema: response.schema,
                };
            }
            // Security requirements: operation-level overrides spec-level
            const security = operation.security ?? spec.security ?? [];
            endpoints.push({
                path,
                method: method.toUpperCase(),
                operationId: operation.operationId,
                summary: operation.summary,
                description: operation.description,
                tags: operation.tags ?? [],
                parameters,
                requestBody,
                responses,
                security,
            });
        }
    }
    return endpoints;
}
// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function mergeParameters(pathLevel, operationLevel) {
    const merged = new Map();
    for (const p of pathLevel)
        merged.set(`${p.in}:${p.name}`, p);
    for (const p of operationLevel)
        merged.set(`${p.in}:${p.name}`, p); // operation overrides path
    return Array.from(merged.values());
}
function buildParamSchema(p) {
    if (p.schema)
        return p.schema;
    const schema = { type: p.type ?? 'string' };
    if (p.format)
        schema['format'] = p.format;
    if (p.enum)
        schema['enum'] = p.enum;
    if (p.default !== undefined)
        schema['default'] = p.default;
    return schema;
}
function collectOperations(spec) {
    const ops = [];
    const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
    for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
        for (const method of HTTP_METHODS) {
            if (pathItem[method]) {
                ops.push({ path, method, ...pathItem[method] });
            }
        }
    }
    return ops;
}
function parseSpec(source) {
    try {
        return JSON.parse(source);
    }
    catch {
        return parseSimpleYaml(source);
    }
}
/**
 * Minimal YAML parser for Swagger 2.x specs.
 * Only handles simple key:value and uses js-yaml when available.
 * Falls back to JSON.parse on failure.
 */
function parseSimpleYaml(source) {
    // In Lambda environment, js-yaml is available if declared as a dependency.
    // This is a lightweight fallback — the validator.ts uses @readme/openapi-parser
    // which handles YAML properly for OpenAPI 3.x specs.
    try {
        // Dynamic require for optional dependency
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const yaml = require('js-yaml');
        return yaml.load(source);
    }
    catch {
        // If js-yaml isn't available, throw an informative error
        throw new Error('YAML parsing requires the js-yaml package. ' +
            'Submit the spec as JSON or ensure js-yaml is installed.');
    }
}
/**
 * Detect if a raw spec string is a Swagger 2.x document.
 * Returns true if the parsed object has `swagger: "2.x"`.
 */
export function isSwagger2Spec(source) {
    try {
        const parsed = parseSpec(source);
        return typeof parsed?.['swagger'] === 'string' && parsed['swagger'].startsWith('2.');
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=swaggerAdapter.js.map