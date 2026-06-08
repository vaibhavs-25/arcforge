// ---------------------------------------------------------------------------
// Structured JSON logger
// Requirement 12.1: Every log entry MUST contain timestamp, request_id,
// trace_id, log_level, event_type, message.
// ---------------------------------------------------------------------------

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

export interface LogEntry {
  timestamp: string;      // ISO 8601
  request_id: string;
  trace_id: string;
  log_level: LogLevel;
  event_type: string;
  message: string;
  // Arbitrary extra fields are allowed
  [key: string]: unknown;
}

export interface LoggerContext {
  requestId: string;
  traceId: string;
  service?: string;
}

// Minimum log level — can be overridden via LOG_LEVEL env var
const LEVELS: Record<LogLevel, number> = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
const configuredLevel = (): number =>
  LEVELS[(process.env['LOG_LEVEL'] as LogLevel) ?? 'INFO'] ?? LEVELS['INFO'];

function shouldLog(level: LogLevel): boolean {
  return LEVELS[level] >= configuredLevel();
}

function emit(entry: LogEntry): void {
  // CloudWatch captures stdout as structured logs when in JSON
  process.stdout.write(JSON.stringify(entry) + '\n');
}

// ---------------------------------------------------------------------------
// Logger class
// ---------------------------------------------------------------------------

export class Logger {
  private readonly ctx: LoggerContext;

  constructor(ctx: LoggerContext) {
    this.ctx = ctx;
  }

  private log(
    level: LogLevel,
    eventType: string,
    message: string,
    extra?: Record<string, unknown>,
  ): void {
    if (!shouldLog(level)) return;
    const entry: LogEntry = {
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

  debug(eventType: string, message: string, extra?: Record<string, unknown>): void {
    this.log('DEBUG', eventType, message, extra);
  }

  info(eventType: string, message: string, extra?: Record<string, unknown>): void {
    this.log('INFO', eventType, message, extra);
  }

  warn(eventType: string, message: string, extra?: Record<string, unknown>): void {
    this.log('WARN', eventType, message, extra);
  }

  error(eventType: string, message: string, extra?: Record<string, unknown>): void {
    this.log('ERROR', eventType, message, extra);
  }

  /** Log a generation workflow failure with required fields (Req 12.5) */
  generationFailure(opts: {
    failureReason: string;
    failedStep: string;
    specId: string;
    extra?: Record<string, unknown>;
  }): void {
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
function getTraceId(): string {
  // AWS Lambda sets _X_AMZN_TRACE_ID
  return process.env['_X_AMZN_TRACE_ID'] ?? 'no-trace-id';
}

export function createLogger(requestId: string, service?: string): Logger {
  return new Logger({ requestId, traceId: getTraceId(), service });
}
