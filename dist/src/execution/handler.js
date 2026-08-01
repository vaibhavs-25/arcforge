// ---------------------------------------------------------------------------
// Execution Lambda handler — capability invocation proxy
// Requirements: 8.1–8.7, 10.2, 12.4, 15.1, 15.4
// ---------------------------------------------------------------------------
import Ajv from 'ajv';
import { createLogger } from '../common/logger.js';
import { getSql } from '../common/db.js';
import { authenticateRequest } from '../auth/authenticator.js';
import { authorizeAction, Action } from '../auth/authorizer.js';
import { getCapabilityById, incrementSuccessCounter, incrementFailureCounter } from '../registry/repository.js';
import { getVersion } from '../registry/versionRepository.js';
import { CapabilityCircuitBreaker } from './circuit_breaker.js';
import { publishLifecycleEvent } from '../common/events.js';
import { EventBridgeConstants, PolicyDecision } from '../common/constants.js';
import { ErrorCode } from '../common/errors.js';
import { buildErrorResponse, ValidationError, NotFoundError, CapabilityOsError, } from '../common/errors.js';
import { publishApiRequestMetric, publishApiLatencyMetric, publishInvocationSuccessMetric, } from '../common/metrics.js';
import { trackRequest } from '../common/rate_limiter.js';
import { evaluatePolicy } from '../permissions/policyEngine.js';
import { assertPublicUrl } from '../common/ssrf.js';
// ---------------------------------------------------------------------------
// Lambda handler
// ---------------------------------------------------------------------------
export async function handler(event) {
    const requestId = event.requestContext?.requestId ?? crypto.randomUUID();
    const logger = createLogger(requestId, 'execution-proxy');
    const method = event.httpMethod.toUpperCase();
    const path = event.resource;
    logger.info('execution.start', `${method} ${path}`, { method, path });
    try {
        await publishApiRequestMetric(`${method} ${path}`);
    }
    catch (err) {
        logger.warn('execution.metrics_failed', 'Failed to publish request metric', { error: err.message });
    }
    let sql;
    try {
        sql = getSql();
    }
    catch (err) {
        logger.error('execution.db_connection_error', err.message);
        return jsonResponse(500, buildErrorResponse('INTERNAL_ERROR', 'Database connection failed', { requestId }));
    }
    try {
        // 1. Authenticate caller (Requirement 9.1)
        const authContext = await authenticateRequest(event.headers['Authorization'] ?? event.headers['authorization'], sql);
        // Enforce authorization (Requirement 9.5: all authenticated identities can invoke)
        authorizeAction(authContext, Action.INVOKE);
        // Rate limiting tracking (Task 11.3 / Requirements 13.x)
        let rateLimitResult = null;
        if (authContext.apiKeyId) {
            const rl = await trackRequest(sql, authContext.apiKeyId, 'invoke');
            rateLimitResult = rl;
            if (!rl.allowed) {
                const resetSeconds = Math.max(1, Math.ceil((rl.resetTime.getTime() - Date.now()) / 1000));
                const limitHeaders = {
                    'Retry-After': String(resetSeconds),
                    'X-RateLimit-Limit': String(rl.limit),
                    'X-RateLimit-Remaining': String(rl.remaining),
                    'X-RateLimit-Reset': rl.resetTime.toISOString(),
                };
                logger.warn('execution.rate_limited', 'API Key rate limit exceeded', {
                    api_key_id: authContext.apiKeyId,
                });
                // Write invocation tracking record for rejection (Requirement 15.4)
                await insertInvocationRecord(sql, {
                    capabilityId: event.pathParameters?.['capability_id'] || '',
                    callerId: authContext.identityId,
                    versionNumber: 0,
                    status: 'rejected',
                    errorCode: 'RATE_LIMIT_EXCEEDED',
                });
                return jsonResponse(429, buildErrorResponse('RATE_LIMIT_EXCEEDED', 'Rate limit exceeded. Please try again later.'), limitHeaders);
            }
        }
        const capabilityId = event.pathParameters?.['capability_id'];
        if (!capabilityId) {
            throw new ValidationError('Missing capability ID in path');
        }
        // 2. Fetch capability metadata (Requirement 8.3)
        const capability = await getCapabilityById(sql, capabilityId);
        if (!capability) {
            throw new NotFoundError(`Capability '${capabilityId}' not found`);
        }
        // Parse request body for invocation request details
        const body = parseJsonBody(event.body);
        const inputParams = body['parameters'] ?? {};
        const requestedVersion = body['version'] !== undefined ? Number(body['version']) : undefined;
        let schema;
        let invocationMethod;
        let versionNumber;
        if (requestedVersion !== undefined) {
            if (isNaN(requestedVersion)) {
                throw new ValidationError('Version must be an integer');
            }
            const versionRow = await getVersion(sql, capabilityId, requestedVersion);
            if (!versionRow) {
                throw new NotFoundError(`Version ${requestedVersion} not found for capability '${capabilityId}'`);
            }
            schema = typeof versionRow.input_schema === 'string' ? JSON.parse(versionRow.input_schema) : versionRow.input_schema;
            invocationMethod = typeof versionRow.invocation_method === 'string' ? JSON.parse(versionRow.invocation_method) : versionRow.invocation_method;
            versionNumber = versionRow.version_number;
        }
        else {
            schema = typeof capability.input_schema === 'string' ? JSON.parse(capability.input_schema) : capability.input_schema;
            invocationMethod = typeof capability.invocation_method === 'string' ? JSON.parse(capability.invocation_method) : capability.invocation_method;
            versionNumber = capability.current_version;
        }
        // 3. Check Circuit Breaker (Requirement 10.2)
        const breaker = new CapabilityCircuitBreaker(capabilityId);
        if (!breaker.checkCallAllowed()) {
            logger.warn('execution.circuit_breaker_open', 'Request blocked by circuit breaker', { capability_id: capabilityId });
            return jsonResponse(503, buildErrorResponse('INTERNAL_ERROR', 'Circuit breaker is OPEN for this capability. Please try again later.', { requestId }));
        }
        // 4. Evaluate permission policy (Permission Engine — Module 5)
        //    agentId is the caller's agent identifier, passed in the request body or
        //    derived from the auth context when not provided.
        const agentIdentifier = body['agentId']
            ?? authContext.identityId;
        let policyDecisionValue = PolicyDecision.NO_POLICY;
        try {
            const policyResult = await evaluatePolicy(sql, {
                organizationId: capability.provider_id,
                agentId: agentIdentifier,
                capabilityName: capability.name,
                parameters: inputParams,
            });
            policyDecisionValue = policyResult.decision;
            logger.info('execution.policy_decision', `Policy decision: ${policyResult.decision}`, {
                capability_id: capabilityId,
                agent_id: agentIdentifier,
                decision: policyResult.decision,
                matched_policy: policyResult.matchedPolicyId,
            });
            if (policyResult.decision === PolicyDecision.DENY) {
                await insertInvocationRecord(sql, {
                    capabilityId,
                    callerId: authContext.identityId,
                    agentId: agentIdentifier,
                    versionNumber,
                    status: 'rejected',
                    errorCode: 'POLICY_DENIED',
                    policyDecision: PolicyDecision.DENY,
                    parameters: inputParams,
                });
                return jsonResponse(403, buildErrorResponse(ErrorCode.POLICY_DENIED, policyResult.reason, { requestId, retryEligible: false }));
            }
            if (policyResult.decision === PolicyDecision.APPROVAL_REQUIRED) {
                await insertInvocationRecord(sql, {
                    capabilityId,
                    callerId: authContext.identityId,
                    agentId: agentIdentifier,
                    versionNumber,
                    status: 'rejected',
                    errorCode: 'APPROVAL_REQUIRED',
                    policyDecision: PolicyDecision.APPROVAL_REQUIRED,
                    parameters: inputParams,
                });
                return jsonResponse(202, {
                    status: 'approval_required',
                    message: policyResult.reason,
                    capabilityId,
                    requiresApproval: true,
                    matchedPolicyId: policyResult.matchedPolicyId,
                });
            }
        }
        catch (policyErr) {
            // Fail closed: a guardrail that silently allows on error is worse than no
            // guardrail. Deny by default when policy evaluation cannot complete.
            // Set POLICY_FAIL_OPEN=true only for deliberately permissive environments.
            const failOpen = process.env['POLICY_FAIL_OPEN'] === 'true';
            logger.error('execution.policy_engine_error', `Policy engine error — ${failOpen ? 'failing open (allow)' : 'failing closed (deny)'}`, { error: policyErr.message, capability_id: capabilityId });
            if (!failOpen) {
                await insertInvocationRecord(sql, {
                    capabilityId,
                    callerId: authContext.identityId,
                    agentId: agentIdentifier,
                    versionNumber,
                    status: 'rejected',
                    errorCode: 'POLICY_DENIED',
                    policyDecision: PolicyDecision.DENY,
                    parameters: inputParams,
                });
                return jsonResponse(403, buildErrorResponse(ErrorCode.POLICY_DENIED, 'Policy evaluation failed; request denied by fail-closed policy.', { requestId, retryEligible: false }));
            }
        }
        // 5. Validate input parameters against JSON schema (Requirement 8.2)
        const ajv = new Ajv({ allErrors: true, strict: false });
        const validate = ajv.compile(schema);
        const valid = validate(inputParams);
        if (!valid) {
            const details = validate.errors?.map(e => ({
                field: e.instancePath || '(root)',
                message: e.message ?? 'Invalid parameter',
            })) ?? [];
            logger.warn('execution.validation_failed', 'Parameter validation failed', { details });
            // Log rejected invocation record (Requirement 15.4)
            await insertInvocationRecord(sql, {
                capabilityId,
                callerId: authContext.identityId,
                agentId: agentIdentifier,
                versionNumber,
                status: 'rejected',
                errorCode: 'VALIDATION_ERROR',
                policyDecision: policyDecisionValue,
            });
            return jsonResponse(400, buildErrorResponse('VALIDATION_ERROR', 'Input parameters do not conform to schema', { details, requestId }));
        }
        // 5b. SSRF egress guard: refuse to forward to internal / link-local /
        //     loopback / metadata hosts supplied via the capability registry.
        assertPublicUrl(invocationMethod.baseUrl);
        // 6. Forward request to the underlying API (Requirement 8.1)
        const startTime = Date.now();
        let response;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30_000); // 30s timeout (Requirement 8.5)
        // Construct path & query parameters
        let urlPath = invocationMethod.path || '/';
        const queryParams = new URLSearchParams();
        const headers = {};
        // Content type the upstream expects for the request body. Defaults to JSON,
        // but form-encoded APIs (Stripe, Twilio, SendGrid, OAuth token endpoints)
        // declare application/x-www-form-urlencoded — honoring it is what lets those
        // APIs be governed through the proxy instead of rejecting our JSON body.
        const requestContentType = invocationMethod.requestContentType ?? 'application/json';
        // Forward ONLY explicit target-auth headers to the upstream. Platform
        // credentials — the CapabilityOS `Authorization` key and the API Gateway
        // `X-Api-Key` — must never be forwarded to a third-party API: doing so
        // leaks our keys and breaks upstreams that inspect those headers (e.g. an
        // upstream rejecting a foreign X-Api-Key). Callers pass target credentials
        // explicitly via `X-Auth-Target` or `x-auth-*` headers.
        const incomingHeaders = event.headers;
        for (const [key, val] of Object.entries(incomingHeaders)) {
            const k = key.toLowerCase();
            if (k.startsWith('x-auth-') && k !== 'x-auth-target') {
                if (val)
                    headers[k] = val;
            }
        }
        // Map the explicit target-auth header to Authorization for the upstream.
        const targetAuth = event.headers['X-Auth-Target'] || event.headers['x-auth-target'];
        if (targetAuth) {
            headers['authorization'] = targetAuth;
        }
        const paramsList = invocationMethod.parameters || [];
        for (const p of paramsList) {
            const value = inputParams[p.name];
            if (p.in === 'path') {
                urlPath = urlPath.replace(`{${p.name}}`, encodeURIComponent(String(value ?? '')));
            }
            else if (p.in === 'query' && value !== undefined) {
                queryParams.set(p.name, String(value));
            }
            else if (p.in === 'header' && value !== undefined) {
                headers[p.name] = String(value);
            }
        }
        let requestBody = undefined;
        if (invocationMethod.hasRequestBody) {
            const bodyData = inputParams['_body'] !== undefined ? inputParams['_body'] : { ...inputParams };
            // Remove mapped path/query/header parameters from the body data
            if (typeof bodyData === 'object' && bodyData !== null) {
                for (const p of paramsList) {
                    if (p.in !== 'body' && p.name in bodyData) {
                        delete bodyData[p.name];
                    }
                }
            }
            requestBody = requestContentType.includes('x-www-form-urlencoded')
                ? encodeFormBody(bodyData)
                : JSON.stringify(bodyData);
            // Only set Content-Type when we actually send a body.
            headers['Content-Type'] = requestContentType;
        }
        const queryStr = queryParams.toString();
        const fullUrl = `${invocationMethod.baseUrl}${urlPath}${queryStr ? '?' + queryStr : ''}`;
        try {
            response = await fetch(fullUrl, {
                method: invocationMethod.method,
                headers,
                body: requestBody,
                signal: controller.signal,
            });
        }
        catch (fetchErr) {
            const latencyMs = Date.now() - startTime;
            const isTimeout = fetchErr instanceof Error && fetchErr.name === 'AbortError';
            const status = isTimeout ? 'timeout' : 'failure';
            const errorCode = isTimeout ? 'TIMEOUT' : 'BAD_GATEWAY';
            const statusCode = isTimeout ? 504 : 502;
            const errMsg = isTimeout
                ? 'Underlying API timed out after 30 seconds'
                : `Underlying API connection failed: ${fetchErr.message}`;
            logger.error('execution.forward_failed', errMsg, { isTimeout });
            // Update failure counter in registry (Requirement 8.7)
            await incrementFailureCounter(sql, capabilityId);
            // Record failure in circuit breaker
            breaker.recordFailure();
            // Write invocation tracking record (Requirement 15.4)
            await insertInvocationRecord(sql, {
                capabilityId,
                callerId: authContext.identityId,
                agentId: agentIdentifier,
                versionNumber,
                status,
                latencyMs,
                errorCode,
                policyDecision: policyDecisionValue,
            });
            try {
                await publishApiLatencyMetric(`${method} ${path}`, latencyMs);
                await publishInvocationSuccessMetric(false);
            }
            catch (mErr) {
                logger.warn('execution.metrics_failed', 'Failed to publish failure metrics', { error: mErr.message });
            }
            return jsonResponse(statusCode, buildErrorResponse(isTimeout ? 'TIMEOUT' : 'INTERNAL_ERROR', errMsg, { requestId, retryEligible: isTimeout }));
        }
        finally {
            clearTimeout(timeoutId);
        }
        const latencyMs = Date.now() - startTime;
        // Handle unsuccessful API response (Requirement 8.4)
        if (!response.ok) {
            const responseText = await response.text();
            logger.warn('execution.api_error_response', 'Underlying API returned error status', {
                status: response.status,
                body: responseText,
            });
            // Update failure counter in registry (Requirement 8.7)
            await incrementFailureCounter(sql, capabilityId);
            // Record failure in circuit breaker
            breaker.recordFailure();
            // Write invocation tracking record (Requirement 15.4)
            await insertInvocationRecord(sql, {
                capabilityId,
                callerId: authContext.identityId,
                agentId: agentIdentifier,
                versionNumber,
                status: 'failure',
                latencyMs,
                errorCode: `API_ERROR_${response.status}`,
                policyDecision: policyDecisionValue,
            });
            try {
                await publishApiLatencyMetric(`${method} ${path}`, latencyMs);
                await publishInvocationSuccessMetric(false);
            }
            catch (mErr) {
                logger.warn('execution.metrics_failed', 'Failed to publish failure metrics', { error: mErr.message });
            }
            const isRetryable = response.status === 429 || response.status === 503 || response.status === 504;
            return jsonResponse(502, buildErrorResponse('INTERNAL_ERROR', `Underlying API failed with status ${response.status}: ${responseText.substring(0, 500)}`, { requestId, retryEligible: isRetryable }));
        }
        // Success path (Requirement 8.6)
        let resultData;
        const responseContentType = response.headers.get('content-type') ?? '';
        if (responseContentType.includes('application/json')) {
            resultData = await response.json();
        }
        else {
            resultData = await response.text();
        }
        // Update success counter in registry (Requirement 8.6)
        await incrementSuccessCounter(sql, capabilityId);
        // Record success in circuit breaker
        breaker.recordSuccess();
        // Write invocation tracking record (Requirement 15.4)
        await insertInvocationRecord(sql, {
            capabilityId,
            callerId: authContext.identityId,
            agentId: agentIdentifier,
            versionNumber,
            status: 'success',
            latencyMs,
            policyDecision: policyDecisionValue,
            parameters: inputParams,
        });
        try {
            await publishApiLatencyMetric(`${method} ${path}`, latencyMs);
            await publishInvocationSuccessMetric(true);
        }
        catch (mErr) {
            logger.warn('execution.metrics_failed', 'Failed to publish success metrics', { error: mErr.message });
        }
        // Publish capability.invoked lifecycle event (Requirement 15.1)
        try {
            await publishLifecycleEvent({
                eventType: EventBridgeConstants.EVENT_CAPABILITY_INVOKED,
                capabilityId,
                actorId: authContext.identityId,
                metadata: { version: versionNumber, latencyMs },
            });
        }
        catch (err) {
            logger.warn('execution.lifecycle_event_failed', 'Failed to publish capability.invoked event', { error: err.message });
        }
        const limitHeaders = rateLimitResult ? {
            'X-RateLimit-Limit': String(rateLimitResult.limit),
            'X-RateLimit-Remaining': String(rateLimitResult.remaining),
            'X-RateLimit-Reset': rateLimitResult.resetTime.toISOString(),
        } : undefined;
        return jsonResponse(200, {
            result: resultData,
            latency_ms: latencyMs,
            capability_id: capabilityId,
            version: versionNumber,
        }, limitHeaders);
    }
    catch (err) {
        if (err instanceof CapabilityOsError) {
            logger.warn('execution.error', err.message, { code: err.code, status: err.statusCode });
            return jsonResponse(err.statusCode, err.toErrorResponse(requestId));
        }
        logger.error('execution.unhandled_error', err.message, {
            error: err.stack,
        });
        return jsonResponse(500, buildErrorResponse('INTERNAL_ERROR', 'Internal server error during invocation', { requestId }));
    }
}
// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
/**
 * Encode a plain object as application/x-www-form-urlencoded, using bracket
 * notation for nested objects/arrays — the convention form-encoded APIs like
 * Stripe and Twilio expect (e.g. `metadata[order_id]=42`,
 * `payment_method_types[0]=card`).
 */
function encodeFormBody(data) {
    const params = new URLSearchParams();
    const append = (key, value) => {
        if (value === undefined || value === null)
            return;
        if (Array.isArray(value)) {
            value.forEach((v, i) => append(`${key}[${i}]`, v));
        }
        else if (typeof value === 'object') {
            for (const [k, v] of Object.entries(value)) {
                append(`${key}[${k}]`, v);
            }
        }
        else {
            params.append(key, String(value));
        }
    };
    if (data && typeof data === 'object' && !Array.isArray(data)) {
        for (const [k, v] of Object.entries(data)) {
            append(k, v);
        }
    }
    return params.toString();
}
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
/**
 * Persist invocation tracking record in invocation_records table (Requirement 15.4)
 */
async function insertInvocationRecord(sql, input) {
    try {
        await sql `
      INSERT INTO invocation_records (
        capability_id,
        caller_id,
        agent_id,
        version_number,
        status,
        latency_ms,
        error_code,
        policy_decision,
        parameters
      ) VALUES (
        ${input.capabilityId},
        ${input.callerId},
        ${input.agentId ?? null},
        ${input.versionNumber},
        ${input.status},
        ${input.latencyMs ?? null},
        ${input.errorCode ?? null},
        ${input.policyDecision ?? null},
        ${input.parameters ? JSON.stringify(input.parameters) : null}::jsonb
      )
    `;
    }
    catch (err) {
        console.error('Failed to write invocation record to database:', err);
    }
}
//# sourceMappingURL=handler.js.map