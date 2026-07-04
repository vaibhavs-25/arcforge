import { describe, it, expect } from 'vitest';
import { ErrorResponseSchema, ErrorDetailSchema, buildErrorResponse, ErrorCode, ValidationError, NotFoundError, ConflictError, AuthenticationError, AuthorizationError, RateLimitError, TimeoutError, InternalError, } from '../../src/common/errors.js';
describe('ErrorDetailSchema', () => {
    it('accepts a valid error detail', () => {
        const result = ErrorDetailSchema.parse({ field: 'name', message: 'required' });
        expect(result.field).toBe('name');
        expect(result.message).toBe('required');
    });
    it('rejects missing field property', () => {
        expect(() => ErrorDetailSchema.parse({ message: 'required' })).toThrow();
    });
});
describe('ErrorResponseSchema', () => {
    it('parses a complete error response', () => {
        const raw = {
            error: {
                code: 'VALIDATION_ERROR',
                message: 'Bad input',
                details: [{ field: 'name', message: 'Too long' }],
                request_id: '550e8400-e29b-41d4-a716-446655440000',
                retry_eligible: false,
            },
        };
        const result = ErrorResponseSchema.parse(raw);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.details).toHaveLength(1);
    });
    it('accepts response without optional details/request_id', () => {
        const raw = {
            error: {
                code: 'NOT_FOUND',
                message: 'Resource not found',
                retry_eligible: false,
            },
        };
        const result = ErrorResponseSchema.parse(raw);
        expect(result.error.details).toBeUndefined();
        expect(result.error.request_id).toBeUndefined();
    });
    it('rejects invalid uuid in request_id', () => {
        expect(() => ErrorResponseSchema.parse({
            error: {
                code: 'NOT_FOUND',
                message: 'x',
                retry_eligible: false,
                request_id: 'not-a-uuid',
            },
        })).toThrow();
    });
});
describe('buildErrorResponse', () => {
    it('builds a minimal error response', () => {
        const resp = buildErrorResponse(ErrorCode.NOT_FOUND, 'Not found');
        expect(resp.error.code).toBe('NOT_FOUND');
        expect(resp.error.retry_eligible).toBe(false);
        expect(resp.error.details).toBeUndefined();
    });
    it('includes details and request_id when provided', () => {
        const resp = buildErrorResponse(ErrorCode.VALIDATION_ERROR, 'Invalid', {
            details: [{ field: 'email', message: 'invalid format' }],
            requestId: '550e8400-e29b-41d4-a716-446655440000',
            retryEligible: false,
        });
        expect(resp.error.details).toHaveLength(1);
        expect(resp.error.request_id).toBe('550e8400-e29b-41d4-a716-446655440000');
    });
    it('sets retry_eligible=true when specified', () => {
        const resp = buildErrorResponse(ErrorCode.TIMEOUT, 'Timed out', { retryEligible: true });
        expect(resp.error.retry_eligible).toBe(true);
    });
    it('produces output parseable by ErrorResponseSchema', () => {
        const resp = buildErrorResponse(ErrorCode.CONFLICT, 'Conflict');
        // Should not throw
        ErrorResponseSchema.parse(resp);
    });
});
describe('Typed error classes', () => {
    it('ValidationError has correct code and status', () => {
        const e = new ValidationError('bad input', [{ field: 'x', message: 'required' }]);
        expect(e.code).toBe('VALIDATION_ERROR');
        expect(e.statusCode).toBe(400);
        expect(e.details).toHaveLength(1);
        expect(e.retryEligible).toBe(false);
    });
    it('NotFoundError has correct code and status', () => {
        const e = new NotFoundError('not found');
        expect(e.code).toBe('NOT_FOUND');
        expect(e.statusCode).toBe(404);
    });
    it('ConflictError has correct code and status', () => {
        const e = new ConflictError('already exists');
        expect(e.code).toBe('CONFLICT');
        expect(e.statusCode).toBe(409);
    });
    it('AuthenticationError carries the provided code', () => {
        const e = new AuthenticationError('EXPIRED_CREDENTIALS', 'Token expired');
        expect(e.code).toBe('EXPIRED_CREDENTIALS');
        expect(e.statusCode).toBe(401);
    });
    it('AuthorizationError has FORBIDDEN code and 403 status', () => {
        const e = new AuthorizationError('not your resource');
        expect(e.code).toBe('FORBIDDEN');
        expect(e.statusCode).toBe(403);
    });
    it('RateLimitError exposes retryAfterSeconds', () => {
        const e = new RateLimitError('slow down', 5);
        expect(e.statusCode).toBe(429);
        expect(e.retryAfterSeconds).toBe(5);
    });
    it('TimeoutError is retry-eligible', () => {
        const e = new TimeoutError('downstream timeout');
        expect(e.statusCode).toBe(504);
        expect(e.retryEligible).toBe(true);
    });
    it('InternalError has 500 status', () => {
        const e = new InternalError('something broke');
        expect(e.statusCode).toBe(500);
    });
    it('toErrorResponse() returns parseable ErrorResponse', () => {
        const e = new ValidationError('bad', [{ field: 'a', message: 'b' }]);
        const resp = e.toErrorResponse('550e8400-e29b-41d4-a716-446655440000');
        ErrorResponseSchema.parse(resp);
        expect(resp.error.request_id).toBe('550e8400-e29b-41d4-a716-446655440000');
    });
});
//# sourceMappingURL=errors.test.js.map