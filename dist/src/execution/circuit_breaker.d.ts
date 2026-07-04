export declare enum CircuitState {
    CLOSED = "CLOSED",
    OPEN = "OPEN",
    HALF_OPEN = "HALF_OPEN"
}
export declare class CapabilityCircuitBreaker {
    private capabilityId;
    constructor(capabilityId: string);
    /**
     * Retrieve or initialize the breaker state for the capability.
     */
    private getState;
    /**
     * Check if a call is allowed. If the breaker is in OPEN state,
     * transitions to HALF_OPEN if the recovery timeout (30 seconds) has elapsed.
     */
    checkCallAllowed(): boolean;
    /**
     * Record a successful invocation. Closes the circuit if it was HALF_OPEN.
     */
    recordSuccess(): void;
    /**
     * Record a failed invocation.
     * If CLOSED, opens the circuit if 5 failures occur in a 60-second window.
     * If HALF_OPEN, transitions back to OPEN.
     */
    recordFailure(): void;
    /**
     * Retrieve the current circuit breaker state.
     */
    getCurrentState(): CircuitState;
}
//# sourceMappingURL=circuit_breaker.d.ts.map