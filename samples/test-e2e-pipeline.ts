#!/usr/bin/env npx tsx
// =============================================================================
// CapabilityOS End-to-End Pipeline Test Script
//
// Usage:
//   npx tsx samples/test-e2e-pipeline.ts --api-url <API_URL> --gateway-key <API_GATEWAY_KEY>
//
// The --gateway-key is the API Gateway X-Api-Key (from CDK UsagePlan).
// If omitted, the script tries to fetch it via `aws apigateway get-api-key`.
//
// What this script does:
//   1. Seeds a test provider & API key via GET /v1/health?seed=true
//   2. Reads the sample JSONPlaceholder OpenAPI spec
//   3. Submits it via POST /v1/generate (generation pipeline)
//   4. Polls generation status until complete
//   5. Alternatively: registers a single capability directly via POST /v1/capabilities
//   6. Runs the API validation test (POST /v1/test/capability/{id})
//   7. Runs the MCP compliance test (POST /v1/test/mcp/{id})
//   8. Fetches the test report (GET /v1/test/capability/{id}/report)
//
// Requires: Node.js >= 22, the deployed CapabilityOS API
// =============================================================================

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const API_URL = process.argv.find((a) => a.startsWith('--api-url='))?.split('=')[1]
  ?? process.env['CAPABILITYOS_API_URL']
  ?? '';

if (!API_URL) {
  console.error('❌ Missing API URL. Provide --api-url=<URL> or set CAPABILITYOS_API_URL env var.');
  console.error('   Example: npx tsx samples/test-e2e-pipeline.ts --api-url=https://xxxxx.execute-api.us-east-1.amazonaws.com/v1');
  process.exit(1);
}

// The API Gateway stage is 'v1', so the invoke URL is like:
//   https://xxxxx.execute-api.us-east-1.amazonaws.com/v1/
// And the handler routes are like /v1/health, so the full URL is /v1/v1/health.
// We keep the base URL as-is (including the stage /v1) since all our route paths start with /v1.
const BASE_URL = API_URL.replace(/\/$/, ''); // just strip trailing slash

// API Gateway key (X-Api-Key) — required by API Gateway for all routes except /health
let GATEWAY_KEY = process.argv.find((a) => a.startsWith('--gateway-key='))?.split('=')[1]
  ?? process.env['CAPABILITYOS_GATEWAY_KEY']
  ?? '';

if (!GATEWAY_KEY) {
  // Try to auto-fetch from AWS CLI using the invocation key ID from CloudFormation
  try {
    const keyId = execSync(
      'aws cloudformation describe-stacks --stack-name CapabilityOS-Api --query "Stacks[0].Outputs[?OutputKey==\'InvocationApiKeyId\'].OutputValue" --output text',
      { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] },
    ).trim();
    if (keyId) {
      GATEWAY_KEY = execSync(
        `aws apigateway get-api-key --api-key ${keyId} --include-value --query "value" --output text`,
        { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] },
      ).trim();
    }
  } catch {
    // Silently continue — user will need to provide it manually
  }
}

if (!GATEWAY_KEY) {
  console.error('❌ Missing API Gateway key. Provide --gateway-key=<KEY> or set CAPABILITYOS_GATEWAY_KEY env var.');
  console.error('   To find it: aws apigateway get-api-key --api-key <KEY_ID> --include-value --query "value" --output text');
  process.exit(1);
}

const COLORS = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  dim: '\x1b[2m',
};

function log(icon: string, msg: string, detail?: string) {
  console.log(`${icon}  ${COLORS.bold}${msg}${COLORS.reset}${detail ? `  ${COLORS.dim}${detail}${COLORS.reset}` : ''}`);
}

function logSuccess(msg: string, detail?: string) { log('✅', `${COLORS.green}${msg}`, detail); }
function logError(msg: string, detail?: string) { log('❌', `${COLORS.red}${msg}`, detail); }
function logInfo(msg: string, detail?: string) { log('ℹ️', `${COLORS.cyan}${msg}`, detail); }
function logStep(step: number, msg: string) { log(`\n${'─'.repeat(60)}\n📌 Step ${step}`, `${COLORS.yellow}${msg}\n${'─'.repeat(60)}`); }

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

async function api(
  method: string,
  path: string,
  providerApiKey: string,
  body?: Record<string, unknown>,
): Promise<{ status: number; data: any }> {
  const url = `${BASE_URL}${path}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Api-Key': GATEWAY_KEY,  // API Gateway requires this
  };
  // Provider auth key goes in Authorization header
  if (providerApiKey) {
    headers['Authorization'] = `ApiKey ${providerApiKey}`;
  }

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  let data: any;
  const text = await res.text();
  try { data = JSON.parse(text); } catch { data = text; }

  return { status: res.status, data };
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// =============================================================================
// Main
// =============================================================================

async function main() {
  console.log(`\n${'═'.repeat(60)}`);
  console.log(`   ${COLORS.bold}${COLORS.cyan}CapabilityOS — End-to-End Pipeline Test${COLORS.reset}`);
  console.log(`   ${COLORS.dim}API: ${BASE_URL}${COLORS.reset}`);
  console.log(`   ${COLORS.dim}GW Key: ${GATEWAY_KEY.slice(0, 8)}...${COLORS.reset}`);
  console.log(`${'═'.repeat(60)}\n`);

  // ─────────────────────────────────────────────────────────
  // STEP 1: Seed provider & API key
  // ─────────────────────────────────────────────────────────
  logStep(1, 'Seeding test provider & API key');

  const seedRes = await api('GET', '/v1/health?seed=true', '');
  if (seedRes.status !== 200) {
    logError('Failed to seed provider', JSON.stringify(seedRes.data));
    process.exit(1);
  }

  const { providerId, apiKey } = seedRes.data;
  logSuccess('Provider seeded', `providerId=${providerId}`);
  logInfo('API Key obtained', `${apiKey.slice(0, 8)}...${apiKey.slice(-4)}`);

  // ─────────────────────────────────────────────────────────
  // STEP 2: Submit OpenAPI spec to generation pipeline
  // ─────────────────────────────────────────────────────────
  logStep(2, 'Submitting JSONPlaceholder OpenAPI spec to /v1/generate');

  const specPath = resolve(__dirname, 'jsonplaceholder-openapi.json');
  const specContent = readFileSync(specPath, 'utf-8');
  const specBase64 = Buffer.from(specContent).toString('base64');

  logInfo('Spec loaded', `${specPath} (${specContent.length} bytes, ${specBase64.length} base64 chars)`);

  const genRes = await api('POST', '/v1/generate', apiKey, {
    specContent: specBase64,
    contentType: 'application/json',
    specTitle: 'JSONPlaceholder Test API',
  });

  if (genRes.status === 202 || genRes.status === 200) {
    logSuccess('Generation pipeline started', `executionId=${genRes.data.executionId}`);

    // Poll for completion
    const executionId = genRes.data.executionId;
    logInfo('Polling generation status...');

    let genStatus = 'RUNNING';
    let attempts = 0;
    const MAX_ATTEMPTS = 30;

    while (genStatus === 'RUNNING' && attempts < MAX_ATTEMPTS) {
      await sleep(5000); // Wait 5 seconds between polls
      attempts++;

      const statusRes = await api('GET', `/v1/generate/${executionId}`, apiKey);
      genStatus = statusRes.data.status;

      process.stdout.write(`   ${COLORS.dim}[${attempts}/${MAX_ATTEMPTS}] Status: ${genStatus}${COLORS.reset}\r`);

      if (genStatus === 'SUCCEEDED') {
        console.log('');
        logSuccess('Generation pipeline completed!');
        logInfo('Output', JSON.stringify(statusRes.data.output, null, 2).slice(0, 500));
      } else if (genStatus === 'FAILED') {
        console.log('');
        logError('Generation pipeline failed', JSON.stringify(statusRes.data.error));
        logInfo('Falling back to manual registration (Step 3)...');
        break;
      }
    }

    if (attempts >= MAX_ATTEMPTS && genStatus === 'RUNNING') {
      logError('Generation pipeline timed out after polling');
      logInfo('Falling back to manual registration (Step 3)...');
    }
  } else {
    logError('Failed to start generation pipeline', `status=${genRes.status}`);
    logInfo('Response', JSON.stringify(genRes.data, null, 2));
    logInfo('Falling back to manual registration (Step 3)...');
  }

  // ─────────────────────────────────────────────────────────
  // STEP 3: Register a capability directly (fallback / standalone test)
  // ─────────────────────────────────────────────────────────
  logStep(3, 'Registering a capability directly via POST /v1/capabilities');

  const registerRes = await api('POST', '/v1/capabilities', apiKey, {
    name: 'get_post_by_id',
    description: 'Fetch a single JSONPlaceholder post by its numeric ID',
    inputSchema: {
      type: 'object',
      properties: {
        postId: {
          type: 'integer',
          description: 'The numeric ID of the post (1-100)',
          minimum: 1,
          maximum: 100,
        },
      },
      required: ['postId'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        userId: { type: 'integer' },
        id: { type: 'integer' },
        title: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['userId', 'id', 'title', 'body'],
    },
    invocationMethod: {
      baseUrl: 'https://jsonplaceholder.typicode.com',
      path: '/posts/{postId}',
      method: 'GET',
      parameters: [
        { name: 'postId', in: 'path', required: true, schema: { type: 'integer' } },
      ],
      hasRequestBody: false,
    },
    category: 'testing',
    tags: ['jsonplaceholder', 'posts', 'sample'],
    metadata: {
      source: 'capabilityos-sample-test',
      createdBy: 'test-e2e-pipeline.ts',
    },
  });

  if (registerRes.status !== 201) {
    // Name collision? Likely already registered — try to find it
    if (registerRes.status === 409) {
      logInfo('Capability already exists, searching for it...');
      const searchRes = await api('GET', '/v1/capabilities?query=get_post_by_id', apiKey);
      if (searchRes.status === 200 && searchRes.data.results?.length > 0) {
        const existing = searchRes.data.results[0];
        logSuccess('Found existing capability', `id=${existing.id}`);
        return await runTestPhase(apiKey, existing.id);
      }
    }
    logError('Failed to register capability', `status=${registerRes.status}`);
    logInfo('Response', JSON.stringify(registerRes.data, null, 2));
    process.exit(1);
  }

  const capabilityId = registerRes.data.id;
  logSuccess('Capability registered', `id=${capabilityId}`);
  logInfo('Capability details', JSON.stringify({
    name: registerRes.data.name,
    version: registerRes.data.version,
    status: registerRes.data.maintenanceStatus,
    reliability: registerRes.data.reliabilityScore,
  }, null, 2));

  await runTestPhase(apiKey, capabilityId);
}

// =============================================================================
// Test Phase — Runs API validation & MCP compliance tests
// =============================================================================

async function runTestPhase(apiKey: string, capabilityId: string) {
  // ─────────────────────────────────────────────────────────
  // STEP 4: Run API Validation Test
  // ─────────────────────────────────────────────────────────
  logStep(4, 'Running API Validation Test (POST /v1/test/capability/{id})');
  logInfo('Testing with postId=1 — will call https://jsonplaceholder.typicode.com/posts/1');

  const apiTestRes = await api('POST', `/v1/test/capability/${capabilityId}`, apiKey, {
    parameters: {
      postId: 1,
    },
  });

  if (apiTestRes.status === 200) {
    const testResult = apiTestRes.data;
    if (testResult.status === 'passed') {
      logSuccess('API Validation Test PASSED ✨');
    } else if (testResult.status === 'failed') {
      logError('API Validation Test FAILED');
      logInfo('Errors', JSON.stringify(testResult.report.errors, null, 2));
    } else {
      logError('API Validation Test ERROR');
      logInfo('Error details', JSON.stringify(testResult.report, null, 2));
    }

    logInfo('Response body preview', JSON.stringify(testResult.report.responseBody, null, 2)?.slice(0, 300));
    logInfo('Target URL', testResult.report.targetUrl);
  } else {
    logError('API validation test request failed', `status=${apiTestRes.status}`);
    logInfo('Response', JSON.stringify(apiTestRes.data, null, 2));
  }

  // ─────────────────────────────────────────────────────────
  // STEP 5: Run MCP Compliance Test
  // ─────────────────────────────────────────────────────────
  logStep(5, 'Running MCP Compliance Test (POST /v1/test/mcp/{id})');

  const mcpTestRes = await api('POST', `/v1/test/mcp/${capabilityId}`, apiKey);

  if (mcpTestRes.status === 200) {
    const mcpResult = mcpTestRes.data;
    if (mcpResult.status === 'passed') {
      logSuccess('MCP Compliance Test PASSED ✨');
    } else {
      logError('MCP Compliance Test FAILED');
      logInfo('Errors', JSON.stringify(mcpResult.report.errors, null, 2));
    }

    logInfo('Tool metadata', JSON.stringify(mcpResult.report.toolMetadata, null, 2));
  } else {
    logError('MCP compliance test request failed', `status=${mcpTestRes.status}`);
    logInfo('Response', JSON.stringify(mcpTestRes.data, null, 2));
  }

  // ─────────────────────────────────────────────────────────
  // STEP 6: Fetch Test Report
  // ─────────────────────────────────────────────────────────
  logStep(6, 'Fetching Latest Test Report (GET /v1/test/capability/{id}/report)');

  const reportRes = await api('GET', `/v1/test/capability/${capabilityId}/report`, apiKey);

  if (reportRes.status === 200) {
    const report = reportRes.data;
    logSuccess('Test report retrieved');
    logInfo('Report summary', JSON.stringify({
      id: report.id,
      testType: report.testType,
      status: report.status,
      createdAt: report.createdAt,
      errorCount: report.report?.errors?.length ?? 0,
    }, null, 2));
  } else {
    logError('Failed to fetch test report', `status=${reportRes.status}`);
  }

  // ─────────────────────────────────────────────────────────
  // STEP 7: Test invocation through the Execution Proxy
  // ─────────────────────────────────────────────────────────
  logStep(7, 'Invoking capability via Execution Proxy (POST /v1/invoke/{id})');

  const invokeRes = await api('POST', `/v1/invoke/${capabilityId}`, apiKey, {
    parameters: {
      postId: 3,
    },
  });

  if (invokeRes.status === 200) {
    logSuccess('Invocation succeeded!');
    logInfo('Response preview', JSON.stringify(invokeRes.data, null, 2)?.slice(0, 300));
  } else {
    logInfo('Invocation response', `status=${invokeRes.status} (may be expected if proxy requires additional setup)`);
    logInfo('Response', JSON.stringify(invokeRes.data, null, 2)?.slice(0, 300));
  }

  // ─────────────────────────────────────────────────────────
  // Summary
  // ─────────────────────────────────────────────────────────
  console.log(`\n${'═'.repeat(60)}`);
  console.log(`   ${COLORS.bold}${COLORS.green}🎉 End-to-End Test Complete${COLORS.reset}`);
  console.log(`${'═'.repeat(60)}`);
  console.log(`
${COLORS.bold}Capability ID:${COLORS.reset}  ${capabilityId}
${COLORS.bold}API URL:${COLORS.reset}        ${BASE_URL}

${COLORS.bold}You can now:${COLORS.reset}
  • View capability:    GET  /v1/capabilities/${capabilityId}
  • Re-run API test:    POST /v1/test/capability/${capabilityId}
  • Re-run MCP test:    POST /v1/test/mcp/${capabilityId}
  • View test reports:  GET  /v1/test/capability/${capabilityId}/report
  • Invoke capability:  POST /v1/invoke/${capabilityId}
  • View dashboard:     GET  /v1/dashboard/capabilities/${capabilityId}/usage
`);
}

// Run
main().catch((err) => {
  logError('Unhandled error', err.message);
  console.error(err);
  process.exit(1);
});
