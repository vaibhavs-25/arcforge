// ---------------------------------------------------------------------------
// PostgreSQL-backed rate limiter
// Requirements: 13.1–13.6
// ---------------------------------------------------------------------------
import { RateLimitConstraints } from './constants.js';
/**
 * Ensures the rate_limits table exists in the PostgreSQL database.
 */
export async function ensureRateLimitTable(sql) {
    await sql `
    CREATE TABLE IF NOT EXISTS rate_limits (
      api_key_id VARCHAR(64) NOT NULL,
      limit_type VARCHAR(16) NOT NULL,
      request_count INT NOT NULL DEFAULT 0,
      window_start TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (api_key_id, limit_type)
    )
  `;
}
/**
 * Tracks a request for the given API key and limit type.
 * Enforces rate limits:
 *   - invoke: 100 requests per 1 second window
 *   - generate: 10 requests per 60 second window
 */
export async function trackRequest(sql, apiKeyId, limitType) {
    await ensureRateLimitTable(sql);
    const now = new Date();
    const windowDurationMs = limitType === 'invoke' ? 1000 : 60000;
    const limit = limitType === 'invoke'
        ? RateLimitConstraints.INVOCATION_RATE_LIMIT_PER_SECOND
        : RateLimitConstraints.GENERATION_RATE_LIMIT_PER_MINUTE;
    const rows = await sql `
    SELECT request_count, window_start
    FROM rate_limits
    WHERE api_key_id = ${apiKeyId} AND limit_type = ${limitType}
  `;
    if (rows.length === 0) {
        // No record found, initialize one
        const resetTime = new Date(now.getTime() + windowDurationMs);
        await sql `
      INSERT INTO rate_limits (api_key_id, limit_type, request_count, window_start)
      VALUES (${apiKeyId}, ${limitType}, 1, ${now})
    `;
        return {
            allowed: true,
            limit,
            remaining: limit - 1,
            resetTime,
            currentCount: 1,
        };
    }
    const row = rows[0];
    const windowStart = new Date(row.window_start);
    const elapsed = now.getTime() - windowStart.getTime();
    if (elapsed >= windowDurationMs) {
        // Window has reset, update start time and set count to 1
        const resetTime = new Date(now.getTime() + windowDurationMs);
        await sql `
      UPDATE rate_limits
      SET request_count = 1, window_start = ${now}
      WHERE api_key_id = ${apiKeyId} AND limit_type = ${limitType}
    `;
        return {
            allowed: true,
            limit,
            remaining: limit - 1,
            resetTime,
            currentCount: 1,
        };
    }
    const currentCount = row.request_count;
    const resetTime = new Date(windowStart.getTime() + windowDurationMs);
    if (currentCount >= limit) {
        // Limit reached, reject request
        return {
            allowed: false,
            limit,
            remaining: 0,
            resetTime,
            currentCount,
        };
    }
    // Under limit, increment count
    await sql `
    UPDATE rate_limits
    SET request_count = request_count + 1
    WHERE api_key_id = ${apiKeyId} AND limit_type = ${limitType}
  `;
    return {
        allowed: true,
        limit,
        remaining: limit - (currentCount + 1),
        resetTime,
        currentCount: currentCount + 1,
    };
}
/**
 * Gets current rate limit status without incrementing or tracking consumption.
 * Useful for the /v1/usage endpoint.
 */
export async function getRateLimitStatus(sql, apiKeyId, limitType) {
    await ensureRateLimitTable(sql);
    const now = new Date();
    const windowDurationMs = limitType === 'invoke' ? 1000 : 60000;
    const limit = limitType === 'invoke'
        ? RateLimitConstraints.INVOCATION_RATE_LIMIT_PER_SECOND
        : RateLimitConstraints.GENERATION_RATE_LIMIT_PER_MINUTE;
    const rows = await sql `
    SELECT request_count, window_start
    FROM rate_limits
    WHERE api_key_id = ${apiKeyId} AND limit_type = ${limitType}
  `;
    if (rows.length === 0) {
        const resetTime = new Date(now.getTime() + windowDurationMs);
        return {
            allowed: true,
            limit,
            remaining: limit,
            resetTime,
            currentCount: 0,
        };
    }
    const row = rows[0];
    const windowStart = new Date(row.window_start);
    const elapsed = now.getTime() - windowStart.getTime();
    if (elapsed >= windowDurationMs) {
        const resetTime = new Date(now.getTime() + windowDurationMs);
        return {
            allowed: true,
            limit,
            remaining: limit,
            resetTime,
            currentCount: 0,
        };
    }
    const currentCount = row.request_count;
    const resetTime = new Date(windowStart.getTime() + windowDurationMs);
    return {
        allowed: currentCount < limit,
        limit,
        remaining: Math.max(0, limit - currentCount),
        resetTime,
        currentCount,
    };
}
//# sourceMappingURL=rate_limiter.js.map