import { z } from 'zod';
export declare const ErrorDetailSchema: z.ZodObject<{
    field: z.ZodString;
    message: z.ZodString;
}, "strip", z.ZodTypeAny, {
    message: string;
    field: string;
}, {
    message: string;
    field: string;
}>;
export declare const ErrorBodySchema: z.ZodObject<{
    code: z.ZodString;
    message: z.ZodString;
    details: z.ZodOptional<z.ZodArray<z.ZodObject<{
        field: z.ZodString;
        message: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        message: string;
        field: string;
    }, {
        message: string;
        field: string;
    }>, "many">>;
    request_id: z.ZodOptional<z.ZodString>;
    retry_eligible: z.ZodBoolean;
}, "strip", z.ZodTypeAny, {
    code: string;
    message: string;
    retry_eligible: boolean;
    details?: {
        message: string;
        field: string;
    }[] | undefined;
    request_id?: string | undefined;
}, {
    code: string;
    message: string;
    retry_eligible: boolean;
    details?: {
        message: string;
        field: string;
    }[] | undefined;
    request_id?: string | undefined;
}>;
export declare const ErrorResponseSchema: z.ZodObject<{
    error: z.ZodObject<{
        code: z.ZodString;
        message: z.ZodString;
        details: z.ZodOptional<z.ZodArray<z.ZodObject<{
            field: z.ZodString;
            message: z.ZodString;
        }, "strip", z.ZodTypeAny, {
            message: string;
            field: string;
        }, {
            message: string;
            field: string;
        }>, "many">>;
        request_id: z.ZodOptional<z.ZodString>;
        retry_eligible: z.ZodBoolean;
    }, "strip", z.ZodTypeAny, {
        code: string;
        message: string;
        retry_eligible: boolean;
        details?: {
            message: string;
            field: string;
        }[] | undefined;
        request_id?: string | undefined;
    }, {
        code: string;
        message: string;
        retry_eligible: boolean;
        details?: {
            message: string;
            field: string;
        }[] | undefined;
        request_id?: string | undefined;
    }>;
}, "strip", z.ZodTypeAny, {
    error: {
        code: string;
        message: string;
        retry_eligible: boolean;
        details?: {
            message: string;
            field: string;
        }[] | undefined;
        request_id?: string | undefined;
    };
}, {
    error: {
        code: string;
        message: string;
        retry_eligible: boolean;
        details?: {
            message: string;
            field: string;
        }[] | undefined;
        request_id?: string | undefined;
    };
}>;
export type ErrorDetail = z.infer<typeof ErrorDetailSchema>;
export type ErrorBody = z.infer<typeof ErrorBodySchema>;
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
export declare const ErrorCode: {
    readonly VALIDATION_ERROR: "VALIDATION_ERROR";
    readonly MISSING_REQUIRED_FIELD: "MISSING_REQUIRED_FIELD";
    readonly INVALID_SCHEMA: "INVALID_SCHEMA";
    readonly SCHEMA_TOO_LARGE: "SCHEMA_TOO_LARGE";
    readonly INVALID_QUERY: "INVALID_QUERY";
    readonly DANGEROUS_INPUT: "DANGEROUS_INPUT";
    readonly MISSING_CREDENTIALS: "MISSING_CREDENTIALS";
    readonly MALFORMED_CREDENTIALS: "MALFORMED_CREDENTIALS";
    readonly EXPIRED_CREDENTIALS: "EXPIRED_CREDENTIALS";
    readonly REVOKED_CREDENTIALS: "REVOKED_CREDENTIALS";
    readonly FORBIDDEN: "FORBIDDEN";
    readonly POLICY_DENIED: "POLICY_DENIED";
    readonly APPROVAL_REQUIRED: "APPROVAL_REQUIRED";
    readonly NOT_FOUND: "NOT_FOUND";
    readonly CONFLICT: "CONFLICT";
    readonly RATE_LIMIT_EXCEEDED: "RATE_LIMIT_EXCEEDED";
    readonly INTERNAL_ERROR: "INTERNAL_ERROR";
    readonly GENERATION_FAILED: "GENERATION_FAILED";
    readonly PUBLICATION_FAILED: "PUBLICATION_FAILED";
    readonly TIMEOUT: "TIMEOUT";
};
export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];
/**
 * Build a well-formed ErrorResponse object.
 */
export declare function buildErrorResponse(code: ErrorCodeValue, message: string, options?: {
    details?: ErrorDetail[];
    requestId?: string;
    retryEligible?: boolean;
}): ErrorResponse;
export declare class CapabilityOsError extends Error {
    readonly code: ErrorCodeValue;
    readonly statusCode: number;
    readonly details?: ErrorDetail[];
    readonly retryEligible: boolean;
    constructor(code: ErrorCodeValue, message: string, statusCode: number, options?: {
        details?: ErrorDetail[];
        retryEligible?: boolean;
    });
    toErrorResponse(requestId?: string): ErrorResponse;
}
export declare class ValidationError extends CapabilityOsError {
    constructor(message: string, details?: ErrorDetail[]);
}
export declare class NotFoundError extends CapabilityOsError {
    constructor(message: string);
}
export declare class ConflictError extends CapabilityOsError {
    constructor(message: string);
}
export declare class AuthenticationError extends CapabilityOsError {
    constructor(code: ErrorCodeValue, message: string);
}
export declare class AuthorizationError extends CapabilityOsError {
    constructor(message: string);
}
export declare class RateLimitError extends CapabilityOsError {
    readonly retryAfterSeconds: number;
    constructor(message: string, retryAfterSeconds: number);
}
export declare class TimeoutError extends CapabilityOsError {
    constructor(message: string);
}
export declare class InternalError extends CapabilityOsError {
    constructor(message: string);
}
//# sourceMappingURL=errors.d.ts.map