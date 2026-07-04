import type postgres from 'postgres';
import Ajv from 'ajv';
import { getCapabilityById } from '../registry/repository.js';
import { getLatestActiveVersion } from '../registry/versionRepository.js';

const ajv = new Ajv({ allErrors: true, strict: false });

/**
 * Ensure a value from the database is a parsed JSON object.
 * The `postgres` driver sometimes returns JSONB columns as strings
 * when data was inserted with `JSON.stringify(obj)::jsonb`.
 */
function ensureJsonParsed(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try { return JSON.parse(value) as Record<string, unknown>; } catch { return {}; }
  }
  return (value as Record<string, unknown>) ?? {};
}

export interface TestRunReport {
  id: string;
  capabilityId: string;
  testType: 'api_validation' | 'mcp_compliance';
  status: 'passed' | 'failed' | 'error';
  report: Record<string, unknown>;
  createdAt: Date;
}

/**
 * Execute a test call against the capability's external API endpoint and validate the response
 * against the capability's defined output JSON schema.
 */
export async function runApiValidationTest(
  sql: postgres.Sql,
  capabilityId: string,
  organizationId: string,
  inputParams: Record<string, unknown>,
  forwardHeaders: Record<string, string> = {},
): Promise<{ status: 'passed' | 'failed' | 'error'; report: Record<string, unknown> }> {
  // 1. Fetch capability
  const capability = await getCapabilityById(sql, capabilityId);
  if (!capability || capability.provider_id !== organizationId) {
    throw new Error(`Capability '${capabilityId}' not found`);
  }

  // Use latest version for schemas & invocation info
  const versionRow = await getLatestActiveVersion(sql, capabilityId);
  const outputSchema = ensureJsonParsed(versionRow ? versionRow.output_schema : capability.output_schema);
  const invocationMethod = ensureJsonParsed(versionRow ? versionRow.invocation_method : capability.invocation_method);

  let urlPath = (invocationMethod as any).path || '/';
  const baseUrl = (invocationMethod as any).baseUrl || '';
  const queryParams = new URLSearchParams();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...forwardHeaders,
  };

  // Build path / query / headers
  const paramsList = ((invocationMethod as any).parameters as any[]) || [];
  for (const p of paramsList) {
    const value = inputParams[p.name];
    if (p.in === 'path') {
      urlPath = urlPath.replace(`{${p.name}}`, encodeURIComponent(String(value ?? '')));
    } else if (p.in === 'query' && value !== undefined) {
      queryParams.set(p.name, String(value));
    } else if (p.in === 'header' && value !== undefined) {
      headers[p.name] = String(value);
    }
  }

  let body: string | undefined = undefined;
  if ((invocationMethod as any).hasRequestBody) {
    body = JSON.stringify(inputParams._body ?? inputParams);
  }

  const queryStr = queryParams.toString();
  const fullUrl = `${baseUrl}${urlPath}${queryStr ? `?${queryStr}` : ''}`;

  let response: Response;
  let responseBody: any;
  let responseText: string = '';

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15_000); // 15s timeout for tests

    response = await fetch(fullUrl, {
      method: ((invocationMethod as any).method || 'GET').toUpperCase(),
      headers,
      body,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    responseText = await response.text();
    try {
      responseBody = JSON.parse(responseText);
    } catch {
      responseBody = responseText;
    }
  } catch (err) {
    const reportData = {
      error: `HTTP request failed: ${(err as Error).message}`,
      targetUrl: fullUrl,
    };
    await sql`
      INSERT INTO test_runs (capability_id, test_type, status, report)
      VALUES (${capabilityId}, 'api_validation', 'error', ${JSON.stringify(reportData)}::jsonb)
    `;
    return { status: 'error', report: reportData };
  }

  // Validate status code (should be 2xx)
  if (!response.ok) {
    const reportData = {
      responseStatus: response.status,
      responseBody,
      errors: [`API returned failure status code: ${response.status}`],
      targetUrl: fullUrl,
    };
    await sql`
      INSERT INTO test_runs (capability_id, test_type, status, report)
      VALUES (${capabilityId}, 'api_validation', 'failed', ${JSON.stringify(reportData)}::jsonb)
    `;
    return { status: 'failed', report: reportData };
  }

  // Validate response schema
  let valid = false;
  let schemaErrors: string[] = [];
  try {
    const validate = ajv.compile(outputSchema);
    valid = validate(responseBody) as boolean;
    if (!valid && validate.errors) {
      schemaErrors = validate.errors.map(e => `${e.instancePath} ${e.message}`);
    }
  } catch (err) {
    schemaErrors = [`Schema compilation error: ${(err as Error).message}`];
  }

  const status = valid ? 'passed' : 'failed';
  const reportData = {
    responseStatus: response.status,
    responseBody,
    errors: schemaErrors,
    targetUrl: fullUrl,
  };

  await sql`
    INSERT INTO test_runs (capability_id, test_type, status, report)
    VALUES (${capabilityId}, 'api_validation', ${status}, ${JSON.stringify(reportData)}::jsonb)
  `;

  return { status, report: reportData };
}

/**
 * Validate compliance of a capability's metadata with the Model Context Protocol (MCP) tool schema specifications.
 */
export async function runMcpComplianceTest(
  sql: postgres.Sql,
  capabilityId: string,
  organizationId: string,
): Promise<{ status: 'passed' | 'failed' | 'error'; report: Record<string, unknown> }> {
  const capability = await getCapabilityById(sql, capabilityId);
  if (!capability || capability.provider_id !== organizationId) {
    throw new Error(`Capability '${capabilityId}' not found`);
  }

  const errors: string[] = [];

  // 1. Validate name format
  if (!capability.name) {
    errors.push('Missing tool name');
  } else {
    if (capability.name.length > 64) {
      errors.push(`Tool name exceeds 64 characters (got ${capability.name.length})`);
    }
    if (!/^[a-zA-Z0-9_]+$/.test(capability.name)) {
      errors.push(`Tool name '${capability.name}' contains invalid characters (must match ^[a-zA-Z0-9_]+$)`);
    }
  }

  // 2. Validate description length
  if (!capability.description) {
    errors.push('Missing tool description');
  } else if (capability.description.length > 200) {
    errors.push(`Tool description exceeds 200 characters (got ${capability.description.length})`);
  }

  // 3. Validate input schema is valid JSON schema of type object
  const schema = ensureJsonParsed(capability.input_schema);
  if (!schema || typeof schema !== 'object' || Object.keys(schema).length === 0) {
    errors.push('Input schema is not a valid JSON object');
  } else {
    if ((schema as any).type !== 'object') {
      errors.push(`Input schema type must be 'object' (got '${(schema as any).type}')`);
    }
    try {
      ajv.compile(schema);
    } catch (err) {
      errors.push(`Input schema failed JSON Schema compilation: ${(err as Error).message}`);
    }
  }

  // 4. Validate risk level and requires approval exist and are valid
  if (!capability.risk_level) {
    errors.push('Missing risk level classification');
  } else if (!['low', 'medium', 'high'].includes(capability.risk_level)) {
    errors.push(`Invalid risk level '${capability.risk_level}'`);
  }

  const status = errors.length === 0 ? 'passed' : 'failed';
  const reportData = {
    errors,
    toolMetadata: {
      name: capability.name,
      description: capability.description,
      riskLevel: capability.risk_level,
      requiresApproval: capability.requires_approval,
    },
  };

  await sql`
    INSERT INTO test_runs (capability_id, test_type, status, report)
    VALUES (${capabilityId}, 'mcp_compliance', ${status}, ${JSON.stringify(reportData)}::jsonb)
  `;

  return { status, report: reportData };
}

/**
 * Fetch the latest test run report for a capability.
 */
export async function getLatestTestReport(
  sql: postgres.Sql,
  capabilityId: string,
  organizationId: string,
): Promise<TestRunReport | null> {
  const capCheck = await sql`
    SELECT 1 FROM capabilities
    WHERE id = ${capabilityId} AND provider_id = ${organizationId}
  `;
  if (capCheck.length === 0) return null;

  const rows = await sql`
    SELECT id, capability_id, test_type, status, report, created_at
    FROM test_runs
    WHERE capability_id = ${capabilityId}
    ORDER BY created_at DESC
    LIMIT 1
  `;

  if (rows.length === 0) return null;

  const r = rows[0];
  return {
    id: r.id,
    capabilityId: r.capability_id,
    testType: r.test_type,
    status: r.status,
    report: r.report,
    createdAt: r.created_at,
  };
}
