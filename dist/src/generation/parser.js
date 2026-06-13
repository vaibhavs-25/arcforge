// ---------------------------------------------------------------------------
// Spec parsing Lambda — Generation Pipeline Step 2
// Requirements: 4.3, 4.5, 4.6, 11.1–11.6
// ---------------------------------------------------------------------------
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createLogger } from '../common/logger.js';
// ---------------------------------------------------------------------------
// Singleton clients
// ---------------------------------------------------------------------------
let _s3 = null;
function getS3() {
    if (!_s3)
        _s3 = new S3Client({});
    return _s3;
}
// ---------------------------------------------------------------------------
// Lambda handler
// ---------------------------------------------------------------------------
export async function handler(event, context) {
    const logger = createLogger(context.awsRequestId, 'spec-parser');
    const bucketName = process.env['SPEC_BUCKET_NAME'] ?? '';
    logger.info('parse.start', 'Starting spec parsing', {
        spec_id: event.specId,
        s3_key: event.s3Key,
    });
    // Retrieve spec from S3
    const s3 = getS3();
    const getResult = await s3.send(new GetObjectCommand({
        Bucket: bucketName,
        Key: event.s3Key,
    }));
    const specContent = await getResult.Body?.transformToString('utf-8');
    if (!specContent) {
        throw new Error('Failed to read spec from S3');
    }
    // Parse the spec into our internal AST
    const parsedSpec = await parseOpenApiSpec(specContent);
    // Override title from pipeline input
    parsedSpec.title = event.specTitle || parsedSpec.title;
    // Round-trip validation (Requirement 11.4)
    const serialized = serializeToOpenApi(parsedSpec);
    const reParsed = await parseOpenApiSpec(JSON.stringify(serialized));
    if (reParsed.endpoints.length !== parsedSpec.endpoints.length) {
        logger.warn('parse.roundtrip_mismatch', 'Round-trip parsing produced different endpoint count', {
            original: parsedSpec.endpoints.length,
            re_parsed: reParsed.endpoints.length,
        });
    }
    // Store parsed model in S3
    const parsedModelS3Key = `specs/${event.providerId}/${event.specId}/parsed-model.json`;
    await s3.send(new PutObjectCommand({
        Bucket: bucketName,
        Key: parsedModelS3Key,
        Body: JSON.stringify(parsedSpec),
        ContentType: 'application/json',
    }));
    logger.info('parse.success', 'Spec parsed successfully', {
        spec_id: event.specId,
        endpoint_count: parsedSpec.endpoints.length,
        security_scheme_count: Object.keys(parsedSpec.securitySchemes).length,
    });
    return {
        specId: event.specId,
        parsedModelS3Key,
        providerId: event.providerId,
        specTitle: parsedSpec.title,
        endpointCount: parsedSpec.endpoints.length,
    };
}
// ---------------------------------------------------------------------------
// parseOpenApiSpec — builds internal AST
// ---------------------------------------------------------------------------
/**
 * Parse an OpenAPI spec string into the internal ParsedSpec AST.
 *
 * Requirement 4.3: extract all endpoints, schemas, security, parameters
 * Requirement 11.1: parse OpenAPI 3.0 and 3.1 specs faithfully
 */
export async function parseOpenApiSpec(specContent) {
    let specObject;
    try {
        specObject = JSON.parse(specContent);
    }
    catch {
        throw new Error('Failed to parse spec content as JSON');
    }
    // Use @readme/openapi-parser to dereference $ref references (Requirement 4.5)
    try {
        const OpenAPIParser = await import('@readme/openapi-parser');
        const parser = (OpenAPIParser.default || OpenAPIParser);
        specObject = (await parser.dereference(structuredClone(specObject)));
    }
    catch (err) {
        // If dereferencing fails, log warning and continue with raw spec
        console.warn('Failed to dereference $ref references:', err.message);
    }
    const info = specObject['info'] ?? {};
    const servers = extractServers(specObject);
    const endpoints = extractEndpoints(specObject);
    const securitySchemes = extractSecuritySchemes(specObject);
    const schemas = extractSchemas(specObject);
    return {
        title: String(info['title'] ?? 'Untitled API'),
        version: String(info['version'] ?? '1.0.0'),
        description: String(info['description'] ?? ''),
        servers,
        endpoints,
        securitySchemes,
        schemas,
    };
}
/**
 * Serialize ParsedSpec back to an OpenAPI-compatible JSON structure.
 *
 * Requirement 11.3: produce internal AST serializable back to OpenAPI format
 */
export function serializeToOpenApi(parsed) {
    const paths = {};
    for (const endpoint of parsed.endpoints) {
        if (!paths[endpoint.path]) {
            paths[endpoint.path] = {};
        }
        const operation = {
            summary: endpoint.summary,
            description: endpoint.description,
            parameters: endpoint.parameters.map((p) => ({
                name: p.name,
                in: p.in,
                required: p.required,
                schema: p.schema,
                description: p.description,
            })),
            responses: endpoint.responses,
            tags: endpoint.tags,
        };
        if (endpoint.operationId) {
            operation['operationId'] = endpoint.operationId;
        }
        if (endpoint.requestBody) {
            operation['requestBody'] = endpoint.requestBody;
        }
        if (endpoint.security.length > 0) {
            operation['security'] = endpoint.security;
        }
        paths[endpoint.path][endpoint.method.toLowerCase()] = operation;
    }
    return {
        openapi: '3.0.3',
        info: {
            title: parsed.title,
            version: parsed.version,
            description: parsed.description,
        },
        servers: parsed.servers,
        paths,
        components: {
            securitySchemes: parsed.securitySchemes,
            schemas: parsed.schemas,
        },
    };
}
// ---------------------------------------------------------------------------
// Internal extraction helpers
// ---------------------------------------------------------------------------
function extractServers(spec) {
    const servers = spec['servers'];
    if (!Array.isArray(servers))
        return [{ url: '/' }];
    return servers.map((s) => ({
        url: String(s['url'] ?? '/'),
        description: s['description'] ? String(s['description']) : undefined,
    }));
}
function extractEndpoints(spec) {
    const paths = spec['paths'];
    if (!paths)
        return [];
    const endpoints = [];
    const httpMethods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];
    for (const [path, pathItem] of Object.entries(paths)) {
        for (const method of httpMethods) {
            const operation = pathItem[method];
            if (!operation)
                continue;
            const parameters = extractParameters(operation, pathItem);
            const requestBody = extractRequestBody(operation);
            const responses = extractResponses(operation);
            const security = operation['security'] ?? [];
            const tags = operation['tags'] ?? [];
            endpoints.push({
                path,
                method: method.toUpperCase(),
                operationId: operation['operationId'],
                summary: operation['summary'],
                description: operation['description'],
                parameters,
                requestBody,
                responses,
                security,
                tags,
            });
        }
    }
    return endpoints;
}
function extractParameters(operation, pathItem) {
    const params = [];
    // Path-level parameters
    const pathParams = pathItem['parameters'] ?? [];
    // Operation-level parameters (override path-level)
    const opParams = operation['parameters'] ?? [];
    const allParams = [...pathParams, ...opParams];
    const seen = new Set();
    // Process in reverse so operation-level overrides path-level
    for (const p of allParams.reverse()) {
        const key = `${p['in']}-${p['name']}`;
        if (seen.has(key))
            continue;
        seen.add(key);
        params.push({
            name: String(p['name']),
            in: p['in'],
            required: Boolean(p['required']),
            schema: p['schema'] ?? {},
            description: p['description'] ? String(p['description']) : undefined,
            example: p['example'],
        });
    }
    return params.reverse();
}
function extractRequestBody(operation) {
    const body = operation['requestBody'];
    if (!body)
        return undefined;
    return {
        required: Boolean(body['required']),
        content: body['content'] ?? {},
        description: body['description'] ? String(body['description']) : undefined,
    };
}
function extractResponses(operation) {
    const responses = operation['responses'] ?? {};
    const result = {};
    for (const [code, response] of Object.entries(responses)) {
        result[code] = {
            description: String(response['description'] ?? ''),
            content: response['content'],
        };
    }
    return result;
}
function extractSecuritySchemes(spec) {
    const components = spec['components'];
    if (!components)
        return {};
    const schemes = components['securitySchemes'];
    if (!schemes)
        return {};
    const result = {};
    for (const [name, scheme] of Object.entries(schemes)) {
        result[name] = {
            type: String(scheme['type']),
            scheme: scheme['scheme'] ? String(scheme['scheme']) : undefined,
            bearerFormat: scheme['bearerFormat'] ? String(scheme['bearerFormat']) : undefined,
            name: scheme['name'] ? String(scheme['name']) : undefined,
            in: scheme['in'] ? String(scheme['in']) : undefined,
            flows: scheme['flows'],
        };
    }
    return result;
}
function extractSchemas(spec) {
    const components = spec['components'];
    if (!components)
        return {};
    return components['schemas'] ?? {};
}
//# sourceMappingURL=parser.js.map