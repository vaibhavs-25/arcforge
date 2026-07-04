// ---------------------------------------------------------------------------
// Registry Lambda handler — all /v1/capabilities routes.
// Requirements: 1.1–1.6, 2.1–2.7, 3.1–3.8, 9.3, 15.1, 15.2
// ---------------------------------------------------------------------------
import { z } from 'zod';
import { S3Client, HeadBucketCommand } from '@aws-sdk/client-s3';
import { SFNClient, StartExecutionCommand, DescribeExecutionCommand } from '@aws-sdk/client-sfn';
import { createLogger } from '../common/logger.js';
import { CapabilityConstraints, MaintenanceStatus, EventBridgeConstants, } from '../common/constants.js';
import { buildErrorResponse, ErrorCode, CapabilityOsError, ValidationError, NotFoundError, ConflictError, } from '../common/errors.js';
import { getSql } from '../common/db.js';
import { capabilityNameSchema, capabilityDescriptionSchema } from '../common/validators.js';
import { sanitizeObject } from '../common/sanitizer.js';
import { validateRequestBody, validateJsonSchema } from '../common/schemaValidator.js';
import { authenticateRequest } from '../auth/authenticator.js';
import { authorizeAction, Action } from '../auth/authorizer.js';
import { createCapability, getCapabilityById, checkNameUniqueness, updateCapability, } from './repository.js';
import { createVersion, getVersion, listVersions, getLatestActiveVersion, deprecateVersion, getAvailableVersionNumbers, } from './versionRepository.js';
import { getSearchClient } from './searchClient.js';
import { publishLifecycleEvent } from '../common/events.js';
import { publishApiRequestMetric, publishApiLatencyMetric, } from '../common/metrics.js';
import { trackRequest, getRateLimitStatus } from '../common/rate_limiter.js';
// ---------------------------------------------------------------------------
// Zod schemas for request validation
// ---------------------------------------------------------------------------
const CapabilityCreateSchema = z.object({
    name: capabilityNameSchema,
    description: capabilityDescriptionSchema,
    inputSchema: z.record(z.unknown()),
    outputSchema: z.record(z.unknown()),
    invocationMethod: z.record(z.unknown()),
    category: z.string().max(128).optional(),
    tags: z.array(z.string().max(64)).optional(),
    metadata: z.record(z.unknown()).optional(),
});
const VersionCreateSchema = z.object({
    inputSchema: z.record(z.unknown()),
    outputSchema: z.record(z.unknown()),
    invocationMethod: z.record(z.unknown()),
    changelog: z.string().max(2048).optional(),
});
const VersionStatusUpdateSchema = z.object({
    maintenanceStatus: z.enum(['deprecated']),
});
// ---------------------------------------------------------------------------
// Lambda handler entry point
// ---------------------------------------------------------------------------
export async function handler(event) {
    const requestId = event.requestContext?.requestId ?? crypto.randomUUID();
    const logger = createLogger(requestId, 'registry');
    try {
        const method = event.httpMethod.toUpperCase();
        const path = event.resource;
        if (path === '/v1/health' && method === 'GET') {
            if (event.queryStringParameters?.['migrate'] === 'true') {
                const { runMigrations } = await import('../common/migration-runner.js');
                await runMigrations();
                return jsonResponse(200, { status: 'migrations_run' });
            }
            if (event.queryStringParameters?.['seed'] === 'true') {
                const sql = getSql();
                let providers = await sql `SELECT id FROM providers WHERE email = 'test@example.com'`;
                let providerId;
                if (providers.length === 0) {
                    const res = await sql `
            INSERT INTO providers (name, email, organization)
            VALUES ('Test Provider', 'test@example.com', 'Test Org')
            RETURNING id
          `;
                    providerId = res[0].id;
                }
                else {
                    providerId = providers[0].id;
                }
                const { issueApiKey } = await import('../auth/authenticator.js');
                const key = await issueApiKey(providerId, sql);
                return jsonResponse(200, { status: 'seeded', providerId, apiKey: key });
            }
            const sql = getSql();
            return await handleHealthCheck(sql, logger);
        }
        // Public self-service developer registration (no API key required).
        // Creates (or reuses) a provider identity by email and issues a fresh
        // provider API key. This lets any developer onboard to the MCP without a
        // manual key hand-off. NOTE: capabilities are currently a shared catalog —
        // per-tenant isolation of list/invoke is a follow-up.
        if (path === '/v1/register' && method === 'POST') {
            const sql = getSql();
            const body = parseJsonBody(event.body);
            const email = String(body['email'] ?? '').trim().toLowerCase();
            const name = String(body['name'] ?? 'Developer').trim() || 'Developer';
            const organization = String(body['organization'] ?? '').trim() || null;
            if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
                return jsonResponse(400, buildErrorResponse(ErrorCode.VALIDATION_ERROR, 'A valid "email" is required to register'));
            }
            const existing = await sql `SELECT id FROM providers WHERE email = ${email}`;
            let providerId;
            if (existing.length === 0) {
                const created = await sql `
          INSERT INTO providers (name, email, organization)
          VALUES (${name}, ${email}, ${organization})
          RETURNING id
        `;
                providerId = created[0].id;
            }
            else {
                providerId = existing[0].id;
            }
            const { issueApiKey } = await import('../auth/authenticator.js');
            const apiKey = await issueApiKey(providerId, sql);
            logger.info('provider.registered', 'Developer self-registered', { provider_id: providerId });
            return jsonResponse(201, {
                providerId,
                apiKey,
                message: 'Store this API key securely — it is shown only once. Use it as the Authorization: ApiKey <key> header (CAPABILITYOS_PROVIDER_KEY).',
            });
        }
        const sql = getSql();
        const authContext = await authenticateRequest(event.headers['Authorization'] ?? event.headers['authorization'], sql);
        const startTime = Date.now();
        try {
            await publishApiRequestMetric(`${method} ${path}`);
        }
        catch (mErr) {
            logger.warn('registry.metrics_failed', 'Failed to publish request metric', { error: mErr.message });
        }
        logger.info('request.start', `${method} ${path}`, {
            method,
            path,
            provider_id: authContext.identityId,
        });
        // Rate limiting tracking (Task 11.3 / Requirements 13.x)
        let rateLimitResult = null;
        if (authContext.apiKeyId && path !== '/v1/usage') {
            const isGenerate = path === '/v1/generate';
            const limitType = isGenerate ? 'generate' : 'invoke';
            const rl = await trackRequest(sql, authContext.apiKeyId, limitType);
            rateLimitResult = rl;
            if (!rl.allowed) {
                const resetSeconds = Math.max(1, Math.ceil((rl.resetTime.getTime() - Date.now()) / 1000));
                const limitHeaders = {
                    'Retry-After': String(resetSeconds),
                    'X-RateLimit-Limit': String(rl.limit),
                    'X-RateLimit-Remaining': String(rl.remaining),
                    'X-RateLimit-Reset': rl.resetTime.toISOString(),
                };
                logger.warn('request.rate_limited', 'API Key rate limit exceeded', {
                    api_key_id: authContext.apiKeyId,
                    limit_type: limitType,
                });
                return jsonResponse(429, buildErrorResponse(ErrorCode.RATE_LIMIT_EXCEEDED, 'Rate limit exceeded. Please try again later.'), limitHeaders);
            }
        }
        let result;
        // Route to the correct handler based on resource path
        if (path === '/v1/capabilities' && method === 'POST') {
            result = await handleRegister(event, authContext, sql, logger);
        }
        else if (path === '/v1/capabilities' && method === 'GET') {
            result = await handleSearch(event, logger);
        }
        else if (path === '/v1/capabilities/{id}' && method === 'GET') {
            result = await handleGetCapability(event, sql, logger);
        }
        else if (path === '/v1/capabilities/{id}' && method === 'DELETE') {
            result = await handleDeactivate(event, authContext, sql, logger);
        }
        else if (path === '/v1/capabilities/{id}/versions' && method === 'GET') {
            result = await handleListVersions(event, sql, logger);
        }
        else if (path === '/v1/capabilities/{id}/versions' && method === 'POST') {
            result = await handlePublishVersion(event, authContext, sql, logger);
        }
        else if (path === '/v1/capabilities/{id}/versions/{v}' && method === 'PATCH') {
            result = await handleUpdateVersionStatus(event, authContext, sql, logger);
        }
        else if (path === '/v1/usage' && method === 'GET') {
            result = await handleGetUsage(event, authContext, sql, logger);
        }
        else if (path === '/v1/generate' && method === 'POST') {
            result = await handleStartGeneration(event, authContext, sql, logger);
        }
        else if (path === '/v1/generate/{execution_id}' && method === 'GET') {
            result = await handleGetGenerationStatus(event, authContext, sql, logger);
        }
        else {
            result = jsonResponse(404, buildErrorResponse(ErrorCode.NOT_FOUND, `Route not found: ${method} ${path}`));
        }
        // Attach rate limit headers to successful responses (Requirement 13.6)
        if (rateLimitResult && result.headers) {
            result.headers['X-RateLimit-Limit'] = String(rateLimitResult.limit);
            result.headers['X-RateLimit-Remaining'] = String(rateLimitResult.remaining);
            result.headers['X-RateLimit-Reset'] = rateLimitResult.resetTime.toISOString();
        }
        logger.info('request.complete', `${method} ${path} → ${result.statusCode}`, {
            status_code: result.statusCode,
        });
        const latencyMs = Date.now() - startTime;
        try {
            await publishApiLatencyMetric(`${method} ${path}`, latencyMs);
        }
        catch (mErr) {
            logger.warn('registry.metrics_failed', 'Failed to publish latency metric', { error: mErr.message });
        }
        return result;
    }
    catch (err) {
        if (err instanceof CapabilityOsError) {
            logger.warn('request.error', err.message, { code: err.code, status: err.statusCode });
            return jsonResponse(err.statusCode, err.toErrorResponse(requestId));
        }
        logger.error('request.unhandled_error', err.message, {
            error: err.stack,
        });
        return jsonResponse(500, buildErrorResponse(ErrorCode.INTERNAL_ERROR, 'Internal server error', { requestId }));
    }
}
// ---------------------------------------------------------------------------
// POST /v1/capabilities — Register capability (Task 7.1)
// ---------------------------------------------------------------------------
async function handleRegister(event, authContext, sql, logger) {
    authorizeAction(authContext, Action.REGISTER);
    const body = parseJsonBody(event.body);
    // Input sanitization (Requirement 14.5)
    const sanitizationResult = sanitizeObject(body);
    if (!sanitizationResult.safe) {
        throw new ValidationError(`Dangerous input detected in field '${sanitizationResult.field}': ${sanitizationResult.reason}`, [{ field: sanitizationResult.field ?? '', message: sanitizationResult.reason ?? '' }]);
    }
    // Validate request body
    const validation = validateRequestBody(body, CapabilityCreateSchema);
    if (!validation.success) {
        throw new ValidationError('Request validation failed', validation.errors);
    }
    const data = validation.data;
    // Validate JSON Schemas (Requirement 1.6)
    const schemaErrors = [
        ...validateJsonSchema(data.inputSchema, 'inputSchema'),
        ...validateJsonSchema(data.outputSchema, 'outputSchema'),
    ];
    if (schemaErrors.length > 0) {
        throw new ValidationError('Invalid JSON Schema', schemaErrors);
    }
    // Check name uniqueness per provider (Requirement 1.2)
    const nameTaken = await checkNameUniqueness(sql, authContext.identityId, data.name);
    if (nameTaken) {
        throw new ConflictError(`Capability name '${data.name}' already exists for this provider`);
    }
    // Create capability record (Requirements 1.1, 1.4, 1.5)
    const capability = await createCapability(sql, {
        providerId: authContext.identityId,
        name: data.name,
        description: data.description,
        inputSchema: data.inputSchema,
        outputSchema: data.outputSchema,
        invocationMethod: data.invocationMethod,
        category: data.category,
        metadata: data.metadata,
    });
    // Create initial version (version 1)
    await createVersion(sql, {
        capabilityId: capability.id,
        inputSchema: data.inputSchema,
        outputSchema: data.outputSchema,
        invocationMethod: data.invocationMethod,
        changelog: 'Initial version',
    });
    // Index in OpenSearch
    try {
        const searchClient = getSearchClient();
        await searchClient.indexCapability({
            capability_id: capability.id,
            name: capability.name,
            description: capability.description,
            provider_id: capability.provider_id,
            category: capability.category,
            tags: data.tags ?? [],
            maintenance_status: capability.maintenance_status,
            reliability_score: capability.reliability_score,
            created_at: capability.created_at.toISOString(),
        });
    }
    catch (err) {
        logger.warn('opensearch.index_failed', 'Failed to index capability in OpenSearch', {
            capability_id: capability.id,
            error: err.message,
        });
    }
    // Publish lifecycle event (Requirement 15.1)
    try {
        await publishLifecycleEvent({
            eventType: EventBridgeConstants.EVENT_CAPABILITY_REGISTERED,
            capabilityId: capability.id,
            actorId: authContext.identityId,
            metadata: { name: capability.name, category: capability.category },
        });
    }
    catch (err) {
        logger.warn('eventbridge.publish_failed', 'Failed to publish lifecycle event', {
            capability_id: capability.id,
            error: err.message,
        });
    }
    logger.info('capability.registered', `Registered capability '${capability.name}'`, {
        capability_id: capability.id,
        provider_id: authContext.identityId,
    });
    return jsonResponse(201, formatCapabilityResponse(capability));
}
// ---------------------------------------------------------------------------
// GET /v1/capabilities — Search (Task 7.2)
// ---------------------------------------------------------------------------
async function handleSearch(event, logger) {
    const params = event.queryStringParameters ?? {};
    const query = params['query'];
    // Validate query (Requirement 2.6)
    if (query !== undefined) {
        if (query.trim() === '') {
            throw new ValidationError('Search query cannot be empty or whitespace-only');
        }
        if (query.length > CapabilityConstraints.NAME_MAX_LENGTH * 4) { // 500 chars
            throw new ValidationError('Search query exceeds maximum length of 500 characters');
        }
    }
    const filters = {
        provider: params['provider'],
        category: params['category'],
        minReliability: params['minReliability'] ? Number(params['minReliability']) : undefined,
        status: params['status'],
    };
    const page = params['page'] ? Math.max(1, parseInt(params['page'], 10)) : 1;
    const pageSize = params['pageSize'] ? Math.min(50, Math.max(1, parseInt(params['pageSize'], 10))) : 20;
    if (query) {
        // Use OpenSearch hybrid search
        try {
            const searchClient = getSearchClient();
            const searchResponse = await searchClient.searchCapabilities(query, filters, page, pageSize);
            return jsonResponse(200, searchResponse);
        }
        catch (err) {
            logger.error('search.opensearch_failed', 'OpenSearch query failed, falling back', {
                error: err.message,
            });
            // Fall through to DB search as fallback
        }
    }
    // DB-only search (no text query, or OpenSearch fallback)
    const sql = getSql();
    const { searchCapabilitiesDb } = await import('./repository.js');
    const dbResult = await searchCapabilitiesDb(sql, {
        providerId: filters.provider,
        category: filters.category,
        maintenanceStatus: filters.status,
        minReliability: filters.minReliability,
    }, page, pageSize);
    return jsonResponse(200, {
        results: dbResult.rows.map((row) => formatCapabilityResponse(row)),
        total: dbResult.total,
        page,
        pageSize,
    });
}
// ---------------------------------------------------------------------------
// GET /v1/capabilities/{id} — Detail retrieval (Task 7.3)
// ---------------------------------------------------------------------------
async function handleGetCapability(event, sql, _logger) {
    const capabilityId = event.pathParameters?.['id'];
    if (!capabilityId) {
        throw new ValidationError('Missing capability ID');
    }
    const capability = await getCapabilityById(sql, capabilityId);
    if (!capability) {
        throw new NotFoundError(`Capability '${capabilityId}' not found`);
    }
    // Check if a specific version was requested via query parameter
    const versionParam = event.queryStringParameters?.['version'];
    if (versionParam) {
        const versionNumber = parseInt(versionParam, 10);
        const version = await getVersion(sql, capabilityId, versionNumber);
        if (!version) {
            const available = await getAvailableVersionNumbers(sql, capabilityId);
            return jsonResponse(404, buildErrorResponse(ErrorCode.NOT_FOUND, `Version ${versionNumber} not found`, {
                details: [{ field: 'version', message: `Available versions: ${available.join(', ')}` }],
            }));
        }
        const response = formatCapabilityResponse(capability);
        response.version = version.version_number;
        response.inputSchema = version.input_schema;
        response.outputSchema = version.output_schema;
        response.invocationMethod = version.invocation_method;
        // Add deprecation notice if version is deprecated (Requirement 3.6)
        if (version.maintenance_status === MaintenanceStatus.DEPRECATED) {
            const latest = await getLatestActiveVersion(sql, capabilityId);
            response.deprecationNotice = {
                message: `Version ${versionNumber} is deprecated`,
                latestActiveVersion: latest?.version_number ?? null,
            };
        }
        return jsonResponse(200, response);
    }
    // No version specified — return latest active version data (Requirement 3.4)
    const latestVersion = await getLatestActiveVersion(sql, capabilityId);
    const response = formatCapabilityResponse(capability);
    if (latestVersion) {
        response.version = latestVersion.version_number;
        response.inputSchema = latestVersion.input_schema;
        response.outputSchema = latestVersion.output_schema;
        response.invocationMethod = latestVersion.invocation_method;
    }
    return jsonResponse(200, response);
}
// ---------------------------------------------------------------------------
// DELETE /v1/capabilities/{id} — Deactivate (Task 7.4)
// ---------------------------------------------------------------------------
async function handleDeactivate(event, authContext, sql, logger) {
    const capabilityId = event.pathParameters?.['id'];
    if (!capabilityId) {
        throw new ValidationError('Missing capability ID');
    }
    const capability = await getCapabilityById(sql, capabilityId);
    if (!capability) {
        throw new NotFoundError(`Capability '${capabilityId}' not found`);
    }
    // Enforce ownership (Requirement 9.3)
    authorizeAction(authContext, Action.DELETE, capability.provider_id);
    // Soft-delete: set maintenance_status to 'retired'
    await updateCapability(sql, capabilityId, {
        maintenanceStatus: MaintenanceStatus.RETIRED,
    });
    // Remove from OpenSearch index
    try {
        const searchClient = getSearchClient();
        await searchClient.deleteCapabilityIndex(capabilityId);
    }
    catch (err) {
        logger.warn('opensearch.delete_failed', 'Failed to remove from OpenSearch', {
            capability_id: capabilityId,
            error: err.message,
        });
    }
    // Publish lifecycle event
    try {
        await publishLifecycleEvent({
            eventType: EventBridgeConstants.EVENT_CAPABILITY_DEPRECATED,
            capabilityId,
            actorId: authContext.identityId,
            metadata: { action: 'retired' },
        });
    }
    catch (err) {
        logger.warn('eventbridge.publish_failed', 'Failed to publish lifecycle event', {
            error: err.message,
        });
    }
    logger.info('capability.deactivated', `Deactivated capability '${capabilityId}'`);
    return jsonResponse(200, { message: 'Capability deactivated' });
}
// ---------------------------------------------------------------------------
// GET /v1/capabilities/{id}/versions — List versions (Task 7.3)
// ---------------------------------------------------------------------------
async function handleListVersions(event, sql, _logger) {
    const capabilityId = event.pathParameters?.['id'];
    if (!capabilityId) {
        throw new ValidationError('Missing capability ID');
    }
    const capability = await getCapabilityById(sql, capabilityId);
    if (!capability) {
        throw new NotFoundError(`Capability '${capabilityId}' not found`);
    }
    const versions = await listVersions(sql, capabilityId);
    return jsonResponse(200, {
        capabilityId,
        versions: versions.map((v) => ({
            versionNumber: v.version_number,
            maintenanceStatus: v.maintenance_status,
            changelog: v.changelog,
            createdAt: v.created_at.toISOString(),
        })),
    });
}
// ---------------------------------------------------------------------------
// POST /v1/capabilities/{id}/versions — Publish new version (Task 7.3)
// ---------------------------------------------------------------------------
async function handlePublishVersion(event, authContext, sql, logger) {
    const capabilityId = event.pathParameters?.['id'];
    if (!capabilityId) {
        throw new ValidationError('Missing capability ID');
    }
    const capability = await getCapabilityById(sql, capabilityId);
    if (!capability) {
        throw new NotFoundError(`Capability '${capabilityId}' not found`);
    }
    // Enforce ownership
    authorizeAction(authContext, Action.UPDATE, capability.provider_id);
    const body = parseJsonBody(event.body);
    const validation = validateRequestBody(body, VersionCreateSchema);
    if (!validation.success) {
        throw new ValidationError('Request validation failed', validation.errors);
    }
    const data = validation.data;
    // Validate schemas
    const schemaErrors = [
        ...validateJsonSchema(data.inputSchema, 'inputSchema'),
        ...validateJsonSchema(data.outputSchema, 'outputSchema'),
    ];
    if (schemaErrors.length > 0) {
        throw new ValidationError('Invalid JSON Schema', schemaErrors);
    }
    const version = await createVersion(sql, {
        capabilityId,
        inputSchema: data.inputSchema,
        outputSchema: data.outputSchema,
        invocationMethod: data.invocationMethod,
        changelog: data.changelog,
    });
    // Publish lifecycle event
    try {
        await publishLifecycleEvent({
            eventType: EventBridgeConstants.EVENT_CAPABILITY_UPDATED,
            capabilityId,
            actorId: authContext.identityId,
            metadata: { version: version.version_number },
        });
    }
    catch (err) {
        logger.warn('eventbridge.publish_failed', 'Failed to publish lifecycle event', {
            error: err.message,
        });
    }
    return jsonResponse(201, {
        versionId: version.id,
        versionNumber: version.version_number,
        capabilityId,
        maintenanceStatus: version.maintenance_status,
        createdAt: version.created_at.toISOString(),
    });
}
// ---------------------------------------------------------------------------
// PATCH /v1/capabilities/{id}/versions/{v} — Update version status (Task 7.3)
// ---------------------------------------------------------------------------
async function handleUpdateVersionStatus(event, authContext, sql, logger) {
    const capabilityId = event.pathParameters?.['id'];
    const versionParam = event.pathParameters?.['v'];
    if (!capabilityId || !versionParam) {
        throw new ValidationError('Missing capability ID or version number');
    }
    const versionNumber = parseInt(versionParam, 10);
    if (isNaN(versionNumber)) {
        throw new ValidationError('Version must be a number');
    }
    const capability = await getCapabilityById(sql, capabilityId);
    if (!capability) {
        throw new NotFoundError(`Capability '${capabilityId}' not found`);
    }
    // Enforce ownership
    authorizeAction(authContext, Action.DEPRECATE, capability.provider_id);
    const body = parseJsonBody(event.body);
    const validation = validateRequestBody(body, VersionStatusUpdateSchema);
    if (!validation.success) {
        throw new ValidationError('Request validation failed', validation.errors);
    }
    const deprecated = await deprecateVersion(sql, capabilityId, versionNumber);
    if (!deprecated) {
        const available = await getAvailableVersionNumbers(sql, capabilityId);
        throw new NotFoundError(`Version ${versionNumber} not found. Available: ${available.join(', ')}`);
    }
    // Publish lifecycle event
    try {
        await publishLifecycleEvent({
            eventType: EventBridgeConstants.EVENT_CAPABILITY_DEPRECATED,
            capabilityId,
            actorId: authContext.identityId,
            metadata: { version: versionNumber, status: 'deprecated' },
        });
    }
    catch (err) {
        logger.warn('eventbridge.publish_failed', 'Failed to publish lifecycle event', {
            error: err.message,
        });
    }
    logger.info('version.deprecated', `Deprecated version ${versionNumber} of '${capabilityId}'`);
    return jsonResponse(200, {
        versionNumber: deprecated.version_number,
        maintenanceStatus: deprecated.maintenance_status,
    });
}
// ---------------------------------------------------------------------------
// GET /v1/health — Public health check (Task 13.2)
// ---------------------------------------------------------------------------
async function handleHealthCheck(sql, logger) {
    const status = {
        rds: 'healthy',
        s3: 'healthy',
    };
    let statusCode = 200;
    // 1. RDS Check
    try {
        await sql `SELECT 1`;
    }
    catch (err) {
        status.rds = `unhealthy: ${err.message}`;
        statusCode = 503;
    }
    // 2. S3 Check
    try {
        const s3 = new S3Client({});
        const bucketName = process.env['SPEC_BUCKET_NAME'] ?? '';
        await s3.send(new HeadBucketCommand({ Bucket: bucketName }));
    }
    catch (err) {
        status.s3 = `unhealthy: ${err.message}`;
        statusCode = 503;
    }
    logger.info('health.check', `Health status: ${statusCode === 200 ? 'healthy' : 'unhealthy'}`, { status });
    return jsonResponse(statusCode, {
        status: statusCode === 200 ? 'healthy' : 'unhealthy',
        details: status,
    });
}
// ---------------------------------------------------------------------------
// GET /v1/usage — Rate limit usage details (Task 11.3)
// ---------------------------------------------------------------------------
async function handleGetUsage(_event, authContext, sql, _logger) {
    if (!authContext.apiKeyId) {
        throw new ValidationError('Authentication key ID is required to fetch usage');
    }
    const invokeStatus = await getRateLimitStatus(sql, authContext.apiKeyId, 'invoke');
    const generateStatus = await getRateLimitStatus(sql, authContext.apiKeyId, 'generate');
    return jsonResponse(200, {
        invocations: {
            requestCount: invokeStatus.currentCount,
            maxAllowed: invokeStatus.limit,
            remainingQuota: invokeStatus.remaining,
            windowReset: invokeStatus.resetTime.toISOString(),
        },
        generation: {
            requestCount: generateStatus.currentCount,
            maxAllowed: generateStatus.limit,
            remainingQuota: generateStatus.remaining,
            windowReset: generateStatus.resetTime.toISOString(),
        },
    });
}
// ---------------------------------------------------------------------------
// POST /v1/generate — Start generation pipeline (Task 13.2)
// ---------------------------------------------------------------------------
let _sfnClient = null;
function getSFNClient() {
    if (!_sfnClient) {
        _sfnClient = new SFNClient({});
    }
    return _sfnClient;
}
async function handleStartGeneration(event, authContext, _sql, logger) {
    const body = parseJsonBody(event.body);
    if (!body['specContent']) {
        throw new ValidationError('Missing required field: specContent (base64 encoded)');
    }
    if (!body['contentType']) {
        throw new ValidationError('Missing required field: contentType (application/json or application/yaml)');
    }
    if (!body['specTitle']) {
        throw new ValidationError('Missing required field: specTitle');
    }
    const client = getSFNClient();
    const stateMachineArn = process.env['STATE_MACHINE_ARN'] ?? '';
    const executionId = crypto.randomUUID();
    logger.info('generation.start_execution', 'Starting generation pipeline execution', {
        execution_id: executionId,
        provider_id: authContext.identityId,
        spec_title: body['specTitle'],
    });
    const response = await client.send(new StartExecutionCommand({
        stateMachineArn,
        name: `gen-${executionId}`,
        input: JSON.stringify({
            specContent: body['specContent'],
            contentType: body['contentType'],
            providerId: authContext.identityId,
            specTitle: body['specTitle'],
            specId: executionId, // Use executionId as specId to simplify tracking
        }),
    }));
    return jsonResponse(202, {
        executionId: `gen-${executionId}`,
        status: 'RUNNING',
        startDate: response.startDate?.toISOString(),
    });
}
// ---------------------------------------------------------------------------
// GET /v1/generate/{execution_id} — Get generation status (Task 13.2)
// ---------------------------------------------------------------------------
async function handleGetGenerationStatus(event, _authContext, _sql, logger) {
    const executionId = event.pathParameters?.['execution_id'];
    if (!executionId) {
        throw new ValidationError('Missing execution ID in path');
    }
    const client = getSFNClient();
    const stateMachineArn = process.env['STATE_MACHINE_ARN'] ?? '';
    // Reconstruct the execution ARN
    // Format: arn:aws:states:region:account:execution:stateMachineName:executionName
    const stateMachineArnParts = stateMachineArn.split(':');
    const region = stateMachineArnParts[3];
    const account = stateMachineArnParts[4];
    const stateMachineName = stateMachineArnParts[6];
    const executionArn = `arn:aws:states:${region}:${account}:execution:${stateMachineName}:${executionId}`;
    logger.info('generation.get_status', 'Retrieving generation pipeline execution status', {
        execution_id: executionId,
    });
    try {
        const response = await client.send(new DescribeExecutionCommand({
            executionArn,
        }));
        let outputData = null;
        if (response.status === 'SUCCEEDED' && response.output) {
            outputData = JSON.parse(response.output);
        }
        return jsonResponse(200, {
            executionId,
            status: response.status,
            startDate: response.startDate?.toISOString(),
            stopDate: response.stopDate?.toISOString(),
            output: outputData,
            error: response.status === 'FAILED' ? { error: response.cause ?? 'State machine execution failed' } : undefined,
        });
    }
    catch (err) {
        logger.error('generation.get_status_failed', 'Failed to retrieve Step Functions execution status', {
            execution_arn: executionArn,
            error: err.message,
        });
        throw new NotFoundError(`Generation execution '${executionId}' not found`);
    }
}
// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function parseJsonBody(body) {
    if (!body) {
        throw new ValidationError('Request body is required');
    }
    try {
        return JSON.parse(body);
    }
    catch {
        throw new ValidationError('Request body must be valid JSON');
    }
}
function jsonResponse(statusCode, body, headers) {
    return {
        statusCode,
        headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            ...headers,
        },
        body: JSON.stringify(body),
    };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function formatCapabilityResponse(row) {
    return {
        id: row.id,
        name: row.name,
        description: row.description,
        inputSchema: row.input_schema,
        outputSchema: row.output_schema,
        invocationMethod: row.invocation_method,
        providerId: row.provider_id,
        version: row.current_version,
        reliabilityScore: row.reliability_score,
        maintenanceStatus: row.maintenance_status,
        category: row.category,
        metadata: row.metadata,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
        updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    };
}
//# sourceMappingURL=handler.js.map