import { z } from 'zod';
// ---------------------------------------------------------------------------
// Platform constants — all typed/validated with Zod so they cannot accidentally
// hold wrong types at runtime.
// ---------------------------------------------------------------------------
// ---- Capability constraints ------------------------------------------------
export const CapabilityConstraints = z
    .object({
    NAME_MAX_LENGTH: z.number().int().positive().default(128),
    NAME_REGEX: z.instanceof(RegExp).default(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/),
    DESCRIPTION_MIN_LENGTH: z.number().int().nonnegative().default(1),
    DESCRIPTION_MAX_LENGTH: z.number().int().positive().default(1024),
    SCHEMA_MAX_BYTES: z.number().int().positive().default(1_048_576), // 1 MB
    METADATA_MAX_BYTES: z.number().int().positive().default(16_384), // 16 KB
    INITIAL_RELIABILITY_SCORE: z.number().min(0).max(1).default(1.0),
    INITIAL_MAINTENANCE_STATUS: z.string().default('active'),
})
    .parse({});
// ---- Search constraints ----------------------------------------------------
export const SearchConstraints = z
    .object({
    QUERY_MAX_LENGTH: z.number().int().positive().default(500),
    DEFAULT_PAGE_SIZE: z.number().int().positive().default(20),
    MAX_PAGE_SIZE: z.number().int().positive().default(50),
    MIN_SIMILARITY_SCORE: z.number().min(0).max(1).default(0.7),
    BM25_WEIGHT: z.number().min(0).max(1).default(0.4),
    SEMANTIC_WEIGHT: z.number().min(0).max(1).default(0.6),
})
    .parse({});
// ---- Generation constraints ------------------------------------------------
export const GenerationConstraints = z
    .object({
    SPEC_MAX_BYTES: z.number().int().positive().default(10_485_760), // 10 MB
    EXTERNAL_REF_TIMEOUT_MS: z.number().int().positive().default(30_000),
    GENERATION_TIMEOUT_MS: z.number().int().positive().default(60_000),
    TOOL_NAME_MAX_LENGTH: z.number().int().positive().default(64),
    TOOL_DESCRIPTION_MAX_LENGTH: z.number().int().positive().default(200),
})
    .parse({});
// ---- Invocation constraints ------------------------------------------------
export const InvocationConstraints = z
    .object({
    MAX_TOTAL_TIMEOUT_MS: z.number().int().positive().default(30_000),
    MAX_OVERHEAD_MS: z.number().int().positive().default(500),
})
    .parse({});
// ---- Rate limiting ---------------------------------------------------------
export const RateLimitConstraints = z
    .object({
    INVOCATION_RATE_LIMIT_PER_SECOND: z.number().int().positive().default(100),
    GENERATION_RATE_LIMIT_PER_MINUTE: z.number().int().positive().default(10),
    INVOCATION_BURST_LIMIT: z.number().int().positive().default(200),
    API_KEY_SUSTAINED_RPS: z.number().int().positive().default(1000),
})
    .parse({});
// ---- Auth ------------------------------------------------------------------
export const AuthConstraints = z
    .object({
    API_KEY_MIN_LENGTH: z.number().int().positive().default(32),
    API_KEY_STATUS_ACTIVE: z.string().default('active'),
    API_KEY_STATUS_REVOKED: z.string().default('revoked'),
    API_KEY_STATUS_EXPIRED: z.string().default('expired'),
})
    .parse({});
// ---- Maintenance statuses --------------------------------------------------
export const MaintenanceStatus = z
    .object({
    ACTIVE: z.string().default('active'),
    DEPRECATED: z.string().default('deprecated'),
    RETIRED: z.string().default('retired'),
})
    .parse({});
// ---- EventBridge -----------------------------------------------------------
export const EventBridgeConstants = z
    .object({
    EVENT_SOURCE: z.string().default('capabilityos.registry'),
    EVENT_CAPABILITY_REGISTERED: z.string().default('capability.registered'),
    EVENT_CAPABILITY_UPDATED: z.string().default('capability.updated'),
    EVENT_CAPABILITY_DEPRECATED: z.string().default('capability.deprecated'),
    EVENT_CAPABILITY_INVOKED: z.string().default('capability.invoked'),
    EVENT_DELIVERY_TIMEOUT_MS: z.number().int().positive().default(5_000),
})
    .parse({});
// ---- Observability ---------------------------------------------------------
export const ObservabilityConstants = z
    .object({
    METRIC_NAMESPACE: z.string().default('CapabilityOS'),
    METRIC_AGGREGATION_SECONDS: z.number().int().positive().default(60),
    ALARM_5XX_THRESHOLD: z.number().int().positive().default(5),
    ALARM_EVALUATION_PERIOD_SECONDS: z.number().int().positive().default(60),
    XRAY_SAMPLING_RATE: z.number().min(0).max(1).default(1.0),
})
    .parse({});
// ---- Version API -----------------------------------------------------------
export const ApiVersion = z
    .object({
    CURRENT: z.string().default('v1'),
    PATH_PREFIX: z.string().default('/v1'),
})
    .parse({});
// ---- Risk levels (Capability Extraction Engine) ----------------------------
export const RiskLevel = z
    .object({
    LOW: z.string().default('low'),
    MEDIUM: z.string().default('medium'),
    HIGH: z.string().default('high'),
})
    .parse({});
// ---- Permission Engine -----------------------------------------------------
export const PolicyEffect = z
    .object({
    ALLOW: z.string().default('allow'),
    DENY: z.string().default('deny'),
})
    .parse({});
export const PolicyDecision = z
    .object({
    ALLOW: z.string().default('allow'),
    DENY: z.string().default('deny'),
    APPROVAL_REQUIRED: z.string().default('approval_required'),
    NO_POLICY: z.string().default('no_policy'),
})
    .parse({});
export const PermissionEngineConstants = z
    .object({
    // Maximum number of policy conditions evaluated per request
    MAX_CONDITIONS_PER_POLICY: z.number().int().positive().default(20),
    // Maximum policies evaluated per invocation (perf guard)
    MAX_POLICIES_EVALUATED: z.number().int().positive().default(100),
})
    .parse({});
//# sourceMappingURL=constants.js.map