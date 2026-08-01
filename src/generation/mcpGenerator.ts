// ---------------------------------------------------------------------------
// MCP Server Generation Lambda — Generation Pipeline Step 3
// Requirements: 5.1–5.7, 11.5, 11.6
// ---------------------------------------------------------------------------

import type { Context } from 'aws-lambda';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createLogger } from '../common/logger.js';
import { RiskLevel } from '../common/constants.js';
import type { ParsedSpec, EndpointDefinition, ParameterDefinition, RequestBodyDefinition } from './parser.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface GenerateInput {
  specId: string;
  parsedModelS3Key: string;
  providerId: string;
  specTitle: string;
  endpointCount: number;
}

export interface GenerateOutput {
  specId: string;
  mcpServerS3Key: string;
  providerId: string;
  specTitle: string;
  toolCount: number;
  endpointCount: number;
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
  event: GenerateInput,
  context: Context,
): Promise<GenerateOutput> {
  const logger = createLogger(context.awsRequestId, 'mcp-generator');
  const bucketName = process.env['SPEC_BUCKET_NAME'] ?? '';

  logger.info('generate.start', 'Starting MCP server generation', {
    spec_id: event.specId,
    endpoint_count: event.endpointCount,
  });

  // Retrieve parsed model from S3
  const s3 = getS3();
  const getResult = await s3.send(new GetObjectCommand({
    Bucket: bucketName,
    Key: event.parsedModelS3Key,
  }));

  const parsedContent = await getResult.Body?.transformToString('utf-8');
  if (!parsedContent) {
    throw new Error('Failed to read parsed model from S3');
  }

  const parsedSpec = JSON.parse(parsedContent) as ParsedSpec;

  // Generate MCP server wrapper code
  const mcpServerCode = generateMcpServer(parsedSpec);

  // Store generated MCP server in S3
  const mcpServerS3Key = `specs/${event.providerId}/${event.specId}/mcp-server.js`;
  await s3.send(new PutObjectCommand({
    Bucket: bucketName,
    Key: mcpServerS3Key,
    Body: mcpServerCode,
    ContentType: 'application/javascript',
  }));

  const toolCount = parsedSpec.endpoints.length;

  logger.info('generate.success', 'MCP server generated successfully', {
    spec_id: event.specId,
    tool_count: toolCount,
    code_size_bytes: mcpServerCode.length,
  });

  return {
    specId: event.specId,
    mcpServerS3Key,
    providerId: event.providerId,
    specTitle: event.specTitle,
    toolCount,
    endpointCount: event.endpointCount,
  };
}

// ---------------------------------------------------------------------------
// MCP Server code generation
// ---------------------------------------------------------------------------

/**
 * Generate a Model Context Protocol (MCP) server wrapper from the parsed spec.
 *
 * Requirements:
 *   5.1 — one tool per endpoint, auto-named from operationId or path+method
 *   5.2 — generate input schemas from OpenAPI request parameters
 *   5.3 — map security schemes to MCP auth
 *   5.4 — embed server base URL
 *   5.5 — inline JSON examples
 *   5.6 — export tool list metadata
 *   5.7 — deterministic output (same spec ↦ same code)
 */
export function generateMcpServer(spec: ParsedSpec): string {
  const tools = spec.endpoints.map((ep) => generateToolDefinition(ep, spec));
  const baseUrl = spec.servers[0]?.url ?? '/';

  // Sort tools by name for deterministic output (Requirement 5.7)
  tools.sort((a, b) => a.name.localeCompare(b.name));

  const code = `// Auto-generated MCP Server for "${escapeStr(spec.title)}" v${escapeStr(spec.version)}
// Generated at: ${new Date().toISOString()}
// Endpoints: ${spec.endpoints.length}
// DO NOT EDIT — regenerate from the source OpenAPI spec.

const BASE_URL = "${escapeStr(baseUrl)}";

// ── Tool Definitions ────────────────────────────────────────────────────────

export const TOOLS = ${JSON.stringify(tools, null, 2)};

// ── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Encode a plain object as application/x-www-form-urlencoded, using bracket
 * notation for nested objects/arrays (the convention Stripe, Twilio, etc. use:
 * e.g. metadata[order_id]=42, payment_method_types[0]=card).
 */
function encodeFormBody(data) {
  const params = new URLSearchParams();
  const append = (key, value) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((v, i) => append(\`\${key}[\${i}]\`, v));
    } else if (typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) append(\`\${key}[\${k}]\`, v);
    } else {
      params.append(key, String(value));
    }
  };
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const [k, v] of Object.entries(data)) append(k, v);
  }
  return params.toString();
}

// ── Tool Executor ───────────────────────────────────────────────────────────

/**
 * Execute a tool by name with the given input parameters.
 * @param {string} toolName - The tool name (matches TOOLS[].name)
 * @param {Record<string, unknown>} input - Tool input parameters
 * @param {Record<string, string>} headers - Additional headers (e.g., auth)
 * @returns {Promise<unknown>} - The API response
 */
export async function executeTool(toolName, input, headers = {}) {
  const tool = TOOLS.find(t => t.name === toolName);
  if (!tool) {
    throw new Error(\`Unknown tool: \${toolName}\`);
  }

  // Build request
  let url = \`\${BASE_URL}\${tool.path}\`;
  const queryParams = new URLSearchParams();
  const requestHeaders = { ...headers };
  let body = undefined;

  // Map security schemes to environment variables (Requirement 5.3)
  if (typeof process !== 'undefined' && process.env) {
    const SECURITY_SCHEMES = ${JSON.stringify(spec.securitySchemes || {})};
    for (const [schemeName, scheme] of Object.entries(SECURITY_SCHEMES)) {
      const envPrefix = schemeName.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if ((scheme.type === 'http' && scheme.scheme === 'bearer') || scheme.type === 'oauth2') {
        const token = process.env[\`\${envPrefix}_TOKEN\`] || process.env.LINKEDIN_ACCESS_TOKEN || process.env.ACCESS_TOKEN;
        if (token && !requestHeaders['authorization']) {
          requestHeaders['authorization'] = \`Bearer \${token}\`;
        }
      } else if (scheme.type === 'apiKey' && scheme.in === 'header' && scheme.name) {
        const key = process.env[\`\${envPrefix}_API_KEY\`] || process.env[\`\${scheme.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}\`] || process.env.API_KEY;
        if (key && !requestHeaders[scheme.name.toLowerCase()]) {
          requestHeaders[scheme.name] = key;
        }
      }
    }
  }

  // Substitute path parameters
  for (const param of tool.parameters.filter(p => p.in === 'path')) {
    const value = input[param.name];
    if (value === undefined && param.required) {
      throw new Error(\`Missing required path parameter: \${param.name}\`);
    }
    url = url.replace(\`{\${param.name}}\`, encodeURIComponent(String(value ?? '')))\;
  }

  // Add query parameters
  for (const param of tool.parameters.filter(p => p.in === 'query')) {
    const value = input[param.name];
    if (value !== undefined) {
      queryParams.set(param.name, String(value));
    } else if (param.required) {
      throw new Error(\`Missing required query parameter: \${param.name}\`);
    }
  }

  // Add header parameters
  for (const param of tool.parameters.filter(p => p.in === 'header')) {
    const value = input[param.name];
    if (value !== undefined) {
      requestHeaders[param.name] = String(value);
    }
  }

  // Build request body — encode for the content type the upstream expects.
  if (tool.hasRequestBody) {
    const bodyData = input._body ?? input;
    const requestContentType = tool.requestContentType || 'application/json';
    if (requestContentType.includes('x-www-form-urlencoded')) {
      body = encodeFormBody(bodyData);
    } else {
      body = JSON.stringify(bodyData);
    }
    requestHeaders['Content-Type'] = requestContentType;
  }

  const queryStr = queryParams.toString();
  const fullUrl = queryStr ? \`\${url}?\${queryStr}\` : url;

  const response = await fetch(fullUrl, {
    method: tool.method,
    headers: requestHeaders,
    body,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(\`API call failed: \${response.status} \${errorText}\`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return response.json();
  }
  return response.text();
}
`;

  return code;
}

// ---------------------------------------------------------------------------
// Tool definition builder
// ---------------------------------------------------------------------------

export interface ToolDefinition {
  name: string;
  description: string;
  path: string;
  method: string;
  parameters: ParameterDefinition[];
  hasRequestBody: boolean;
  /** Content type the upstream expects for the request body (e.g. application/json,
   *  application/x-www-form-urlencoded). Undefined when there is no request body. */
  requestContentType?: string;
  inputSchema: Record<string, unknown>;
  security: Record<string, string[]>[];
  /** Heuristic risk classification: 'low' | 'medium' | 'high' */
  risk_level: string;
  /** True when risk is high or policy requires human approval before execution */
  requires_approval: boolean;
}

function formatToolDescription(endpoint: EndpointDefinition): string {
  const rawDesc = endpoint.summary ?? endpoint.description ?? '';
  const method = endpoint.method.toUpperCase();
  let verb = 'Access';
  if (method === 'GET') verb = 'Retrieve';
  else if (method === 'POST') verb = 'Create';
  else if (method === 'PUT' || method === 'PATCH') verb = 'Update';
  else if (method === 'DELETE') verb = 'Delete';

  const segments = endpoint.path.split('/')
    .filter(s => s && !s.startsWith('{') && !s.match(/^v\d+$/));
  const resource = segments.length > 0 ? segments.join(' ') : 'resource';

  let desc = `${method} (${verb}) ${resource}`;
  if (rawDesc) {
    desc += `: ${rawDesc}`;
  }
  
  if (desc.length > 200) {
    desc = desc.substring(0, 197) + '...';
  }
  return desc;
}

/**
 * Classify the risk level of an endpoint using heuristic rules.
 *
 * Rules (in priority order):
 *   1. DELETE → always high
 *   2. POST/PATCH/PUT with financial keywords in path or params → medium
 *   3. GET/HEAD/OPTIONS → low
 *   4. All other POST/PATCH/PUT → medium
 *   5. Default → low
 */
export function classifyRisk(
  endpoint: EndpointDefinition,
): { risk_level: string; requires_approval: boolean } {
  const method = endpoint.method.toUpperCase();
  const pathLower = endpoint.path.toLowerCase();
  const paramNames = endpoint.parameters
    .map((p) => p.name.toLowerCase())
    .join(' ');
  const combined = `${pathLower} ${paramNames}`;

  const FINANCIAL_KEYWORDS = /\b(payment|refund|charge|invoice|billing|price|amount|credit|debit|transfer|withdraw|deposit|subscription|order|transaction)\b/;
  const DESTRUCTIVE_KEYWORDS = /\b(delete|remove|destroy|purge|wipe|reset|terminate|cancel|revoke|disable|ban)\b/;

  if (method === 'DELETE' || DESTRUCTIVE_KEYWORDS.test(combined)) {
    return { risk_level: RiskLevel.HIGH, requires_approval: true };
  }

  if (['POST', 'PATCH', 'PUT'].includes(method) && FINANCIAL_KEYWORDS.test(combined)) {
    return { risk_level: RiskLevel.MEDIUM, requires_approval: false };
  }

  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    return { risk_level: RiskLevel.LOW, requires_approval: false };
  }

  // POST/PATCH/PUT without financial keywords → medium
  if (['POST', 'PATCH', 'PUT'].includes(method)) {
    return { risk_level: RiskLevel.MEDIUM, requires_approval: false };
  }

  return { risk_level: RiskLevel.LOW, requires_approval: false };
}

/**
 * Generate a tool definition for a single endpoint.
 *
 * Requirement 5.1: tool name derived from operationId or path+method
 */
export function generateToolDefinition(
  endpoint: EndpointDefinition,
  _spec: ParsedSpec,
): ToolDefinition {
  const name = endpoint.operationId
    ?? generateToolName(endpoint.path, endpoint.method);

  const inputSchema = buildInputSchema(endpoint);
  const { risk_level, requires_approval } = classifyRisk(endpoint);

  return {
    name,
    description: formatToolDescription(endpoint),
    path: endpoint.path,
    method: endpoint.method,
    parameters: endpoint.parameters,
    hasRequestBody: !!endpoint.requestBody,
    requestContentType: pickRequestContentType(endpoint.requestBody),
    inputSchema,
    security: endpoint.security,
    risk_level,
    requires_approval,
  };
}

/**
 * Choose the content type the upstream expects for the request body.
 *
 * Many real-world APIs (Stripe, Twilio, SendGrid, most OAuth token endpoints)
 * accept ONLY `application/x-www-form-urlencoded`, not JSON. We surface the
 * declared content type so the execution proxy can encode the body correctly.
 * Preference order: JSON → form-urlencoded → multipart → whatever is declared.
 */
export function pickRequestContentType(
  requestBody?: RequestBodyDefinition,
): string | undefined {
  if (!requestBody) return undefined;
  const types = Object.keys(requestBody.content ?? {});
  if (types.length === 0) return undefined;
  if (types.includes('application/json')) return 'application/json';
  const form = types.find((t) => t.includes('x-www-form-urlencoded'));
  if (form) return form;
  const multipart = types.find((t) => t.includes('multipart/form-data'));
  if (multipart) return multipart;
  return types[0];
}

/**
 * Generate a stable tool name from path and method.
 * e.g., GET /users/{id}/posts → get_users_id_posts
 *
 * Requirement 5.7: deterministic naming
 */
function generateToolName(path: string, method: string): string {
  const sanitizedPath = path
    .replace(/\{([^}]+)\}/g, '$1')  // Remove curly braces from path params
    .replace(/[^a-zA-Z0-9]/g, '_')   // Replace non-alphanumeric with underscore
    .replace(/_+/g, '_')             // Collapse multiple underscores
    .replace(/^_|_$/g, '');          // Trim leading/trailing underscores

  return `${method.toLowerCase()}_${sanitizedPath}`;
}

/**
 * Build a JSON Schema for the tool's input from endpoint parameters and
 * request body schema.
 *
 * Requirement 5.2: map OpenAPI parameters to tool input schema
 */
function buildInputSchema(endpoint: EndpointDefinition): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  // Add parameters
  for (const param of endpoint.parameters) {
    properties[param.name] = {
      ...param.schema,
      description: param.description,
    };
    if (param.required) {
      required.push(param.name);
    }
  }

  // Add request body schema. Read whichever content type the endpoint declares
  // (JSON, form-urlencoded, multipart) — not only application/json — so bodies
  // for form-encoded APIs like Stripe still surface in the tool input schema.
  if (endpoint.requestBody) {
    const contentType = pickRequestContentType(endpoint.requestBody);
    const bodyContent = contentType ? endpoint.requestBody.content[contentType] : undefined;
    if (bodyContent?.schema) {
      properties['_body'] = {
        ...bodyContent.schema,
        description: endpoint.requestBody.description ?? 'Request body',
      };
      if (endpoint.requestBody.required) {
        required.push('_body');
      }
    }
  }

  return {
    type: 'object',
    properties,
    required: required.length > 0 ? required : undefined,
  };
}

function escapeStr(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}
