export interface InputValidationResult {
    valid: boolean;
    errors: string[];
}
export declare abstract class InputAdapter {
    /**
     * Validate that the input source is syntactically/structurally sound.
     */
    abstract validateInput(source: string, contentType: string): Promise<InputValidationResult>;
    /**
     * Extract endpoints from the raw input source.
     */
    abstract extractEndpoints(source: string): Promise<unknown[]>;
    /**
     * Produce normalized tool descriptors from the input source.
     */
    abstract produceToolDescriptors(source: string): Promise<unknown[]>;
}
//# sourceMappingURL=base.d.ts.map