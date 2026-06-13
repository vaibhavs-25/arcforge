import type postgres from 'postgres';
export interface RateLimitStatus {
    allowed: boolean;
    limit: number;
    remaining: number;
    resetTime: Date;
    currentCount: number;
}
/**
 * Ensures the rate_limits table exists in the PostgreSQL database.
 */
export declare function ensureRateLimitTable(sql: postgres.Sql): Promise<void>;
/**
 * Tracks a request for the given API key and limit type.
 * Enforces rate limits:
 *   - invoke: 100 requests per 1 second window
 *   - generate: 10 requests per 60 second window
 */
export declare function trackRequest(sql: postgres.Sql, apiKeyId: string, limitType: 'invoke' | 'generate'): Promise<RateLimitStatus>;
/**
 * Gets current rate limit status without incrementing or tracking consumption.
 * Useful for the /v1/usage endpoint.
 */
export declare function getRateLimitStatus(sql: postgres.Sql, apiKeyId: string, limitType: 'invoke' | 'generate'): Promise<RateLimitStatus>;
//# sourceMappingURL=rate_limiter.d.ts.map