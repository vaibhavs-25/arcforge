export declare const CapabilityConstraints: {
    NAME_MAX_LENGTH: number;
    NAME_REGEX: RegExp;
    DESCRIPTION_MIN_LENGTH: number;
    DESCRIPTION_MAX_LENGTH: number;
    SCHEMA_MAX_BYTES: number;
    METADATA_MAX_BYTES: number;
    INITIAL_RELIABILITY_SCORE: number;
    INITIAL_MAINTENANCE_STATUS: string;
};
export declare const SearchConstraints: {
    QUERY_MAX_LENGTH: number;
    DEFAULT_PAGE_SIZE: number;
    MAX_PAGE_SIZE: number;
    MIN_SIMILARITY_SCORE: number;
    BM25_WEIGHT: number;
    SEMANTIC_WEIGHT: number;
};
export declare const GenerationConstraints: {
    SPEC_MAX_BYTES: number;
    EXTERNAL_REF_TIMEOUT_MS: number;
    GENERATION_TIMEOUT_MS: number;
    TOOL_NAME_MAX_LENGTH: number;
    TOOL_DESCRIPTION_MAX_LENGTH: number;
};
export declare const InvocationConstraints: {
    MAX_TOTAL_TIMEOUT_MS: number;
    MAX_OVERHEAD_MS: number;
};
export declare const RateLimitConstraints: {
    INVOCATION_RATE_LIMIT_PER_SECOND: number;
    GENERATION_RATE_LIMIT_PER_MINUTE: number;
    INVOCATION_BURST_LIMIT: number;
    API_KEY_SUSTAINED_RPS: number;
};
export declare const AuthConstraints: {
    API_KEY_MIN_LENGTH: number;
    API_KEY_STATUS_ACTIVE: string;
    API_KEY_STATUS_REVOKED: string;
    API_KEY_STATUS_EXPIRED: string;
};
export declare const MaintenanceStatus: {
    ACTIVE: string;
    DEPRECATED: string;
    RETIRED: string;
};
export declare const EventBridgeConstants: {
    EVENT_SOURCE: string;
    EVENT_CAPABILITY_REGISTERED: string;
    EVENT_CAPABILITY_UPDATED: string;
    EVENT_CAPABILITY_DEPRECATED: string;
    EVENT_CAPABILITY_INVOKED: string;
    EVENT_DELIVERY_TIMEOUT_MS: number;
};
export declare const ObservabilityConstants: {
    METRIC_NAMESPACE: string;
    METRIC_AGGREGATION_SECONDS: number;
    ALARM_5XX_THRESHOLD: number;
    ALARM_EVALUATION_PERIOD_SECONDS: number;
    XRAY_SAMPLING_RATE: number;
};
export declare const ApiVersion: {
    CURRENT: string;
    PATH_PREFIX: string;
};
export declare const RiskLevel: {
    LOW: string;
    MEDIUM: string;
    HIGH: string;
};
export declare const PolicyEffect: {
    ALLOW: string;
    DENY: string;
};
export declare const PolicyDecision: {
    ALLOW: string;
    DENY: string;
    APPROVAL_REQUIRED: string;
    NO_POLICY: string;
};
export declare const PermissionEngineConstants: {
    MAX_CONDITIONS_PER_POLICY: number;
    MAX_POLICIES_EVALUATED: number;
};
//# sourceMappingURL=constants.d.ts.map