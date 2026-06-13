// ---------------------------------------------------------------------------
// CloudWatch custom metrics publisher
// Requirements: 12.2, 12.3
// ---------------------------------------------------------------------------
import { CloudWatchClient, PutMetricDataCommand } from '@aws-sdk/client-cloudwatch';
import { ObservabilityConstants } from './constants.js';
// ---------------------------------------------------------------------------
// Singleton client
// ---------------------------------------------------------------------------
let _cwClient = null;
function getCloudWatchClient() {
    if (!_cwClient) {
        _cwClient = new CloudWatchClient({});
    }
    return _cwClient;
}
// ---------------------------------------------------------------------------
// putMetric Helper
// ---------------------------------------------------------------------------
/**
 * Publish a single custom metric to CloudWatch under the 'CapabilityOS' namespace.
 */
export async function putMetric(metricName, value, unit = 'Count', dimensions) {
    const client = getCloudWatchClient();
    try {
        await client.send(new PutMetricDataCommand({
            Namespace: ObservabilityConstants.METRIC_NAMESPACE,
            MetricData: [
                {
                    MetricName: metricName,
                    Value: value,
                    Unit: unit,
                    Timestamp: new Date(),
                    Dimensions: dimensions,
                },
            ],
        }));
    }
    catch (err) {
        console.error(`Failed to push custom CloudWatch metric '${metricName}':`, err.message);
    }
}
// ---------------------------------------------------------------------------
// Standard Metrics Publishers
// ---------------------------------------------------------------------------
export async function publishApiRequestMetric(route) {
    await putMetric('ApiRequestCount', 1, 'Count', [{ Name: 'Route', Value: route }]);
}
export async function publishApiLatencyMetric(route, latencyMs) {
    await putMetric('ApiLatency', latencyMs, 'Milliseconds', [{ Name: 'Route', Value: route }]);
}
export async function publishGenerationSuccessMetric(success) {
    await putMetric(success ? 'GenerationSuccess' : 'GenerationFailure', 1, 'Count');
}
export async function publishInvocationSuccessMetric(success) {
    await putMetric(success ? 'InvocationSuccess' : 'InvocationFailure', 1, 'Count');
}
export async function publishCapabilityCountMetric(count) {
    await putMetric('RegistryCapabilityCount', count, 'Count');
}
//# sourceMappingURL=metrics.js.map