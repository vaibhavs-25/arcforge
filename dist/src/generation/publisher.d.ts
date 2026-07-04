import type { Context } from 'aws-lambda';
export interface PublishInput {
    specId: string;
    mcpServerS3Key: string;
    providerId: string;
    specTitle: string;
    toolCount: number;
    endpointCount: number;
}
export interface PublishOutput {
    publishedCount: number;
    capabilityIds: string[];
    mcpServerUrl: string;
}
export declare function handler(event: PublishInput, context: Context): Promise<PublishOutput>;
//# sourceMappingURL=publisher.d.ts.map