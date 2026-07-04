// ---------------------------------------------------------------------------
// Observability Lambda handler — /v1/dashboard/ routes
// Supports: GET dashboard statistics for agents and capabilities
// ---------------------------------------------------------------------------
import { createLogger } from '../common/logger.js';
import { buildErrorResponse, ErrorCode, CapabilityOsError, ValidationError, NotFoundError, } from '../common/errors.js';
import { getSql } from '../common/db.js';
import { authenticateRequest } from '../auth/authenticator.js';
import { authorizeAction, Action } from '../auth/authorizer.js';
import { getActiveAgentsSummary, getAgentTimeline, getCapabilityUsageStats, getBlockedInvocations, } from './repository.js';
export async function handler(event) {
    const requestId = event.requestContext?.requestId ?? crypto.randomUUID();
    const logger = createLogger(requestId, 'observability-dashboard');
    try {
        const method = event.httpMethod.toUpperCase();
        const path = event.resource;
        const sql = getSql();
        const authContext = await authenticateRequest(event.headers['Authorization'] ?? event.headers['authorization'], sql);
        logger.info('observability.request', `${method} ${path}`, {
            method,
            path,
            organization_id: authContext.identityId,
        });
        // Enforce organization access
        authorizeAction(authContext, Action.REGISTER);
        if (method !== 'GET') {
            return jsonResponse(405, buildErrorResponse(ErrorCode.VALIDATION_ERROR, 'Method not allowed'));
        }
        if (path === '/v1/dashboard/agents') {
            const result = await getActiveAgentsSummary(sql, authContext.identityId);
            return jsonResponse(200, result);
        }
        if (path === '/v1/dashboard/agents/{agentId}') {
            const agentId = event.pathParameters?.['agentId'];
            if (!agentId)
                throw new ValidationError('Missing agent ID in path');
            const params = event.queryStringParameters ?? {};
            const page = params['page'] ? Math.max(1, parseInt(params['page'], 10)) : 1;
            const pageSize = params['pageSize'] ? Math.min(100, parseInt(params['pageSize'], 10)) : 20;
            const result = await getAgentTimeline(sql, authContext.identityId, agentId, page, pageSize);
            return jsonResponse(200, result);
        }
        if (path === '/v1/dashboard/capabilities/{id}/usage') {
            const capabilityId = event.pathParameters?.['id'];
            if (!capabilityId)
                throw new ValidationError('Missing capability ID in path');
            const result = await getCapabilityUsageStats(sql, authContext.identityId, capabilityId);
            if (!result) {
                throw new NotFoundError(`Capability '${capabilityId}' not found or belongs to another organization`);
            }
            return jsonResponse(200, result);
        }
        if (path === '/v1/dashboard/blocked') {
            const params = event.queryStringParameters ?? {};
            const page = params['page'] ? Math.max(1, parseInt(params['page'], 10)) : 1;
            const pageSize = params['pageSize'] ? Math.min(100, parseInt(params['pageSize'], 10)) : 20;
            const result = await getBlockedInvocations(sql, authContext.identityId, page, pageSize);
            return jsonResponse(200, result);
        }
        return jsonResponse(404, buildErrorResponse(ErrorCode.NOT_FOUND, `Route not found: ${method} ${path}`));
    }
    catch (err) {
        if (err instanceof CapabilityOsError) {
            logger.warn('observability.error', err.message, { code: err.code });
            return jsonResponse(err.statusCode, err.toErrorResponse(requestId));
        }
        logger.error('observability.unhandled_error', err.message, {
            stack: err.stack,
        });
        return jsonResponse(500, buildErrorResponse(ErrorCode.INTERNAL_ERROR, 'Internal server error'));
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
//# sourceMappingURL=handler.js.map