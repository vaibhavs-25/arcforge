// ---------------------------------------------------------------------------
// Capability circuit breaker
// Requirements: 10.2
// ---------------------------------------------------------------------------
export var CircuitState;
(function (CircuitState) {
    CircuitState["CLOSED"] = "CLOSED";
    CircuitState["OPEN"] = "OPEN";
    CircuitState["HALF_OPEN"] = "HALF_OPEN";
})(CircuitState || (CircuitState = {}));
// In-memory global state for the circuit breaker, persisting across warm Lambda invokes
const breakerStates = new Map();
export class CapabilityCircuitBreaker {
    capabilityId;
    constructor(capabilityId) {
        this.capabilityId = capabilityId;
    }
    /**
     * Retrieve or initialize the breaker state for the capability.
     */
    getState() {
        let state = breakerStates.get(this.capabilityId);
        if (!state) {
            state = {
                state: CircuitState.CLOSED,
                failures: [],
                lastStateChange: Date.now(),
            };
            breakerStates.set(this.capabilityId, state);
        }
        return state;
    }
    /**
     * Check if a call is allowed. If the breaker is in OPEN state,
     * transitions to HALF_OPEN if the recovery timeout (30 seconds) has elapsed.
     */
    checkCallAllowed() {
        const s = this.getState();
        const now = Date.now();
        if (s.state === CircuitState.OPEN) {
            // Recovery timeout: 30s before half-open allows test request (Requirement 10.2)
            if (now - s.lastStateChange >= 30_000) {
                s.state = CircuitState.HALF_OPEN;
                s.lastStateChange = now;
                return true;
            }
            return false;
        }
        return true;
    }
    /**
     * Record a successful invocation. Closes the circuit if it was HALF_OPEN.
     */
    recordSuccess() {
        const s = this.getState();
        if (s.state === CircuitState.HALF_OPEN) {
            s.state = CircuitState.CLOSED;
            s.failures = [];
            s.lastStateChange = Date.now();
        }
    }
    /**
     * Record a failed invocation.
     * If CLOSED, opens the circuit if 5 failures occur in a 60-second window.
     * If HALF_OPEN, transitions back to OPEN.
     */
    recordFailure() {
        const s = this.getState();
        const now = Date.now();
        s.failures.push(now);
        // Filter out failures older than 60 seconds (Requirement 10.2: 60-second window)
        s.failures = s.failures.filter((t) => now - t <= 60_000);
        if (s.state === CircuitState.CLOSED && s.failures.length >= 5) {
            s.state = CircuitState.OPEN;
            s.lastStateChange = now;
        }
        else if (s.state === CircuitState.HALF_OPEN) {
            s.state = CircuitState.OPEN;
            s.lastStateChange = now;
        }
    }
    /**
     * Retrieve the current circuit breaker state.
     */
    getCurrentState() {
        return this.getState().state;
    }
}
//# sourceMappingURL=circuit_breaker.js.map