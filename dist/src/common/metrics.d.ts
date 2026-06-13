import { StandardUnit } from '@aws-sdk/client-cloudwatch';
/**
 * Publish a single custom metric to CloudWatch under the 'CapabilityOS' namespace.
 */
export declare function putMetric(metricName: string, value: number, unit?: StandardUnit, dimensions?: Array<{
    Name: string;
    Value: string;
}>): Promise<void>;
export declare function publishApiRequestMetric(route: string): Promise<void>;
export declare function publishApiLatencyMetric(route: string, latencyMs: number): Promise<void>;
export declare function publishGenerationSuccessMetric(success: boolean): Promise<void>;
export declare function publishInvocationSuccessMetric(success: boolean): Promise<void>;
export declare function publishCapabilityCountMetric(count: number): Promise<void>;
//# sourceMappingURL=metrics.d.ts.map