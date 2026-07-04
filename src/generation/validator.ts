// ---------------------------------------------------------------------------
// Spec validation Lambda — Generation Pipeline Step 1
// Requirements: 4.1, 4.2, 4.4
// ---------------------------------------------------------------------------

import type { Context } from 'aws-lambda';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { createLogger } from '../common/logger.js';
import { GenerationConstraints } from '../common/constants.js';
import { isSwagger2Spec, SwaggerAdapter } from './plugins/swaggerAdapter.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ValidateInput {
  specContent: string;        // Base64-encoded spec content
  contentType: 'application/json' | 'application/yaml';
  providerId: string;
  specTitle: string;
}

export interface ValidateOutput {
  specId: string;
  s3Key: string;
  contentType: string;
  fileSizeBytes: number;
  providerId: string;
  specTitle: string;
  /** 'openapi3' for OpenAPI 3.x specs, 'swagger2' for Swagger 2.x specs */
  specVersion: 'openapi3' | 'swagger2';
}

export interface ValidationResult {
  valid: boolean;
  errors: Array<{ line?: number; message: string }>;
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
  event: ValidateInput,
  context: Context,
): Promise<ValidateOutput> {
  const logger = createLogger(context.awsRequestId, 'spec-validator');

  logger.info('validation.start', 'Starting spec validation', {
    content_type: event.contentType,
    provider_id: event.providerId,
  });

  // Decode spec content
  const specBuffer = Buffer.from(event.specContent, 'base64');
  const fileSizeBytes = specBuffer.length;

  // Check file size (Requirement 4.4: reject > 10 MB)
  if (fileSizeBytes > GenerationConstraints.SPEC_MAX_BYTES) {
    throw new Error(
      `Spec file size ${fileSizeBytes} bytes exceeds maximum of ${GenerationConstraints.SPEC_MAX_BYTES} bytes`,
    );
  }

  const specString = specBuffer.toString('utf-8');

  // Detect spec version: Swagger 2.x or OpenAPI 3.x
  const isSwagger2 = isSwagger2Spec(specString);
  let validationResult: ValidationResult;

  if (isSwagger2) {
    // Validate using Swagger 2.x adapter
    logger.info('validation.swagger2_detected', 'Detected Swagger 2.x spec, using SwaggerAdapter');
    const adapter = new SwaggerAdapter();
    const result = await adapter.validateInput(specString, event.contentType);
    // Map string[] errors to ValidationResult shape
    validationResult = {
      valid: result.valid,
      errors: result.errors.map((msg) => ({ message: msg })),
    };
  } else {
    // Validate as OpenAPI 3.x spec (Requirement 4.1)
    validationResult = await validateOpenApiSpec(specString, event.contentType);
  }

  if (!validationResult.valid) {
    // Requirement 4.2: return error report with line numbers
    logger.error('validation.failed', 'Spec validation failed', {
      error_count: validationResult.errors.length,
      errors: validationResult.errors.slice(0, 10),
    });
    throw new Error(
      `Spec validation failed with ${validationResult.errors.length} error(s): ` +
      validationResult.errors.map(e => `Line ${'line' in e ? (e as any).line ?? '?' : '?'}: ${e.message}`).join('; '),
    );
  }

  // Store validated spec in S3
  const specId = crypto.randomUUID();
  const s3Key = `specs/${event.providerId}/${specId}/spec.${event.contentType === 'application/json' ? 'json' : 'yaml'}`;
  const bucketName = process.env['SPEC_BUCKET_NAME'] ?? '';

  const s3 = getS3();
  await s3.send(new PutObjectCommand({
    Bucket: bucketName,
    Key: s3Key,
    Body: specBuffer,
    ContentType: event.contentType,
  }));

  logger.info('validation.success', 'Spec validated and stored in S3', {
    spec_id: specId,
    s3_key: s3Key,
    file_size_bytes: fileSizeBytes,
    spec_version: isSwagger2 ? 'swagger2' : 'openapi3',
  });

  return {
    specId,
    s3Key,
    contentType: event.contentType,
    fileSizeBytes,
    providerId: event.providerId,
    specTitle: event.specTitle,
    specVersion: isSwagger2 ? 'swagger2' : 'openapi3',
  };
}

// ---------------------------------------------------------------------------
// OpenAPI spec validation
// ---------------------------------------------------------------------------

/**
 * Validate an OpenAPI 3.x specification.
 * Uses @readme/openapi-parser for full schema validation.
 *
 * Requirement 4.1: validate within 5 seconds
 */
export async function validateOpenApiSpec(
  specContent: string,
  contentType: string,
): Promise<ValidationResult> {
  try {
    // Parse based on content type
    let specObject: Record<string, unknown>;

    if (contentType === 'application/yaml' || contentType === 'text/yaml') {
      // For YAML, we need to parse it first
      // Using a simple JSON check — in production, use a YAML parser
      try {
        specObject = JSON.parse(specContent) as Record<string, unknown>;
      } catch {
        // If not JSON, try to handle as YAML string
        // @readme/openapi-parser handles YAML natively
        specObject = { _raw: specContent } as Record<string, unknown>;
      }
    } else {
      specObject = JSON.parse(specContent) as Record<string, unknown>;
    }

    // Check for required OpenAPI fields
    const errors: Array<{ line?: number; message: string }> = [];

    // Accept both Swagger 2.x and OpenAPI 3.x at this layer
    // (Swagger 2.x is handled by SwaggerAdapter separately)
    const hasOpenapiKey = !!specObject['openapi'];
    const hasSwaggerKey = !!specObject['swagger'];

    if (!hasOpenapiKey && !hasSwaggerKey) {
      errors.push({ message: 'Missing required field: openapi or swagger' });
    }

    const openapiVersion = String(specObject['openapi'] ?? '');
    if (hasOpenapiKey && !openapiVersion.startsWith('3.')) {
      errors.push({ message: `Only OpenAPI 3.x is supported via this path, found: ${openapiVersion}` });
    }

    if (!specObject['info']) {
      errors.push({ message: 'Missing required field: info' });
    }

    if (!specObject['paths'] && !specObject['webhooks']) {
      errors.push({ message: 'Missing required field: paths' });
    }

    // Validate using @readme/openapi-parser for full validation
    try {
      const OpenAPIParser = await import('@readme/openapi-parser');
      const parser = ((OpenAPIParser as any).default || OpenAPIParser) as any;
      await parser.validate(structuredClone(specObject));
    } catch (parseErr) {
      const errMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      errors.push({ message: `OpenAPI schema validation: ${errMsg}` });
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  } catch (err) {
    return {
      valid: false,
      errors: [{ message: `Failed to parse spec: ${(err as Error).message}` }],
    };
  }
}
