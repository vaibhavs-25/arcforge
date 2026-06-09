// ---------------------------------------------------------------------------
// CloudWatch custom metrics publisher
// Requirements: 12.2, 12.3
// ---------------------------------------------------------------------------

import { CloudWatchClient, PutMetricDataCommand, StandardUnit } from '@aws-sdk/client-cloudwatch';
import { ObservabilityConstants } from './constants.js';

// ---------------------------------------------------------------------------
// Singleton client
// ---------------------------------------------------------------------------

let _cwClient: CloudWatchClient | null = null;

function getCloudWatchClient(): CloudWatchClient {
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
export async function putMetric(
  metricName: string,
  value: number,
  unit: StandardUnit = 'Count',
  dimensions?: Array<{ Name: string; Value: string }>,
): Promise<void> {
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
  } catch (err) {
    console.error(`Failed to push custom CloudWatch metric '${metricName}':`, (err as Error).message);
  }
}

// ---------------------------------------------------------------------------
// Standard Metrics Publishers
// ---------------------------------------------------------------------------

export async function publishApiRequestMetric(route: string): Promise<void> {
  await putMetric('ApiRequestCount', 1, 'Count', [{ Name: 'Route', Value: route }]);
}

export async function publishApiLatencyMetric(route: string, latencyMs: number): Promise<void> {
  await putMetric('ApiLatency', latencyMs, 'Milliseconds', [{ Name: 'Route', Value: route }]);
}

export async function publishGenerationSuccessMetric(success: boolean): Promise<void> {
  await putMetric(success ? 'GenerationSuccess' : 'GenerationFailure', 1, 'Count');
}

export async function publishInvocationSuccessMetric(success: boolean): Promise<void> {
  await putMetric(success ? 'InvocationSuccess' : 'InvocationFailure', 1, 'Count');
}

export async function publishCapabilityCountMetric(count: number): Promise<void> {
  await putMetric('RegistryCapabilityCount', count, 'Count');
}
