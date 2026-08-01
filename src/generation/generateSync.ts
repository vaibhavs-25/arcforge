// ---------------------------------------------------------------------------
// Synchronous generation — GCP/Cloud Run replacement for the AWS Step Functions
// + S3 generation pipeline. Runs parse → generate tool definitions → persist to
// Postgres, all in one process/request. No S3, no orchestrator.
//
// Reuses the real, portable logic: parseOpenApiSpec (parser) and
// generateToolDefinition / pickRequestContentType (mcpGenerator).
// ---------------------------------------------------------------------------

import type postgres from 'postgres';
import { parseOpenApiSpec } from './parser.js';
import { generateToolDefinition, pickRequestContentType } from './mcpGenerator.js';
import { createCapability } from '../registry/repository.js';
import { createVersion, getLatestActiveVersion } from '../registry/versionRepository.js';

export interface GenerateSyncResult {
  publishedCount: number;
  capabilityIds: string[];
}

/**
 * Parse an OpenAPI spec and publish each endpoint as a governed capability,
 * synchronously, within one DB transaction. Mirrors the AWS publisher's
 * create/version logic without S3 / Step Functions / OpenSearch / EventBridge.
 */
export async function generateSync(
  sql: postgres.Sql,
  input: { providerId: string; specContent: string; specTitle: string },
): Promise<GenerateSyncResult> {
  const parsedSpec = await parseOpenApiSpec(input.specContent);
  parsedSpec.title = input.specTitle || parsedSpec.title;

  const baseUrl = parsedSpec.servers[0]?.url ?? '/';
  const capabilityIds: string[] = [];

  await sql.begin(async (tx) => {
    for (const endpoint of parsedSpec.endpoints) {
      const tool = generateToolDefinition(endpoint, parsedSpec);

      const successResponse =
        endpoint.responses['200'] || endpoint.responses['201'] || Object.values(endpoint.responses)[0];
      const outputSchema =
        (successResponse?.content?.['application/json']?.schema as Record<string, unknown>) ?? { type: 'object' };

      const requestContentType = pickRequestContentType(endpoint.requestBody);
      const invocationMethod = {
        type: 'http',
        method: endpoint.method,
        path: endpoint.path,
        baseUrl,
        security: endpoint.security,
        parameters: endpoint.parameters,
        hasRequestBody: !!endpoint.requestBody,
        ...(requestContentType ? { requestContentType } : {}),
      };

      const existing = await tx`
        SELECT id FROM capabilities
        WHERE provider_id = ${input.providerId} AND name = ${tool.name}
      `;

      let capabilityId: string;
      if (existing.length > 0) {
        capabilityId = existing[0].id;
        const latest = await getLatestActiveVersion(tx as any, capabilityId);
        const modified =
          !latest ||
          !deepEqual(latest.input_schema, tool.inputSchema) ||
          !deepEqual(latest.output_schema, outputSchema) ||
          !deepEqual(latest.invocation_method, invocationMethod);
        if (modified) {
          await createVersion(tx as any, {
            capabilityId,
            inputSchema: tool.inputSchema,
            outputSchema,
            invocationMethod,
            changelog: `Automated generation update for ${tool.name}`,
          });
          await tx`
            UPDATE capabilities
            SET risk_level = ${tool.risk_level}, requires_approval = ${tool.requires_approval}
            WHERE id = ${capabilityId}
          `;
        }
      } else {
        const capability = await createCapability(tx as any, {
          providerId: input.providerId,
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          outputSchema,
          invocationMethod,
          category: parsedSpec.title,
          riskLevel: tool.risk_level,
          requiresApproval: tool.requires_approval,
        });
        capabilityId = capability.id;
        await createVersion(tx as any, {
          capabilityId,
          inputSchema: tool.inputSchema,
          outputSchema,
          invocationMethod,
          changelog: 'Initial version',
        });
      }
      capabilityIds.push(capabilityId);
    }
  });

  return { publishedCount: capabilityIds.length, capabilityIds };
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
}
function canonicalize(obj: unknown): unknown {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(canonicalize);
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(obj as Record<string, unknown>).sort()) {
    sorted[k] = canonicalize((obj as Record<string, unknown>)[k]);
  }
  return sorted;
}
