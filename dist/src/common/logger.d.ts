export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
export interface LogEntry {
    timestamp: string;
    request_id: string;
    trace_id: string;
    log_level: LogLevel;
    event_type: string;
    message: string;
    [key: string]: unknown;
}
export interface LoggerContext {
    requestId: string;
    traceId: string;
    service?: string;
}
export declare class Logger {
    private readonly ctx;
    constructor(ctx: LoggerContext);
    private log;
    debug(eventType: string, message: string, extra?: Record<string, unknown>): void;
    info(eventType: string, message: string, extra?: Record<string, unknown>): void;
    warn(eventType: string, message: string, extra?: Record<string, unknown>): void;
    error(eventType: string, message: string, extra?: Record<string, unknown>): void;
    /** Log a generation workflow failure with required fields (Req 12.5) */
    generationFailure(opts: {
        failureReason: string;
        failedStep: string;
        specId: string;
        extra?: Record<string, unknown>;
    }): void;
}
export declare function createLogger(requestId: string, service?: string): Logger;
//# sourceMappingURL=logger.d.ts.map