// ---------------------------------------------------------------------------
// Cleanup Lambda — Generation Pipeline failure path
// Requirements: 5.7, 12.5
// ---------------------------------------------------------------------------

import type { Context } from 'aws-lambda';
import { S3Client, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { createLogger } from '../common/logger.js';
import { publishGenerationSuccessMetric } from '../common/metrics.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CleanupInput {
  specId?: string;
  providerId?: string;
  s3Key?: string;
  error?: {
    Error?: string;
    Cause?: string;
  };
}

// ---------------------------------------------------------------------------
// Singleton clients
// ---------------------------------------------------------------------------

let _s3: S3Client | null = null;
function getS3(): S3Client {
  if (!_s3) _s3 = new S3Client({});
  return _s3;
}

// ---------------------------------------------------------------------------
// Lambda handler
// ---------------------------------------------------------------------------

export async function handler(
  event: CleanupInput,
  context: Context,
): Promise<void> {
  const logger = createLogger(context.awsRequestId, 'generation-cleanup');

  const specId = event.specId;
  const providerId = event.providerId;
  const bucketName = process.env['SPEC_BUCKET_NAME'] ?? '';
  const errorName = event.error?.Error ?? 'UnknownError';
  const errorCause = event.error?.Cause ?? 'No cause provided';

  // Requirement 12.5: log failure reason, failed step/error, and spec id
  logger.error('generation.failed', 'Generation workflow failed; running cleanup', {
    spec_id: specId,
    provider_id: providerId,
    error_name: errorName,
    error_cause: errorCause,
  });

  try {
    await publishGenerationSuccessMetric(false);
  } catch (mErr) {
    logger.warn('cleanup.metrics_failed', 'Failed to publish generation metrics', { error: (mErr as Error).message });
  }

  if (!providerId || !specId) {
    logger.warn('cleanup.skip', 'Missing providerId or specId in event payload, skipping S3 deletion');
    return;
  }

  const s3 = getS3();
  const prefix = `specs/${providerId}/${specId}/`;

  try {
    // List all objects under the spec directory prefix
    const listResult = await s3.send(new ListObjectsV2Command({
      Bucket: bucketName,
      Prefix: prefix,
    }));

    if (listResult.Contents && listResult.Contents.length > 0) {
      const objectsToDelete = listResult.Contents
        .map(obj => ({ Key: obj.Key }))
        .filter(obj => obj.Key !== undefined) as Array<{ Key: string }>;

      // Delete all listed objects (Requirement 5.7: discard partially generated artifacts)
      await s3.send(new DeleteObjectsCommand({
        Bucket: bucketName,
        Delete: {
          Objects: objectsToDelete,
          Quiet: true,
        },
      }));

      logger.info('cleanup.deleted_artifacts', 'Successfully discarded partial S3 artifacts', {
        bucket: bucketName,
        prefix,
        count: objectsToDelete.length,
      });
    } else {
      logger.info('cleanup.no_artifacts', 'No S3 artifacts found to clean up', {
        bucket: bucketName,
        prefix,
      });
    }
  } catch (err) {
    logger.error('cleanup.error', 'Error while cleaning up S3 artifacts', {
      error: (err as Error).message,
      stack: (err as Error).stack,
    });
  }
}
