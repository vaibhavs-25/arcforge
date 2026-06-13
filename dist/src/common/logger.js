// ---------------------------------------------------------------------------
// Structured JSON logger
// Requirement 12.1: Every log entry MUST contain timestamp, request_id,
// trace_id, log_level, event_type, message.
// ---------------------------------------------------------------------------
// Minimum log level — can be overridden via LOG_LEVEL env var
const LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
const configuredLevel = () => LEVELS[process.env['LOG_LEVEL'] ?? 'INFO'] ?? LEVELS['INFO'];
function shouldLog(level) {
    return LEVELS[level] >= configuredLevel();
}
function emit(entry) {
    // CloudWatch captures stdout as structured logs when in JSON
    process.stdout.write(JSON.stringify(entry) + '\n');
}
// ---------------------------------------------------------------------------
// Logger class
// ---------------------------------------------------------------------------
export class Logger {
    ctx;
    constructor(ctx) {
        this.ctx = ctx;
    }
    log(level, eventType, message, extra) {
        if (!shouldLog(level))
            return;
        const entry = {
            timestamp: new Date().toISOString(),
            request_id: this.ctx.requestId,
            trace_id: this.ctx.traceId,
            log_level: level,
            event_type: eventType,
            message,
            service: this.ctx.service,
            ...extra,
        };
        emit(entry);
    }
    debug(eventType, message, extra) {
        this.log('DEBUG', eventType, message, extra);
    }
    info(eventType, message, extra) {
        this.log('INFO', eventType, message, extra);
    }
    warn(eventType, message, extra) {
        this.log('WARN', eventType, message, extra);
    }
    error(eventType, message, extra) {
        this.log('ERROR', eventType, message, extra);
    }
    /** Log a generation workflow failure with required fields (Req 12.5) */
    generationFailure(opts) {
        this.log('ERROR', 'generation.failed', opts.failureReason, {
            failed_step: opts.failedStep,
            spec_id: opts.specId,
            ...opts.extra,
        });
    }
}
// ---------------------------------------------------------------------------
// Factory — creates a Logger bound to the current Lambda invocation context
// ---------------------------------------------------------------------------
/**
 * Extract the X-Ray trace ID injected by the Lambda runtime.
 * Falls back to a placeholder if not running inside Lambda.
 */
function getTraceId() {
    // AWS Lambda sets _X_AMZN_TRACE_ID
    return process.env['_X_AMZN_TRACE_ID'] ?? 'no-trace-id';
}
export function createLogger(requestId, service) {
    return new Logger({ requestId, traceId: getTraceId(), service });
}
//# sourceMappingURL=logger.js.map