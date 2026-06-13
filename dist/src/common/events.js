// ---------------------------------------------------------------------------
// EventBridge lifecycle event publisher
// Requirement 15.1: publish events for each capability lifecycle transition
// ---------------------------------------------------------------------------
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { EventBridgeConstants } from './constants.js';
// ---------------------------------------------------------------------------
// Singleton client
// ---------------------------------------------------------------------------
let _client = null;
function getEventBridgeClient() {
    if (!_client) {
        _client = new EventBridgeClient({});
    }
    return _client;
}
// ---------------------------------------------------------------------------
// publishLifecycleEvent
// ---------------------------------------------------------------------------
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
export async function publishLifecycleEvent(input) {
    const client = getEventBridgeClient();
    const eventBusName = process.env['EVENTBRIDGE_BUS_NAME'] ?? 'capability-os-events';
    const detail = {
        capabilityId: input.capabilityId,
        eventType: input.eventType,
        timestamp: new Date().toISOString(),
        actorId: input.actorId,
        metadata: input.metadata ?? {},
    };
    const command = new PutEventsCommand({
        Entries: [
            {
                EventBusName: eventBusName,
                Source: EventBridgeConstants.EVENT_SOURCE,
                DetailType: input.eventType,
                Detail: JSON.stringify(detail),
                Time: new Date(),
            },
        ],
    });
    await client.send(command);
}
//# sourceMappingURL=events.js.map