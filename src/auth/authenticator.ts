import crypto from 'crypto';
import type postgres from 'postgres';
import { AuthConstraints } from '../common/constants.js';
import { AuthenticationError, ErrorCode } from '../common/errors.js';

// ---------------------------------------------------------------------------
// AuthContext — returned by all authentication functions
// ---------------------------------------------------------------------------

export interface AuthContext {
  identityId: string;
  identityType: 'provider' | 'agent';
  permissions: string[];
  apiKeyId?: string;
}

// ---------------------------------------------------------------------------
// DB row type for api_keys table
// ---------------------------------------------------------------------------

interface ApiKeyRow {
  id: string;
  provider_id: string;
  key_hash: string;
  key_prefix: string;
  permissions: string[];
  status: string;
  expires_at: Date | null;
  created_at: Date;
}

// ---------------------------------------------------------------------------
// authenticateRequest
// Supports: "ApiKey <key>" and "Bearer <jwt>"
// ---------------------------------------------------------------------------

export async function authenticateRequest(
  authorizationHeader: string | undefined,
  sql: postgres.Sql,
): Promise<AuthContext> {
  if (!authorizationHeader || authorizationHeader.trim() === '') {
    throw new AuthenticationError(
      ErrorCode.MISSING_CREDENTIALS,
      'Authorization header is missing',
    );
  }

  const [scheme, credential, ...rest] = authorizationHeader.trim().split(/\s+/);

  if (!scheme || !credential || rest.length > 0) {
    throw new AuthenticationError(
      ErrorCode.MALFORMED_CREDENTIALS,
      'Authorization header must be in the format: <scheme> <credential>',
    );
  }

  const upperScheme = scheme.toUpperCase();

  if (upperScheme === 'APIKEY') {
    return authenticateApiKey(credential, sql);
  }

  if (upperScheme === 'BEARER') {
    // JWT validation is handled by the separate jwt-validator module.
    // Dynamic import avoids circular deps and keeps the modules decoupled.
    const { validateJwt } = await import('./jwt-validator.js');
    return validateJwt(credential);
  }

  throw new AuthenticationError(
    ErrorCode.MALFORMED_CREDENTIALS,
    `Unsupported authorization scheme: ${scheme}`,
  );
}

// ---------------------------------------------------------------------------
// API key authentication — internal helper
// ---------------------------------------------------------------------------

async function authenticateApiKey(key: string, sql: postgres.Sql): Promise<AuthContext> {
  if (key.length < AuthConstraints.API_KEY_MIN_LENGTH) {
    throw new AuthenticationError(
      ErrorCode.MALFORMED_CREDENTIALS,
      `API key must be at least ${AuthConstraints.API_KEY_MIN_LENGTH} characters`,
    );
  }

  const keyHash = crypto.createHash('sha256').update(key).digest('hex');

  const rows = await sql<ApiKeyRow[]>`
    SELECT * FROM api_keys WHERE key_hash = ${keyHash} AND status = 'active'
  `;

  if (rows.length === 0) {
    throw new AuthenticationError(
      ErrorCode.REVOKED_CREDENTIALS,
      'API key not found or revoked',
    );
  }

  const row = rows[0];

  if (row.expires_at !== null && row.expires_at < new Date()) {
    throw new AuthenticationError(
      ErrorCode.EXPIRED_CREDENTIALS,
      'API key has expired',
    );
  }

  return {
    identityId: row.provider_id,
    identityType: 'provider',
    permissions: row.permissions,
    apiKeyId: row.id,
  };
}

// ---------------------------------------------------------------------------
// issueApiKey
// Generates a cryptographically random API key, stores hash in DB.
// Returns the plaintext key — only time it is visible.
// ---------------------------------------------------------------------------

export async function issueApiKey(
  providerId: string,
  sql: postgres.Sql,
): Promise<string> {
  // crypto.randomBytes(32) → 256 bits → base64url → 43 chars (≥ 32 ✓)
  const rawBytes = crypto.randomBytes(32);
  const key = rawBytes.toString('base64url');

  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  const keyPrefix = key.slice(0, 8);
  const defaultPermissions = JSON.stringify(['register', 'update', 'deprecate', 'delete']);

  await sql`
    INSERT INTO api_keys (provider_id, key_hash, key_prefix, status, permissions)
    VALUES (${providerId}, ${keyHash}, ${keyPrefix}, ${'active'}, ${defaultPermissions}::jsonb)
  `;

  return key;
}
