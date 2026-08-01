// ---------------------------------------------------------------------------
// Cloud Run HTTP entrypoint.
//
// One Node/Express server that fronts the whole CapabilityOS API. It reuses the
// existing Lambda handlers (registry / permissions / execution) by adapting the
// Express request into the APIGatewayProxyEvent shape they expect, and replaces
// the AWS Step Functions + S3 generation pipeline with the synchronous
// generateSync() path.
//
// AWS SDK side-effects (EventBridge/CloudWatch) are made harmless by setting
// AWS_EC2_METADATA_DISABLED=true in the environment, so credential resolution
// fails fast and the handlers' try/catch swallow it — no hangs, no crashes.
// ---------------------------------------------------------------------------

import express, { Request, Response } from 'express';
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { handler as registryHandler } from './registry/handler.js';
import { handler as permissionsHandler } from './permissions/handler.js';
import { handler as executionHandler } from './execution/handler.js';
import { getSql } from './common/db.js';
import { generateSync } from './generation/generateSync.js';
import { authenticateRequest } from './auth/authenticator.js';
import { runMigrations } from './common/migration-runner.js';

type Lambda = (event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>;

// Express route (method + path) → API Gateway resource template + Lambda handler.
// `:params` in the Express path map to `{params}` in the resource template.
const ROUTES: Array<{ method: string; path: string; resource: string; handler: Lambda }> = [
  { method: 'get',  path: '/v1/health',                          resource: '/v1/health',                          handler: registryHandler },
  { method: 'post', path: '/v1/register',                        resource: '/v1/register',                        handler: registryHandler },
  { method: 'get',  path: '/v1/capabilities',                    resource: '/v1/capabilities',                    handler: registryHandler },
  { method: 'post', path: '/v1/capabilities',                    resource: '/v1/capabilities',                    handler: registryHandler },
  { method: 'get',  path: '/v1/capabilities/:id',                resource: '/v1/capabilities/{id}',               handler: registryHandler },
  { method: 'delete', path: '/v1/capabilities/:id',              resource: '/v1/capabilities/{id}',               handler: registryHandler },
  { method: 'get',  path: '/v1/capabilities/:id/versions',      resource: '/v1/capabilities/{id}/versions',      handler: registryHandler },
  { method: 'post', path: '/v1/capabilities/:id/versions',      resource: '/v1/capabilities/{id}/versions',      handler: registryHandler },
  { method: 'patch',path: '/v1/capabilities/:id/versions/:v',   resource: '/v1/capabilities/{id}/versions/{v}',  handler: registryHandler },
  { method: 'get',  path: '/v1/usage',                           resource: '/v1/usage',                           handler: registryHandler },
  { method: 'get',  path: '/v1/policies',                        resource: '/v1/policies',                        handler: permissionsHandler },
  { method: 'post', path: '/v1/policies',                        resource: '/v1/policies',                        handler: permissionsHandler },
  { method: 'get',  path: '/v1/policies/:id',                    resource: '/v1/policies/{id}',                   handler: permissionsHandler },
  { method: 'patch',path: '/v1/policies/:id',                    resource: '/v1/policies/{id}',                   handler: permissionsHandler },
  { method: 'delete', path: '/v1/policies/:id',                  resource: '/v1/policies/{id}',                   handler: permissionsHandler },
  { method: 'post', path: '/v1/invoke/:capability_id',          resource: '/v1/invoke/{capability_id}',          handler: executionHandler },
];

function toEvent(req: Request, resource: string): APIGatewayProxyEvent {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(',') : String(v ?? '');
  const pathParameters: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.params)) pathParameters[k] = String(v);
  const queryStringParameters: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.query)) queryStringParameters[k] = Array.isArray(v) ? String(v[0]) : String(v);

  return {
    httpMethod: req.method.toUpperCase(),
    resource,
    path: req.path,
    pathParameters: Object.keys(pathParameters).length ? pathParameters : null,
    queryStringParameters: Object.keys(queryStringParameters).length ? queryStringParameters : null,
    headers,
    multiValueHeaders: {},
    body: req.body && Object.keys(req.body).length ? JSON.stringify(req.body) : (typeof req.body === 'string' ? req.body : null),
    isBase64Encoded: false,
    stageVariables: null,
    requestContext: { requestId: cryptoRandom() } as any,
    multiValueQueryStringParameters: null,
    resourcePath: resource,
  } as unknown as APIGatewayProxyEvent;
}

function cryptoRandom(): string {
  return (globalThis.crypto?.randomUUID?.() ?? String(Date.now() + Math.random()));
}

async function main() {
  // Build/upgrade the schema on boot (idempotent).
  if (process.env.RUN_MIGRATIONS !== 'false') {
    try { await runMigrations(); console.log('migrations applied'); }
    catch (e) { console.error('migration error', e); }
  }

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Synchronous generation — replaces AWS Step Functions + S3.
  app.post('/v1/generate', async (req: Request, res: Response) => {
    try {
      const auth = await authenticateRequest(req.headers['authorization'] as string | undefined, getSql());
      const specContentRaw = String(req.body?.specContent ?? '');
      // The API historically base64-encodes the spec; accept both.
      let specContent = specContentRaw;
      try { specContent = Buffer.from(specContentRaw, 'base64').toString('utf-8'); if (!specContent.trim().startsWith('{') && !specContent.trim().startsWith('openapi')) specContent = specContentRaw; } catch { specContent = specContentRaw; }
      const specTitle = String(req.body?.specTitle ?? 'Untitled API');
      const result = await generateSync(getSql(), { providerId: auth.identityId, specContent, specTitle });
      res.status(200).json({ status: 'SUCCEEDED', executionId: 'sync', output: result });
    } catch (err: any) {
      res.status(err?.statusCode ?? 500).json({ error: { code: err?.code ?? 'INTERNAL_ERROR', message: err?.message ?? 'generation failed' } });
    }
  });

  // Synchronous status — always done immediately.
  app.get('/v1/generate/:executionId', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'SUCCEEDED', output: {} });
  });

  // All other routes → reuse the existing Lambda handlers via the adapter.
  for (const r of ROUTES) {
    (app as any)[r.method](r.path, async (req: Request, res: Response) => {
      try {
        const result = await r.handler(toEvent(req, r.resource));
        res.status(result.statusCode);
        if (result.headers) for (const [k, v] of Object.entries(result.headers)) res.setHeader(k, String(v));
        res.send(result.body);
      } catch (err: any) {
        res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err?.message ?? 'error' } });
      }
    });
  }

  app.get('/', (_req, res) => res.status(200).json({ service: 'capabilityos', ok: true }));

  const port = Number(process.env.PORT ?? 8080);
  app.listen(port, () => console.log(`CapabilityOS API listening on :${port}`));
}

main().catch((e) => { console.error('fatal', e); process.exit(1); });
