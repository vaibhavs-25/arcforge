// ---------------------------------------------------------------------------
// Execution Lambda handler — capability invocation proxy
// Requirements: 8.1–8.7, 10.2, 12.4, 15.1, 15.4
// ---------------------------------------------------------------------------

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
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
import {
  buildErrorResponse,
  ValidationError,
  NotFoundError,
  CapabilityOsError,
} from '../common/errors.js';
import {
  publishApiRequestMetric,
  publishApiLatencyMetric,
  publishInvocationSuccessMetric,
} from '../common/metrics.js';
import { trackRequest } from '../common/rate_limiter.js';
import { evaluatePolicy } from '../permissions/policyEngine.js';
import { assertPublicUrl } from '../common/ssrf.js';
import { computeArtifactHash } from '../common/artifactHash.js';
import { normalizeParameters } from '../common/requestNormalizer.js';
import { getWindowUsage, wouldExceedVelocity, type VelocityLimit } from '../common/velocity.js';
import { getValidApproval, hasStaleApproval } from '../permissions/approvalRepository.js';
import { resolveCredential, envCredentialStore } from '../common/credentialBroker.js';
import {
  validateClaim,
  computeClaimDigest,
  evaluateClaim,
  type ActionClaim,
  type ClaimVerdict,
} from '../common/actionClaim.js';
import { runFactVerification } from './factVerification.js';
import { parseFactRules } from '../permissions/factRule.js';

// ---------------------------------------------------------------------------
// Lambda handler
// ---------------------------------------------------------------------------

export async function handler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  const requestId = event.requestContext?.requestId ?? crypto.randomUUID();
  const logger = createLogger(requestId, 'execution-proxy');

  const method = event.httpMethod.toUpperCase();
  const path = event.resource;

  logger.info('execution.start', `${method} ${path}`, { method, path });

  try {
    await publishApiRequestMetric(`${method} ${path}`);
  } catch (err) {
    logger.warn('execution.metrics_failed', 'Failed to publish request metric', { error: (err as Error).message });
  }

  let sql;
  try {
    sql = getSql();
  } catch (err) {
    logger.error('execution.db_connection_error', (err as Error).message);
    return jsonResponse(500, buildErrorResponse('INTERNAL_ERROR', 'Database connection failed', { requestId }));
  }

  try {
    // 1. Authenticate caller (Requirement 9.1)
    const authContext = await authenticateRequest(
      event.headers['Authorization'] ?? event.headers['authorization'],
      sql,
    );

    // Enforce authorization (Requirement 9.5: all authenticated identities can invoke)
    authorizeAction(authContext, Action.INVOKE);

    // Rate limiting tracking (Task 11.3 / Requirements 13.x)
    let rateLimitResult: any = null;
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

        return jsonResponse(
          429,
          buildErrorResponse('RATE_LIMIT_EXCEEDED', 'Rate limit exceeded. Please try again later.'),
          limitHeaders,
        );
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
    // Normalize once, so the policy check and the outbound request are evaluated
    // against the exact same canonical parameters (check == use).
    const inputParams = normalizeParameters((body['parameters'] as Record<string, unknown>) ?? {});
    const requestedVersion = body['version'] !== undefined ? Number(body['version']) : undefined;

    // Idempotency key (body or header) — lets safe retries not double-execute.
    const idempotencyKey =
      (body['idempotencyKey'] as string | undefined) ??
      (event.headers['Idempotency-Key'] as string | undefined) ??
      (event.headers['idempotency-key'] as string | undefined);

    let schema: Record<string, unknown>;
    let invocationMethod: Record<string, any>;
    let versionNumber: number;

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
    } else {
      schema = typeof capability.input_schema === 'string' ? JSON.parse(capability.input_schema) : capability.input_schema;
      invocationMethod = typeof capability.invocation_method === 'string' ? JSON.parse(capability.invocation_method) : capability.invocation_method;
      versionNumber = capability.current_version;
    }

    // Hash the tool as it exists right now. Approvals bind to this exact hash, so
    // a tool that was re-registered/changed after approval will not match and
    // stays gated (closes the TOCTOU gap).
    const currentArtifactHash = computeArtifactHash({ invocationMethod, inputSchema: schema });

    // A velocity budget, if the matched allow policy carries one, is enforced
    // after the policy decision (below).
    let velocityLimit: VelocityLimit | null = null;

    // 3. Check Circuit Breaker (Requirement 10.2)
    const breaker = new CapabilityCircuitBreaker(capabilityId);
    if (!breaker.checkCallAllowed()) {
      logger.warn('execution.circuit_breaker_open', 'Request blocked by circuit breaker', { capability_id: capabilityId });
      return jsonResponse(503, buildErrorResponse(
        'INTERNAL_ERROR',
        'Circuit breaker is OPEN for this capability. Please try again later.',
        { requestId }
      ));
    }

    // 4. Evaluate permission policy (Permission Engine — Module 5)
    //    The identity used to SELECT which policies apply must come from the
    //    authenticated context, never from the request body. A hijacked or
    //    prompt-injected agent must not be able to pick a different, laxer
    //    agent's policies by asserting someone else's id. A body-supplied
    //    agentId is therefore honored only when it matches the authenticated
    //    identity; any other value is ignored and logged.
    //    TODO: support delegated identities here via a verified delegation check
    //    (signed delegation token), rather than trusting a body field.
    const claimedAgentId = body['agentId'] as string | undefined;
    if (claimedAgentId && claimedAgentId !== authContext.identityId) {
      logger.warn(
        'execution.agent_id_ignored',
        'Ignoring body-supplied agentId that does not match the authenticated identity',
        { claimed_agent_id: claimedAgentId, authenticated_identity: authContext.identityId },
      );
    }
    const agentIdentifier: string = authContext.identityId;

    // 3b. Bounded action claim (opt-in), v2 — parse + verify the agent's declared
    //     intent up front, so the approval flow can bind to it and the
    //     fail-closed "unknown is not match" rule can route an unverifiable claim
    //     to Review. No claim in the body -> behavior unchanged (claimPresent
    //     false, no claim check). The claim only ever ADDS restriction.
    const rawClaim = body['claim'];
    const claimPresent = rawClaim !== undefined && rawClaim !== null;
    let claimDigest: string | null = null;
    let claimVerdict: ClaimVerdict = { kind: 'ok' };
    if (claimPresent) {
      const shape = validateClaim(rawClaim);
      if (!shape.valid) {
        // A malformed claim is a 400 — we will not guess the agent's intent.
        logger.warn('execution.claim_malformed', 'Malformed action claim', { capability_id: capabilityId });
        return jsonResponse(400, buildErrorResponse(
          ErrorCode.VALIDATION_ERROR,
          'Malformed action claim',
          { details: shape.errors, requestId, retryEligible: false },
        ));
      }
      const parsedClaim = rawClaim as ActionClaim;
      // Canonical SHA-256 of the claim, bound into approvals exactly like the
      // artifact hash (see approvalRepository) so an approval granted for one
      // declared intent cannot be replayed for a different one.
      claimDigest = computeClaimDigest(parsedClaim);
      // "unknown is not match": present-and-violating -> DENY; cannot-resolve ->
      // Review. Applied below, after the policy decision resolves.
      claimVerdict = evaluateClaim(parsedClaim, inputParams);
    }

    // 3c. Per-capability requires_claim (opt-in). If the capability requires a
    //     declared claim and none was provided, there is nothing to review, so
    //     deny with CLAIM_REQUIRED. Optional when the flag is false.
    if (capability.requires_claim === true && !claimPresent) {
      logger.warn('execution.claim_required', 'Capability requires a declared action claim but none was provided', {
        capability_id: capabilityId,
      });
      await insertInvocationRecord(sql, {
        capabilityId,
        callerId: authContext.identityId,
        agentId: agentIdentifier,
        versionNumber,
        status: 'rejected',
        errorCode: ErrorCode.CLAIM_REQUIRED,
        policyDecision: PolicyDecision.DENY,
        parameters: inputParams,
      });
      return jsonResponse(403, buildErrorResponse(
        ErrorCode.CLAIM_REQUIRED,
        'This capability requires a declared action claim; none was provided.',
        { requestId, retryEligible: false },
      ));
    }

    let policyDecisionValue = PolicyDecision.NO_POLICY;
    try {
      const policyResult = await evaluatePolicy(sql, {
        organizationId: capability.provider_id,
        agentId: agentIdentifier,
        capabilityName: capability.name,
        parameters: inputParams,
      });

      policyDecisionValue = policyResult.decision;
      velocityLimit = policyResult.velocity ?? null;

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
        return jsonResponse(403, buildErrorResponse(
          ErrorCode.POLICY_DENIED,
          policyResult.reason,
          { requestId, retryEligible: false },
        ));
      }

      if (policyResult.decision === PolicyDecision.APPROVAL_REQUIRED) {
        // An approval only counts if it was granted for the tool's CURRENT
        // artifact hash. If the tool changed since approval, no approval matches
        // and we stay gated (fail closed).
        // The approval must match BOTH the current artifact hash (the exact tool)
        // and the current claim digest (the exact declared intent). claimDigest
        // is null when no claim was declared, which matches pre-v2 approvals.
        const approval = await getValidApproval(sql, {
          capabilityId,
          agentId: agentIdentifier,
          artifactHash: currentArtifactHash,
          claimDigest,
        });

        if (approval) {
          policyDecisionValue = PolicyDecision.ALLOW;
          logger.info('execution.approval_matched', 'Valid approval bound to current artifact hash and claim digest', {
            capability_id: capabilityId,
            approval_id: approval.id,
          });
          // fall through to execution
        } else {
          const stale = await hasStaleApproval(sql, {
            capabilityId,
            agentId: agentIdentifier,
            currentHash: currentArtifactHash,
            currentClaimDigest: claimDigest,
          });
          const reason = stale
            ? 'This tool has changed since it was last approved; the prior approval is stale. Re-approval is required.'
            : policyResult.reason;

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
            message: reason,
            capabilityId,
            requiresApproval: true,
            staleApproval: stale,
            artifactHash: currentArtifactHash,
            // The approver must bind this exact declared intent, not just the tool.
            claimDigest,
            matchedPolicyId: policyResult.matchedPolicyId,
          });
        }
      }
    } catch (policyErr) {
      // Fail closed: a guardrail that silently allows on error is worse than no
      // guardrail. Deny by default when policy evaluation cannot complete.
      // Set POLICY_FAIL_OPEN=true only for deliberately permissive environments.
      const failOpen = process.env['POLICY_FAIL_OPEN'] === 'true';
      logger.error(
        'execution.policy_engine_error',
        `Policy engine error — ${failOpen ? 'failing open (allow)' : 'failing closed (deny)'}`,
        { error: (policyErr as Error).message, capability_id: capabilityId },
      );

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
        return jsonResponse(403, buildErrorResponse(
          ErrorCode.POLICY_DENIED,
          'Policy evaluation failed; request denied by fail-closed policy.',
          { requestId, retryEligible: false },
        ));
      }
    }

    // 4a. Default posture for an unmatched call (NO_POLICY). The gateway now
    //     fails CLOSED: a call that matched no allow policy is DENIED by default,
    //     inverting the earlier default-allow behavior so a tool with no policy
    //     authored for it cannot be invoked by accident. A DENY or a satisfied
    //     APPROVAL_REQUIRED was already handled above; only NO_POLICY and ALLOW
    //     reach here, so this governs NO_POLICY alone (ALLOW always proceeds).
    //
    //     Opt out to default-allow where a no-policy call must still proceed
    //     (e.g. the containment demo / seeded capabilities): set the
    //     per-capability `default_allow` flag, or the global env
    //     `POLICY_DEFAULT_ALLOW=true`.
    //
    //     Precedence (deny beats allow; per-capability flag wins over env):
    //       1. Forced deny — capability.default_deny, or the legacy
    //          POLICY_DEFAULT_DENY env — always denies, overriding any allow.
    //       2. Per-capability allow — default_allow=true proceeds.
    //       3. Env allow — POLICY_DEFAULT_ALLOW=true proceeds when the capability
    //          sets no allow override.
    //       4. Otherwise — deny (fail-closed default).
    if (policyDecisionValue === PolicyDecision.NO_POLICY) {
      const forcedDeny =
        capability.default_deny === true ||
        process.env['POLICY_DEFAULT_DENY'] === 'true';
      const allowOptOut =
        !forcedDeny &&
        (capability.default_allow === true ||
          process.env['POLICY_DEFAULT_ALLOW'] === 'true');

      if (!allowOptOut) {
        logger.warn('execution.default_deny', 'No matching allow policy; denied by default-deny posture', {
          capability_id: capabilityId,
          agent_id: agentIdentifier,
        });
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
        return jsonResponse(403, buildErrorResponse(
          ErrorCode.POLICY_DENIED,
          'No matching allow policy for this call; denied by the default-deny posture.',
          { requestId, retryEligible: false },
        ));
      }

      logger.info('execution.default_allow', 'No matching allow policy; proceeding under default-allow opt-out', {
        capability_id: capabilityId,
        agent_id: agentIdentifier,
      });
    }

    // 4b. Velocity / cumulative budget — stop many small calls slipping past a
    //     per-transaction cap (e.g. 201 x $49 vs a $50/tx limit).
    const callAmount = toNumber(getPath(inputParams, velocityLimit?.amountField ?? '_body.amount')) ?? 0;
    if (velocityLimit) {
      const usage = await getWindowUsage(sql, {
        capabilityId,
        agentId: agentIdentifier,
        windowSeconds: velocityLimit.windowSeconds,
      });
      const check = wouldExceedVelocity(usage, callAmount, velocityLimit);
      if (check.exceeded) {
        logger.warn('execution.velocity_exceeded', check.reason ?? 'Velocity limit exceeded', {
          capability_id: capabilityId,
          agent_id: agentIdentifier,
        });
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
        return jsonResponse(403, buildErrorResponse(
          ErrorCode.POLICY_DENIED,
          check.reason ?? 'Velocity limit exceeded',
          { requestId, retryEligible: false },
        ));
      }
    }

    // 4c. Idempotency — a repeated key that already succeeded is not re-executed.
    if (idempotencyKey) {
      const prior = await sql`
        SELECT id FROM invocation_records
        WHERE capability_id = ${capabilityId}
          AND idempotency_key = ${idempotencyKey}
          AND status = 'success'
        LIMIT 1
      `;
      if (prior.length > 0) {
        logger.info('execution.idempotent_replay', 'Duplicate idempotency key; not re-executing', {
          capability_id: capabilityId,
        });
        return jsonResponse(200, {
          result: null,
          replayed: true,
          capability_id: capabilityId,
          version: versionNumber,
          message: 'Already processed for this idempotency key; not re-executed.',
        });
      }
    }

    // 4d. Enforce idempotency for side-effecting capabilities that opt in. A tool
    //     flagged requires_idempotency_key must not run without a key, so a looped
    //     or retried agent cannot double-execute a payment/transfer. Opt-in:
    //     default false, so nothing changes for tools that do not set the flag.
    if (capability.requires_idempotency_key && !idempotencyKey) {
      logger.warn('execution.idempotency_required', 'Capability requires an idempotency key but none was provided', {
        capability_id: capabilityId,
      });
      await insertInvocationRecord(sql, {
        capabilityId,
        callerId: authContext.identityId,
        agentId: agentIdentifier,
        versionNumber,
        status: 'rejected',
        errorCode: 'IDEMPOTENCY_REQUIRED',
        policyDecision: policyDecisionValue,
        parameters: inputParams,
      });
      return jsonResponse(400, buildErrorResponse(
        'IDEMPOTENCY_REQUIRED',
        'This capability requires an idempotency key. Provide an Idempotency-Key header or idempotencyKey in the body.',
        { requestId, retryEligible: false },
      ));
    }

    // 4e. Bounded action claim (opt-in), v2 — apply the declared claim's verdict
    //     against the actual request. The claim only ever ADDS restriction
    //     (deny/review); a fully-satisfied claim does NOT by itself force ALLOW,
    //     so the rest of the pipeline above still governs. Fail-closed rule
    //     ("unknown is not match"):
    //       - violation    (a constrained field is present and breaks the claim)
    //                      -> hard DENY with CLAIM_EXCEEDED.
    //       - unverifiable (a constrained field cannot be resolved at all)
    //                      -> route to the non-executing Review tier, never ALLOW.
    if (claimPresent && claimVerdict.kind === 'violation') {
      logger.warn('execution.claim_exceeded', claimVerdict.reason, { capability_id: capabilityId });
      await insertInvocationRecord(sql, {
        capabilityId,
        callerId: authContext.identityId,
        agentId: agentIdentifier,
        versionNumber,
        status: 'rejected',
        errorCode: ErrorCode.CLAIM_EXCEEDED,
        policyDecision: PolicyDecision.DENY,
        parameters: inputParams,
      });
      return jsonResponse(403, buildErrorResponse(
        ErrorCode.CLAIM_EXCEEDED,
        claimVerdict.reason,
        { requestId, retryEligible: false },
      ));
    }

    if (claimPresent && claimVerdict.kind === 'unverifiable') {
      // We cannot even compare the claimed field to the request, so we will not
      // silently pass. Route to Review (APPROVAL_REQUIRED). A human can approve
      // this exact declared intent; the approval binds the claim digest, so it
      // will not satisfy a different claim later. If the policy path above already
      // matched an approval bound to this claim digest, getValidApproval matches
      // again here and the call proceeds (a human reviewed this intent).
      const approval = await getValidApproval(sql, {
        capabilityId,
        agentId: agentIdentifier,
        artifactHash: currentArtifactHash,
        claimDigest,
      });
      if (!approval) {
        const stale = await hasStaleApproval(sql, {
          capabilityId,
          agentId: agentIdentifier,
          currentHash: currentArtifactHash,
          currentClaimDigest: claimDigest,
        });
        logger.warn('execution.claim_unverifiable', claimVerdict.reason, { capability_id: capabilityId });
        await insertInvocationRecord(sql, {
          capabilityId,
          callerId: authContext.identityId,
          agentId: agentIdentifier,
          versionNumber,
          status: 'rejected',
          errorCode: ErrorCode.APPROVAL_REQUIRED,
          policyDecision: PolicyDecision.APPROVAL_REQUIRED,
          parameters: inputParams,
        });
        return jsonResponse(202, {
          status: 'approval_required',
          message: `Action claim is unverifiable and was routed to review: ${claimVerdict.reason}`,
          capabilityId,
          requiresApproval: true,
          staleApproval: stale,
          artifactHash: currentArtifactHash,
          claimDigest,
        });
      }
    }

    // 4f. Server-held facts (opt-in, bounded action claims v2 item 5) — verify
    //     the request against the customer's system of truth through a generic
    //     FactSource port. Skipped entirely when the capability declares no
    //     fact_rules (behavior unchanged). The stage only ADDS restriction:
    //       - a check that fails on resolved values -> DENY (FACT_CHECK_FAILED).
    //       - a value that cannot be resolved because a fact is unknown -> fail
    //         closed per the rule's onUnverifiable: Review (APPROVAL_REQUIRED,
    //         default) or DENY (FACT_UNVERIFIABLE). "unknown is not match".
    const factRules = parseFactRules(capability.fact_rules);
    if (factRules.length > 0) {
      const factVerdict = await runFactVerification({
        factRules,
        params: inputParams,
        context: {
          caller: {
            identity_id: authContext.identityId,
            identity_type: authContext.identityType,
            tenant_id: authContext.identityId,
            agent_id: agentIdentifier,
          },
        },
      });

      if (factVerdict.kind === 'deny') {
        logger.warn('execution.fact_check_failed', factVerdict.reason, { capability_id: capabilityId });
        await insertInvocationRecord(sql, {
          capabilityId,
          callerId: authContext.identityId,
          agentId: agentIdentifier,
          versionNumber,
          status: 'rejected',
          errorCode: factVerdict.code,
          policyDecision: PolicyDecision.DENY,
          parameters: inputParams,
        });
        return jsonResponse(403, buildErrorResponse(
          factVerdict.code,
          factVerdict.reason,
          { requestId, retryEligible: false },
        ));
      }

      if (factVerdict.kind === 'review') {
        // A fact could not be verified; we will not silently pass. Route to the
        // non-executing Review tier exactly like an unverifiable action claim.
        logger.warn('execution.fact_unverifiable', factVerdict.reason, { capability_id: capabilityId });
        await insertInvocationRecord(sql, {
          capabilityId,
          callerId: authContext.identityId,
          agentId: agentIdentifier,
          versionNumber,
          status: 'rejected',
          errorCode: ErrorCode.APPROVAL_REQUIRED,
          policyDecision: PolicyDecision.APPROVAL_REQUIRED,
          parameters: inputParams,
        });
        return jsonResponse(202, {
          status: 'approval_required',
          message: `A server-held fact could not be verified and was routed to review: ${factVerdict.reason}`,
          capabilityId,
          requiresApproval: true,
          artifactHash: currentArtifactHash,
          claimDigest,
        });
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

      return jsonResponse(400, buildErrorResponse(
        'VALIDATION_ERROR',
        'Input parameters do not conform to schema',
        { details, requestId }
      ));
    }

    // 5b. SSRF egress guard: refuse to forward to internal / link-local /
    //     loopback / metadata hosts supplied via the capability registry.
    assertPublicUrl(invocationMethod.baseUrl);

    // 6. Forward request to the underlying API (Requirement 8.1)
    const startTime = Date.now();
    let response: Response;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30_000); // 30s timeout (Requirement 8.5)

    // Construct path & query parameters
    let urlPath = invocationMethod.path || '/';
    const queryParams = new URLSearchParams();
    const headers: Record<string, string> = {};

    // Content type the upstream expects for the request body. Defaults to JSON,
    // but form-encoded APIs (Stripe, Twilio, SendGrid, OAuth token endpoints)
    // declare application/x-www-form-urlencoded — honoring it is what lets those
    // APIs be governed through the proxy instead of rejecting our JSON body.
    const requestContentType: string =
      (invocationMethod.requestContentType as string | undefined) ?? 'application/json';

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
        if (val) headers[k] = val as string;
      }
    }

    // Map the explicit target-auth header to Authorization for the upstream.
    const targetAuth = event.headers['X-Auth-Target'] || event.headers['x-auth-target'];
    if (targetAuth) {
      headers['authorization'] = targetAuth as string;
    }

    // Credential broker: the caller may pass an opaque reference (X-Cred-Ref)
    // instead of a raw secret. The broker resolves it server-side, so the agent
    // never holds the credential. Fail closed if the reference is unknown.
    const credRef = event.headers['X-Cred-Ref'] || event.headers['x-cred-ref'];
    if (credRef) {
      const resolved = await resolveCredential(String(credRef), envCredentialStore());
      if (!resolved) {
        return jsonResponse(400, buildErrorResponse(
          'VALIDATION_ERROR',
          `Unknown credential reference '${credRef}'`,
          { requestId },
        ));
      }
      headers['authorization'] = resolved;
    }

    // Forward the idempotency key so the upstream (Stripe, etc.) also dedupes.
    if (idempotencyKey) {
      headers['Idempotency-Key'] = idempotencyKey;
    }

    const paramsList = (invocationMethod.parameters as any[]) || [];
    for (const p of paramsList) {
      const value = inputParams[p.name];
      if (p.in === 'path') {
        urlPath = urlPath.replace(`{${p.name}}`, encodeURIComponent(String(value ?? '')));
      } else if (p.in === 'query' && value !== undefined) {
        queryParams.set(p.name, String(value));
      } else if (p.in === 'header' && value !== undefined) {
        headers[p.name] = String(value);
      }
    }

    let requestBody: string | undefined = undefined;
    if (invocationMethod.hasRequestBody) {
      const bodyData = inputParams['_body'] !== undefined ? inputParams['_body'] : { ...inputParams };
      // Remove mapped path/query/header parameters from the body data
      if (typeof bodyData === 'object' && bodyData !== null) {
        for (const p of paramsList) {
          if (p.in !== 'body' && p.name in (bodyData as any)) {
            delete (bodyData as any)[p.name];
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
    } catch (fetchErr) {
      const latencyMs = Date.now() - startTime;
      const isTimeout = fetchErr instanceof Error && fetchErr.name === 'AbortError';
      const status = isTimeout ? 'timeout' : 'failure';
      const errorCode = isTimeout ? 'TIMEOUT' : 'BAD_GATEWAY';
      const statusCode = isTimeout ? 504 : 502;
      const errMsg = isTimeout
        ? 'Underlying API timed out after 30 seconds'
        : `Underlying API connection failed: ${(fetchErr as Error).message}`;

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
      } catch (mErr) {
        logger.warn('execution.metrics_failed', 'Failed to publish failure metrics', { error: (mErr as Error).message });
      }

      return jsonResponse(statusCode, buildErrorResponse(
        isTimeout ? 'TIMEOUT' : 'INTERNAL_ERROR',
        errMsg,
        { requestId, retryEligible: isTimeout }
      ));
    } finally {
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
      } catch (mErr) {
        logger.warn('execution.metrics_failed', 'Failed to publish failure metrics', { error: (mErr as Error).message });
      }

      const isRetryable = response.status === 429 || response.status === 503 || response.status === 504;

      return jsonResponse(502, buildErrorResponse(
        'INTERNAL_ERROR',
        `Underlying API failed with status ${response.status}: ${responseText.substring(0, 500)}`,
        { requestId, retryEligible: isRetryable }
      ));
    }

    // Success path (Requirement 8.6)
    let resultData: unknown;
    const responseContentType = response.headers.get('content-type') ?? '';
    if (responseContentType.includes('application/json')) {
      resultData = await response.json();
    } else {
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
      amount: callAmount || undefined,
      idempotencyKey,
    });

    try {
      await publishApiLatencyMetric(`${method} ${path}`, latencyMs);
      await publishInvocationSuccessMetric(true);
    } catch (mErr) {
      logger.warn('execution.metrics_failed', 'Failed to publish success metrics', { error: (mErr as Error).message });
    }

    // Publish capability.invoked lifecycle event (Requirement 15.1)
    try {
      await publishLifecycleEvent({
        eventType: EventBridgeConstants.EVENT_CAPABILITY_INVOKED,
        capabilityId,
        actorId: authContext.identityId,
        metadata: { version: versionNumber, latencyMs },
      });
    } catch (err) {
      logger.warn('execution.lifecycle_event_failed', 'Failed to publish capability.invoked event', { error: (err as Error).message });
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
  } catch (err) {
    if (err instanceof CapabilityOsError) {
      logger.warn('execution.error', err.message, { code: err.code, status: err.statusCode });
      return jsonResponse(err.statusCode, err.toErrorResponse(requestId));
    }

    logger.error('execution.unhandled_error', (err as Error).message, {
      error: (err as Error).stack,
    });
    return jsonResponse(500, buildErrorResponse(
      'INTERNAL_ERROR',
      'Internal server error during invocation',
      { requestId }
    ));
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
function encodeFormBody(data: unknown): string {
  const params = new URLSearchParams();
  const append = (key: string, value: unknown): void => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((v, i) => append(`${key}[${i}]`, v));
    } else if (typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        append(`${key}[${k}]`, v);
      }
    } else {
      params.append(key, String(value));
    }
  };
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      append(k, v);
    }
  }
  return params.toString();
}

function parseJsonBody(body: string | null): Record<string, unknown> {
  if (!body) {
    throw new ValidationError('Request body is required');
  }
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

interface InvocationInsertInput {
  capabilityId: string;
  callerId: string;
  agentId?: string;
  versionNumber: number;
  status: 'success' | 'failure' | 'timeout' | 'rejected';
  latencyMs?: number;
  errorCode?: string;
  policyDecision?: string;
  parameters?: Record<string, unknown>;
  /** Amount moved by this call (for cumulative/velocity budgets). */
  amount?: number;
  /** Idempotency key (for safe, non-duplicating retries). */
  idempotencyKey?: string;
}

/** Resolve a dot-path (e.g. "_body.amount") within an object. */
function getPath(obj: Record<string, unknown>, path: string): unknown {
  let current: unknown = obj;
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Coerce a value to a finite number, or null. */
function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Persist invocation tracking record in invocation_records table (Requirement 15.4)
 */
async function insertInvocationRecord(
  sql: ReturnType<typeof getSql>,
  input: InvocationInsertInput,
): Promise<void> {
  try {
    await sql`
      INSERT INTO invocation_records (
        capability_id,
        caller_id,
        agent_id,
        version_number,
        status,
        latency_ms,
        error_code,
        policy_decision,
        parameters,
        amount,
        idempotency_key
      ) VALUES (
        ${input.capabilityId},
        ${input.callerId},
        ${input.agentId ?? null},
        ${input.versionNumber},
        ${input.status},
        ${input.latencyMs ?? null},
        ${input.errorCode ?? null},
        ${input.policyDecision ?? null},
        ${input.parameters ? JSON.stringify(input.parameters) : null}::jsonb,
        ${input.amount ?? null},
        ${input.idempotencyKey ?? null}
      )
    `;
  } catch (err) {
    console.error('Failed to write invocation record to database:', err);
  }
}
