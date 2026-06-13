// ---------------------------------------------------------------------------
// Testing Service Lambda handler — all /v1/test/ routes
// Supports: POST run test, GET latest report
// ---------------------------------------------------------------------------

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { createLogger } from '../common/logger.js';
import {
  buildErrorResponse,
  ErrorCode,
  CapabilityOsError,
  ValidationError,
  NotFoundError,
} from '../common/errors.js';
import { getSql } from '../common/db.js';
import { authenticateRequest } from '../auth/authenticator.js';
import { authorizeAction, Action } from '../auth/authorizer.js';
import {
  runApiValidationTest,
  runMcpComplianceTest,
  getLatestTestReport,
} from './testRunner.js';

export async function handler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  const requestId = event.requestContext?.requestId ?? crypto.randomUUID();
  const logger = createLogger(requestId, 'capability-testing');

  try {
    const method = event.httpMethod.toUpperCase();
    const path = event.resource;

    const sql = getSql();
    const authContext = await authenticateRequest(
      event.headers['Authorization'] ?? event.headers['authorization'],
      sql,
    );

    logger.info('testing.request', `${method} ${path}`, {
      method,
      path,
      organization_id: authContext.identityId,
    });

    // Enforce organization access (requires provider permission to test)
    authorizeAction(authContext, Action.REGISTER);

    if (path === '/v1/test/capability/{id}' && method === 'POST') {
      const capabilityId = event.pathParameters?.['id'];
      if (!capabilityId) throw new ValidationError('Missing capability ID in path');

      const body = parseJsonBody(event.body);
      const parameters = (body['parameters'] as Record<string, unknown>) ?? {};

      // Capture headers (e.g. auth headers) to pass to the tested endpoint
      const forwardHeaders: Record<string, string> = {};
      const incomingHeaders = event.headers;
      for (const [key, val] of Object.entries(incomingHeaders)) {
        const k = key.toLowerCase();
        if (k === 'authorization' || k === 'x-api-key' || k.startsWith('x-api-') || k.startsWith('x-auth-')) {
          if (val) forwardHeaders[k] = val as string;
        }
      }

      const result = await runApiValidationTest(sql, capabilityId, authContext.identityId, parameters, forwardHeaders);
      return jsonResponse(200, result);
    }

    if (path === '/v1/test/mcp/{id}' && method === 'POST') {
      const capabilityId = event.pathParameters?.['id'];
      if (!capabilityId) throw new ValidationError('Missing capability ID in path');

      const result = await runMcpComplianceTest(sql, capabilityId, authContext.identityId);
      return jsonResponse(200, result);
    }

    if (path === '/v1/test/capability/{id}/report' && method === 'GET') {
      const capabilityId = event.pathParameters?.['id'];
      if (!capabilityId) throw new ValidationError('Missing capability ID in path');

      const report = await getLatestTestReport(sql, capabilityId, authContext.identityId);
      if (!report) {
        throw new NotFoundError(`No test reports found for capability '${capabilityId}'`);
      }
      return jsonResponse(200, report);
    }

    return jsonResponse(404, buildErrorResponse(ErrorCode.NOT_FOUND, `Route not found: ${method} ${path}`));
  } catch (err) {
    if (err instanceof CapabilityOsError) {
      logger.warn('testing.error', err.message, { code: err.code });
      return jsonResponse(err.statusCode, err.toErrorResponse(requestId));
    }
    logger.error('testing.unhandled_error', (err as Error).message, {
      stack: (err as Error).stack,
    });
    return jsonResponse(500, buildErrorResponse(ErrorCode.INTERNAL_ERROR, 'Internal server error'));
  }
}

function parseJsonBody(body: string | null): Record<string, unknown> {
  if (!body) return {};
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    throw new ValidationError('Request body must be valid JSON');
  }
}

function jsonResponse(
  statusCode: number,
  body: unknown,
  headers?: Record<string, string>,
): APIGatewayProxyResult {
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
