import { z } from 'zod';
// ---------------------------------------------------------------------------
// Zod schemas for the canonical Error Response Format (design doc §Error Response Format)
// ---------------------------------------------------------------------------
export const ErrorDetailSchema = z.object({
    field: z.string(),
    message: z.string(),
});
export const ErrorBodySchema = z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(ErrorDetailSchema).optional(),
    request_id: z.string().uuid().optional(),
    retry_eligible: z.boolean(),
});
export const ErrorResponseSchema = z.object({
    error: ErrorBodySchema,
});
// ---------------------------------------------------------------------------
// Well-known error codes
// ---------------------------------------------------------------------------
export const ErrorCode = {
    // 400
    VALIDATION_ERROR: 'VALIDATION_ERROR',
    MISSING_REQUIRED_FIELD: 'MISSING_REQUIRED_FIELD',
    INVALID_SCHEMA: 'INVALID_SCHEMA',
    SCHEMA_TOO_LARGE: 'SCHEMA_TOO_LARGE',
    INVALID_QUERY: 'INVALID_QUERY',
    DANGEROUS_INPUT: 'DANGEROUS_INPUT',
    // 401
    MISSING_CREDENTIALS: 'MISSING_CREDENTIALS',
    MALFORMED_CREDENTIALS: 'MALFORMED_CREDENTIALS',
    EXPIRED_CREDENTIALS: 'EXPIRED_CREDENTIALS',
    REVOKED_CREDENTIALS: 'REVOKED_CREDENTIALS',
    // 403
    FORBIDDEN: 'FORBIDDEN',
    POLICY_DENIED: 'POLICY_DENIED',
    // 202 / approval gate
    APPROVAL_REQUIRED: 'APPROVAL_REQUIRED',
    // 404
    NOT_FOUND: 'NOT_FOUND',
    // 409
    CONFLICT: 'CONFLICT',
    // 429
    RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
    // 500 / 5xx
    INTERNAL_ERROR: 'INTERNAL_ERROR',
    GENERATION_FAILED: 'GENERATION_FAILED',
    PUBLICATION_FAILED: 'PUBLICATION_FAILED',
    // 504
    TIMEOUT: 'TIMEOUT',
};
// ---------------------------------------------------------------------------
// Factory helpers
// ---------------------------------------------------------------------------
/**
 * Build a well-formed ErrorResponse object.
 */
export function buildErrorResponse(code, message, options) {
    return {
        error: {
            code,
            message,
            details: options?.details,
            request_id: options?.requestId,
            retry_eligible: options?.retryEligible ?? false,
        },
    };
}
// ---------------------------------------------------------------------------
// Typed error classes (thrown internally, converted to HTTP responses at the
// Lambda handler boundary)
// ---------------------------------------------------------------------------
export class CapabilityOsError extends Error {
    code;
    statusCode;
    details;
    retryEligible;
    constructor(code, message, statusCode, options) {
        super(message);
        this.name = 'CapabilityOsError';
        this.code = code;
        this.statusCode = statusCode;
        this.details = options?.details;
        this.retryEligible = options?.retryEligible ?? false;
    }
    toErrorResponse(requestId) {
        return buildErrorResponse(this.code, this.message, {
            details: this.details,
            requestId,
            retryEligible: this.retryEligible,
        });
    }
}
export class ValidationError extends CapabilityOsError {
    constructor(message, details) {
        super(ErrorCode.VALIDATION_ERROR, message, 400, { details });
        this.name = 'ValidationError';
    }
}
export class NotFoundError extends CapabilityOsError {
    constructor(message) {
        super(ErrorCode.NOT_FOUND, message, 404);
        this.name = 'NotFoundError';
    }
}
export class ConflictError extends CapabilityOsError {
    constructor(message) {
        super(ErrorCode.CONFLICT, message, 409);
        this.name = 'ConflictError';
    }
}
export class AuthenticationError extends CapabilityOsError {
    constructor(code, message) {
        super(code, message, 401);
        this.name = 'AuthenticationError';
    }
}
export class AuthorizationError extends CapabilityOsError {
    constructor(message) {
        super(ErrorCode.FORBIDDEN, message, 403);
        this.name = 'AuthorizationError';
    }
}
export class RateLimitError extends CapabilityOsError {
    retryAfterSeconds;
    constructor(message, retryAfterSeconds) {
        super(ErrorCode.RATE_LIMIT_EXCEEDED, message, 429);
        this.name = 'RateLimitError';
        this.retryAfterSeconds = retryAfterSeconds;
    }
}
export class TimeoutError extends CapabilityOsError {
    constructor(message) {
        super(ErrorCode.TIMEOUT, message, 504, { retryEligible: true });
        this.name = 'TimeoutError';
    }
}
export class InternalError extends CapabilityOsError {
    constructor(message) {
        super(ErrorCode.INTERNAL_ERROR, message, 500);
        this.name = 'InternalError';
    }
}
//# sourceMappingURL=errors.js.map