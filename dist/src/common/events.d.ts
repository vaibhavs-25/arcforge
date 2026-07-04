export interface LifecycleEventInput {
    eventType: string;
    capabilityId: string;
    actorId: string;
    metadata?: Record<string, unknown>;
}
/**
 * Publish a capability lifecycle event to EventBridge.
 *
 * Event schema:
 *   source      = "capabilityos.registry"
 *   detailType  = event type (e.g. "capability.registered")
 *   detail      = { capabilityId, eventType, timestamp, actorId, metadata }
 *
 * Requirement 15.1: delivery within 5 seconds of triggering action
 */
export declare function publishLifecycleEvent(input: LifecycleEventInput): Promise<void>;
//# sourceMappingURL=events.d.ts.map