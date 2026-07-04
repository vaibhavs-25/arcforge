// ---------------------------------------------------------------------------
// Permissions Lambda handler — all /v1/policies routes
// Supports: POST, GET (list), PATCH, DELETE
// ---------------------------------------------------------------------------

import { z } from 'zod';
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
import { authenticateRequest, type AuthContext } from '../auth/authenticator.js';
import { authorizeAction, Action } from '../auth/authorizer.js';
import {
  createPolicy,
  getPolicyById,
  listPolicies,
  updatePolicy,
  deletePolicy,
} from './policyRepository.js';
import type { PolicyCondition } from './policyRepository.js';

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

const PolicyConditionSchema = z.object({
  field: z.string().min(1).max(128),
  operator: z.enum(['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'in', 'not_in']),
  value: z.unknown(),
});

const CreatePolicySchema = z.object({
  agentId: z.string().max(256).optional(),
  capabilityPattern: z.string().max(256).default('*'),
  effect: z.enum(['allow', 'deny']),
  conditions: z.array(PolicyConditionSchema).max(20).default([]),
  requiresApproval: z.boolean().default(false),
  description: z.string().max(512).optional(),
});

const UpdatePolicySchema = z.object({
  agentId: z.string().max(256).nullable().optional(),
  capabilityPattern: z.string().max(256).optional(),
  effect: z.enum(['allow', 'deny']).optional(),
  conditions: z.array(PolicyConditionSchema).max(20).optional(),
  requiresApproval: z.boolean().optional(),
  description: z.string().max(512).optional(),
});

// ---------------------------------------------------------------------------
// Lambda handler entry point
// ---------------------------------------------------------------------------

export async function handler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  const requestId = event.requestContext?.requestId ?? crypto.randomUUID();
  const logger = createLogger(requestId, 'permissions');

  try {
    const method = event.httpMethod.toUpperCase();
    const path = event.resource;

    const sql = getSql();
    const authContext = await authenticateRequest(
      event.headers['Authorization'] ?? event.headers['authorization'],
      sql,
    );

    logger.info('permissions.request', `${method} ${path}`, {
      method,
      path,
      organization_id: authContext.identityId,
    });

    if (path === '/v1/policies' && method === 'POST') {
      return await handleCreatePolicy(event, authContext, sql, logger);
    }
    if (path === '/v1/policies' && method === 'GET') {
      return await handleListPolicies(event, authContext, sql, logger);
    }
    if (path === '/v1/policies/{id}' && method === 'GET') {
      return await handleGetPolicy(event, authContext, sql, logger);
    }
    if (path === '/v1/policies/{id}' && method === 'PATCH') {
      return await handleUpdatePolicy(event, authContext, sql, logger);
    }
    if (path === '/v1/policies/{id}' && method === 'DELETE') {
      return await handleDeletePolicy(event, authContext, sql, logger);
    }

    return jsonResponse(404, buildErrorResponse(ErrorCode.NOT_FOUND, `Route not found: ${method} ${path}`));
  } catch (err) {
    if (err instanceof CapabilityOsError) {
      logger.warn('permissions.error', err.message, { code: err.code });
      return jsonResponse(err.statusCode, err.toErrorResponse(requestId));
    }
    logger.error('permissions.unhandled_error', (err as Error).message, {
      stack: (err as Error).stack,
    });
    return jsonResponse(500, buildErrorResponse(ErrorCode.INTERNAL_ERROR, 'Internal server error'));
  }
}

// ---------------------------------------------------------------------------
// POST /v1/policies — Create policy
// ---------------------------------------------------------------------------

async function handleCreatePolicy(
  event: APIGatewayProxyEvent,
  authContext: AuthContext,
  sql: ReturnType<typeof getSql>,
  logger: ReturnType<typeof createLogger>,
): Promise<APIGatewayProxyResult> {
  // Only providers (organizations) can manage policies
  authorizeAction(authContext, Action.REGISTER);

  const body = parseJsonBody(event.body);
  const parsed = CreatePolicySchema.safeParse(body);
  if (!parsed.success) {
    const errors = parsed.error.errors.map((e) => ({ field: e.path.join('.'), message: e.message }));
    throw new ValidationError('Policy validation failed', errors);
  }

  const data = parsed.data;
  const policy = await createPolicy(sql, {
    organizationId: authContext.identityId,
    agentId: data.agentId,
    capabilityPattern: data.capabilityPattern,
    effect: data.effect,
    conditions: data.conditions as PolicyCondition[],
    requiresApproval: data.requiresApproval,
    description: data.description,
  });

  logger.info('policy.created', `Created ${data.effect} policy for pattern '${data.capabilityPattern}'`, {
    policy_id: policy.id,
    organization_id: authContext.identityId,
    agent_id: data.agentId ?? 'all',
  });

  return jsonResponse(201, formatPolicy(policy));
}

// ---------------------------------------------------------------------------
// GET /v1/policies — List policies
// ---------------------------------------------------------------------------

async function handleListPolicies(
  event: APIGatewayProxyEvent,
  authContext: { identityId: string },
  sql: ReturnType<typeof getSql>,
  _logger: ReturnType<typeof createLogger>,
): Promise<APIGatewayProxyResult> {
  const params = event.queryStringParameters ?? {};
  const agentId = params['agentId'];
  const page = params['page'] ? Math.max(1, parseInt(params['page'], 10)) : 1;
  const pageSize = params['pageSize'] ? Math.min(100, parseInt(params['pageSize'], 10)) : 50;

  const result = await listPolicies(sql, authContext.identityId, agentId, page, pageSize);

  return jsonResponse(200, {
    policies: result.rows.map(formatPolicy),
    total: result.total,
    page,
    pageSize,
  });
}

// ---------------------------------------------------------------------------
// GET /v1/policies/{id} — Get single policy
// ---------------------------------------------------------------------------

async function handleGetPolicy(
  event: APIGatewayProxyEvent,
  authContext: { identityId: string },
  sql: ReturnType<typeof getSql>,
  _logger: ReturnType<typeof createLogger>,
): Promise<APIGatewayProxyResult> {
  const policyId = event.pathParameters?.['id'];
  if (!policyId) throw new ValidationError('Missing policy ID');

  const policy = await getPolicyById(sql, policyId);
  if (!policy) throw new NotFoundError(`Policy '${policyId}' not found`);

  // Enforce organization ownership
  if (policy.organization_id !== authContext.identityId) {
    throw new NotFoundError(`Policy '${policyId}' not found`);
  }

  return jsonResponse(200, formatPolicy(policy));
}

// ---------------------------------------------------------------------------
// PATCH /v1/policies/{id} — Update policy
// ---------------------------------------------------------------------------

async function handleUpdatePolicy(
  event: APIGatewayProxyEvent,
  authContext: AuthContext,
  sql: ReturnType<typeof getSql>,
  logger: ReturnType<typeof createLogger>,
): Promise<APIGatewayProxyResult> {
  authorizeAction(authContext, Action.UPDATE);

  const policyId = event.pathParameters?.['id'];
  if (!policyId) throw new ValidationError('Missing policy ID');

  const existing = await getPolicyById(sql, policyId);
  if (!existing || existing.organization_id !== authContext.identityId) {
    throw new NotFoundError(`Policy '${policyId}' not found`);
  }

  const body = parseJsonBody(event.body);
  const parsed = UpdatePolicySchema.safeParse(body);
  if (!parsed.success) {
    const errors = parsed.error.errors.map((e) => ({ field: e.path.join('.'), message: e.message }));
    throw new ValidationError('Policy update validation failed', errors);
  }

  const updated = await updatePolicy(sql, policyId, authContext.identityId, {
    agentId: parsed.data.agentId === null ? null : parsed.data.agentId,
    capabilityPattern: parsed.data.capabilityPattern,
    effect: parsed.data.effect,
    conditions: parsed.data.conditions as PolicyCondition[] | undefined,
    requiresApproval: parsed.data.requiresApproval,
    description: parsed.data.description,
  });

  if (!updated) throw new NotFoundError(`Policy '${policyId}' not found`);

  logger.info('policy.updated', `Updated policy '${policyId}'`, {
    policy_id: policyId,
    organization_id: authContext.identityId,
  });

  return jsonResponse(200, formatPolicy(updated));
}

// ---------------------------------------------------------------------------
// DELETE /v1/policies/{id} — Delete policy
// ---------------------------------------------------------------------------

async function handleDeletePolicy(
  event: APIGatewayProxyEvent,
  authContext: AuthContext,
  sql: ReturnType<typeof getSql>,
  logger: ReturnType<typeof createLogger>,
): Promise<APIGatewayProxyResult> {
  authorizeAction(authContext, Action.DELETE);

  const policyId = event.pathParameters?.['id'];
  if (!policyId) throw new ValidationError('Missing policy ID');

  const deleted = await deletePolicy(sql, policyId, authContext.identityId);
  if (!deleted) throw new NotFoundError(`Policy '${policyId}' not found`);

  logger.info('policy.deleted', `Deleted policy '${policyId}'`, {
    policy_id: policyId,
    organization_id: authContext.identityId,
  });

  return jsonResponse(200, { message: 'Policy deleted' });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseJsonBody(body: string | null): Record<string, unknown> {
  if (!body) throw new ValidationError('Request body is required');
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

function formatPolicy(policy: Awaited<ReturnType<typeof getPolicyById>>) {
  if (!policy) return null;
  return {
    id: policy.id,
    organizationId: policy.organization_id,
    agentId: policy.agent_id,
    capabilityPattern: policy.capability_pattern,
    effect: policy.effect,
    conditions: policy.conditions,
    requiresApproval: policy.requires_approval,
    description: policy.description,
    createdAt: policy.created_at.toISOString(),
    updatedAt: policy.updated_at.toISOString(),
  };
}
