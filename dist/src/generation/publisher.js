// ---------------------------------------------------------------------------
// Publication Lambda — Generation Pipeline Step 4
// Requirements: 7.1–7.6, 15.1
// ---------------------------------------------------------------------------
import { S3Client, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSql } from '../common/db.js';
import { createLogger } from '../common/logger.js';
import { ValidationError } from '../common/errors.js';
import { getSearchClient } from '../registry/searchClient.js';
import { publishLifecycleEvent } from '../common/events.js';
import { EventBridgeConstants } from '../common/constants.js';
import { createCapability } from '../registry/repository.js';
import { createVersion, getLatestActiveVersion } from '../registry/versionRepository.js';
import { generateToolDefinition, pickRequestContentType } from './mcpGenerator.js';
import { z } from 'zod';
import { publishGenerationSuccessMetric } from '../common/metrics.js';
// Zod schema for validating Tool_Definition against MCP standards
const McpToolSchema = z.object({
    name: z.string()
        .min(1)
        .max(64)
        .regex(/^[a-zA-Z0-9_]+$/),
    description: z.string().max(200),
    inputSchema: z.object({
        type: z.literal('object'),
        properties: z.record(z.unknown()),
        required: z.array(z.string()).optional(),
    }),
});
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
    const logger = createLogger(context.awsRequestId, 'capability-publisher');
    const bucketName = process.env['SPEC_BUCKET_NAME'] ?? '';
    logger.info('publish.start', 'Starting capability publication', {
        spec_id: event.specId,
        provider_id: event.providerId,
        spec_title: event.specTitle,
    });
    const s3 = getS3();
    // 1. Retrieve the parsed model from S3
    const parsedModelS3Key = `specs/${event.providerId}/${event.specId}/parsed-model.json`;
    let parsedSpec;
    try {
        const getResult = await s3.send(new GetObjectCommand({
            Bucket: bucketName,
            Key: parsedModelS3Key,
        }));
        const parsedContent = await getResult.Body?.transformToString('utf-8');
        if (!parsedContent) {
            throw new Error('Parsed model content is empty');
        }
        parsedSpec = JSON.parse(parsedContent);
    }
    catch (err) {
        logger.error('publish.read_parsed_failed', 'Failed to retrieve parsed model', {
            error: err.message,
        });
        throw new Error(`Failed to retrieve parsed model: ${err.message}`);
    }
    // 2. Validate all Tool_Definitions against MCP tool schema (Requirement 7.4, 7.5)
    const validationErrors = [];
    const tools = [];
    for (const endpoint of parsedSpec.endpoints) {
        try {
            const tool = generateToolDefinition(endpoint, parsedSpec);
            const valResult = McpToolSchema.safeParse(tool);
            if (!valResult.success) {
                const issues = valResult.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
                validationErrors.push({
                    field: tool.name || `${endpoint.method} ${endpoint.path}`,
                    message: `MCP Tool Schema violation: ${issues}`,
                });
            }
            else {
                tools.push(tool);
            }
        }
        catch (err) {
            validationErrors.push({
                field: `${endpoint.method} ${endpoint.path}`,
                message: `Failed to generate tool definition: ${err.message}`,
            });
        }
    }
    if (validationErrors.length > 0) {
        logger.error('publish.validation_failed', 'Tool definitions failed MCP schema validation', {
            errors: validationErrors,
        });
        throw new ValidationError('MCP Tool Schema validation failed', validationErrors);
    }
    // 3. Resolve spec contentType and file size from S3 (to populate openapi_specs table)
    let specS3Key = `specs/${event.providerId}/${event.specId}/spec.json`;
    let contentType = 'application/json';
    let fileSizeBytes = 0;
    try {
        const headResult = await s3.send(new HeadObjectCommand({ Bucket: bucketName, Key: specS3Key }));
        fileSizeBytes = headResult.ContentLength ?? 0;
    }
    catch {
        try {
            specS3Key = `specs/${event.providerId}/${event.specId}/spec.yaml`;
            contentType = 'application/yaml';
            const headResult = await s3.send(new HeadObjectCommand({ Bucket: bucketName, Key: specS3Key }));
            fileSizeBytes = headResult.ContentLength ?? 0;
        }
        catch (err) {
            logger.warn('publish.spec_head_failed', 'Failed to head spec file in S3', { error: err.message });
        }
    }
    const sql = getSql();
    const searchClient = getSearchClient();
    const capabilityIds = [];
    // 4. Database execution block (atomic via transactions)
    await sql.begin(async (tx) => {
        // 4.1 Insert/update openapi_specs
        await tx `
      INSERT INTO openapi_specs (
        id,
        provider_id,
        title,
        s3_key,
        content_type,
        file_size_bytes,
        validation_status,
        parsed_model_ref
      ) VALUES (
        ${event.specId},
        ${event.providerId},
        ${event.specTitle},
        ${specS3Key},
        ${contentType},
        ${fileSizeBytes},
        'valid',
        ${JSON.stringify(parsedSpec)}::jsonb
      )
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        parsed_model_ref = EXCLUDED.parsed_model_ref
    `;
        // 4.2 Insert or Update each capability
        for (const tool of tools) {
            // Find the corresponding endpoint to get responses (output schema) and invocation parameters
            const endpoint = parsedSpec.endpoints.find(ep => (ep.operationId === tool.name) || (tool.name === `${ep.method.toLowerCase()}_${ep.path.replace(/\{([^}]+)\}/g, '$1').replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')}`)) ?? parsedSpec.endpoints[0];
            // Extract output schema
            const successResponse = endpoint.responses['200'] || endpoint.responses['201'] || Object.values(endpoint.responses)[0];
            const outputSchema = successResponse?.content?.['application/json']?.schema ?? { type: 'object' };
            const baseUrl = parsedSpec.servers[0]?.url ?? '/';
            const requestContentType = pickRequestContentType(endpoint.requestBody);
            const invocationMethod = {
                type: 'http',
                method: endpoint.method,
                path: endpoint.path,
                baseUrl,
                security: endpoint.security,
                parameters: endpoint.parameters,
                hasRequestBody: !!endpoint.requestBody,
                ...(requestContentType ? { requestContentType } : {}),
            };
            // Check if capability already exists
            const existing = await tx `
        SELECT * FROM capabilities
        WHERE provider_id = ${event.providerId} AND name = ${tool.name}
      `;
            let capabilityId;
            if (existing.length > 0) {
                const existingRow = existing[0];
                capabilityId = existingRow.id;
                // Fetch latest version of this capability
                const latestVersion = await getLatestActiveVersion(tx, capabilityId);
                let isModified = true;
                if (latestVersion) {
                    isModified = !deepEqual(latestVersion.input_schema, tool.inputSchema) ||
                        !deepEqual(latestVersion.output_schema, outputSchema) ||
                        !deepEqual(latestVersion.invocation_method, invocationMethod);
                }
                if (isModified) {
                    // Requirement 7.3: generate new versions only for modified endpoints
                    const newVersion = await createVersion(tx, {
                        capabilityId,
                        inputSchema: tool.inputSchema,
                        outputSchema,
                        invocationMethod,
                        changelog: `Automated generation update for ${tool.name}`,
                    });
                    // Update risk level and requires approval if they changed in the spec
                    await tx `
            UPDATE capabilities
            SET risk_level = ${tool.risk_level}, requires_approval = ${tool.requires_approval}
            WHERE id = ${capabilityId}
          `;
                    logger.info('publish.new_version', `Published new version ${newVersion.version_number} for existing capability`, {
                        capability_id: capabilityId,
                        version: newVersion.version_number,
                    });
                    // Publish event
                    try {
                        await publishLifecycleEvent({
                            eventType: EventBridgeConstants.EVENT_CAPABILITY_UPDATED,
                            capabilityId,
                            actorId: event.providerId,
                            metadata: { version: newVersion.version_number },
                        });
                    }
                    catch (err) {
                        logger.warn('publish.lifecycle_event_failed', 'Failed to publish capability.updated event', { error: err.message });
                    }
                }
            }
            else {
                // Create new capability
                const capability = await createCapability(tx, {
                    providerId: event.providerId,
                    name: tool.name,
                    description: tool.description,
                    inputSchema: tool.inputSchema,
                    outputSchema,
                    invocationMethod,
                    specId: event.specId,
                    category: parsedSpec.title, // single provider namespace association
                    riskLevel: tool.risk_level,
                    requiresApproval: tool.requires_approval,
                });
                capabilityId = capability.id;
                // Create version 1
                await createVersion(tx, {
                    capabilityId,
                    inputSchema: tool.inputSchema,
                    outputSchema,
                    invocationMethod,
                    changelog: 'Initial version',
                });
                logger.info('publish.new_capability', `Registered new capability '${tool.name}'`, {
                    capability_id: capabilityId,
                });
                // Publish event
                try {
                    await publishLifecycleEvent({
                        eventType: EventBridgeConstants.EVENT_CAPABILITY_REGISTERED,
                        capabilityId,
                        actorId: event.providerId,
                        metadata: { name: tool.name, category: parsedSpec.title },
                    });
                }
                catch (err) {
                    logger.warn('publish.lifecycle_event_failed', 'Failed to publish capability.registered event', { error: err.message });
                }
            }
            capabilityIds.push(capabilityId);
            // Index in OpenSearch
            try {
                const capabilityRow = (await tx `SELECT * FROM capabilities WHERE id = ${capabilityId}`)[0];
                await searchClient.indexCapability({
                    capability_id: capabilityId,
                    name: capabilityRow.name,
                    description: capabilityRow.description,
                    provider_id: capabilityRow.provider_id,
                    category: capabilityRow.category,
                    tags: [],
                    maintenance_status: capabilityRow.maintenance_status,
                    reliability_score: capabilityRow.reliability_score,
                    created_at: capabilityRow.created_at.toISOString(),
                });
            }
            catch (err) {
                logger.warn('publish.opensearch_index_failed', 'Failed to index capability in OpenSearch', {
                    capability_id: capabilityId,
                    error: err.message,
                });
            }
        }
    });
    const mcpServerUrl = `https://${bucketName}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${event.mcpServerS3Key}`;
    logger.info('publish.success', 'All capabilities published successfully', {
        published_count: capabilityIds.length,
        mcp_server_url: mcpServerUrl,
    });
    try {
        await publishGenerationSuccessMetric(true);
    }
    catch (mErr) {
        logger.warn('publish.metrics_failed', 'Failed to publish generation metrics', { error: mErr.message });
    }
    return {
        publishedCount: capabilityIds.length,
        capabilityIds,
        mcpServerUrl,
    };
}
// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function deepEqual(a, b) {
    return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
}
function canonicalize(obj) {
    if (obj === null || typeof obj !== 'object') {
        return obj;
    }
    if (Array.isArray(obj)) {
        return obj.map(canonicalize);
    }
    const sortedKeys = Object.keys(obj).sort();
    const result = {};
    for (const key of sortedKeys) {
        result[key] = canonicalize(obj[key]);
    }
    return result;
}
//# sourceMappingURL=publisher.js.map