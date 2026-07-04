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

import { InputAdapter, type InputValidationResult } from './base.js';
import type { EndpointDefinition, ParameterDefinition, RequestBodyDefinition } from '../parser.js';

// ---------------------------------------------------------------------------
// Swagger 2.x type definitions (subset we care about)
// ---------------------------------------------------------------------------

interface Swagger2Spec {
  swagger: string;
  info: { title: string; version: string; description?: string };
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

// ---------------------------------------------------------------------------
// Adapter implementation
// ---------------------------------------------------------------------------

export class SwaggerAdapter extends InputAdapter {
  /**
   * Validate that the source is a valid Swagger 2.x document.
   * Checks for `swagger: "2.0"` key and required top-level fields.
   */
  async validateInput(source: string, _contentType: string): Promise<InputValidationResult> {
    const errors: string[] = [];

    let spec: unknown;
    try {
      spec = JSON.parse(source);
    } catch {
      // Try YAML — simple key: value detection
      try {
        spec = parseSimpleYaml(source);
      } catch {
        errors.push('Unable to parse spec as JSON or YAML');
        return { valid: false, errors };
      }
    }

    if (!spec || typeof spec !== 'object') {
      errors.push('Spec must be a JSON/YAML object');
      return { valid: false, errors };
    }

    const s = spec as Record<string, unknown>;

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
  async extractEndpoints(source: string): Promise<unknown[]> {
    const spec = parseSpec(source) as Swagger2Spec;
    return collectOperations(spec);
  }

  /**
   * Produce normalized EndpointDefinition objects (same shape as OpenAPI adapter output).
   */
  async produceToolDescriptors(source: string): Promise<EndpointDefinition[]> {
    const spec = parseSpec(source) as Swagger2Spec;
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
export function swagger2ToEndpoints(spec: Swagger2Spec): EndpointDefinition[] {
  const endpoints: EndpointDefinition[] = [];

  const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const;

  for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
    // Path-level parameters (shared across operations)
    const pathParams = pathItem.parameters ?? [];

    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (!operation) continue;

      // Merge path-level + operation-level parameters, operation takes precedence
      const mergedParams = mergeParameters(pathParams, operation.parameters ?? []);

      // Separate body parameters from location-based parameters
      const bodyParam = mergedParams.find((p) => p.in === 'body');
      const locationParams = mergedParams.filter((p) => p.in !== 'body' && p.in !== 'formData');

      const parameters: ParameterDefinition[] = locationParams.map((p) => ({
        name: p.name,
        in: p.in as 'query' | 'path' | 'header',
        required: p.required ?? p.in === 'path',
        description: p.description,
        schema: buildParamSchema(p),
        default: p.default,
      }));

      let requestBody: RequestBodyDefinition | undefined;
      if (bodyParam) {
        requestBody = {
          required: bodyParam.required ?? false,
          description: bodyParam.description,
          content: {
            'application/json': {
              schema: (bodyParam.schema ?? {}) as Record<string, unknown>,
            },
          },
        };
      }

      // Collect form-data params as a synthetic body
      const formParams = mergedParams.filter((p) => p.in === 'formData');
      if (!requestBody && formParams.length > 0) {
        const formProps: Record<string, unknown> = {};
        const formRequired: string[] = [];
        for (const fp of formParams) {
          formProps[fp.name] = buildParamSchema(fp);
          if (fp.required) formRequired.push(fp.name);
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
      const responses: Record<string, { description: string; schema?: Record<string, unknown> }> = {};
      for (const [code, response] of Object.entries(operation.responses ?? {})) {
        responses[code] = {
          description: response.description ?? '',
          schema: response.schema as Record<string, unknown> | undefined,
        };
      }

      // Security requirements: operation-level overrides spec-level
      const security: Record<string, string[]>[] =
        operation.security ?? spec.security ?? [];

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

function mergeParameters(
  pathLevel: Swagger2Parameter[],
  operationLevel: Swagger2Parameter[],
): Swagger2Parameter[] {
  const merged = new Map<string, Swagger2Parameter>();
  for (const p of pathLevel) merged.set(`${p.in}:${p.name}`, p);
  for (const p of operationLevel) merged.set(`${p.in}:${p.name}`, p); // operation overrides path
  return Array.from(merged.values());
}

function buildParamSchema(p: Swagger2Parameter): Record<string, unknown> {
  if (p.schema) return p.schema;
  const schema: Record<string, unknown> = { type: p.type ?? 'string' };
  if (p.format) schema['format'] = p.format;
  if (p.enum) schema['enum'] = p.enum;
  if (p.default !== undefined) schema['default'] = p.default;
  return schema;
}

function collectOperations(spec: Swagger2Spec): unknown[] {
  const ops: unknown[] = [];
  const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const;
  for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      if (pathItem[method]) {
        ops.push({ path, method, ...pathItem[method] });
      }
    }
  }
  return ops;
}

function parseSpec(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return parseSimpleYaml(source);
  }
}

/**
 * Minimal YAML parser for Swagger 2.x specs.
 * Only handles simple key:value and uses js-yaml when available.
 * Falls back to JSON.parse on failure.
 */
function parseSimpleYaml(source: string): unknown {
  // In Lambda environment, js-yaml is available if declared as a dependency.
  // This is a lightweight fallback — the validator.ts uses @readme/openapi-parser
  // which handles YAML properly for OpenAPI 3.x specs.
  try {
    // Dynamic require for optional dependency
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const yaml = require('js-yaml');
    return yaml.load(source);
  } catch {
    // If js-yaml isn't available, throw an informative error
    throw new Error(
      'YAML parsing requires the js-yaml package. ' +
      'Submit the spec as JSON or ensure js-yaml is installed.',
    );
  }
}

/**
 * Detect if a raw spec string is a Swagger 2.x document.
 * Returns true if the parsed object has `swagger: "2.x"`.
 */
export function isSwagger2Spec(source: string): boolean {
  try {
    const parsed = parseSpec(source) as Record<string, unknown>;
    return typeof parsed?.['swagger'] === 'string' && parsed['swagger'].startsWith('2.');
  } catch {
    return false;
  }
}
