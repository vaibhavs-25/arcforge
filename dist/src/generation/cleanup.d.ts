import type { Context } from 'aws-lambda';
export interface CleanupInput {
    specId?: string;
    providerId?: string;
    s3Key?: string;
    error?: {
        Error?: string;
        Cause?: string;
    };
}
export declare function handler(event: CleanupInput, context: Context): Promise<void>;
//# sourceMappingURL=cleanup.d.ts.map