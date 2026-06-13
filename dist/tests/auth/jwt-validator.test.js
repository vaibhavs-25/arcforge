import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as jose from 'jose';
import { validateJwt } from '../../src/auth/jwt-validator.js';
// ---------------------------------------------------------------------------
// Helpers — build test JWTs
// ---------------------------------------------------------------------------
const TEST_SECRET = 'super-secret-signing-key-for-testing-only-32c';
const TEST_ISSUER = 'https://auth.capabilityos.test';
async function signToken(payload, secret = TEST_SECRET) {
    const secretBytes = new TextEncoder().encode(secret);
    return new jose.SignJWT(payload)
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .sign(secretBytes);
}
// ---------------------------------------------------------------------------
// Environment setup
// ---------------------------------------------------------------------------
beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_SECRET;
    process.env['TRUSTED_JWT_ISSUER'] = TEST_ISSUER;
});
afterEach(() => {
    delete process.env['JWT_SECRET'];
    delete process.env['TRUSTED_JWT_ISSUER'];
    delete process.env['JWT_JWKS_URI'];
});
// ---------------------------------------------------------------------------
// validateJwt — input edge cases
// ---------------------------------------------------------------------------
describe('validateJwt — missing / malformed input', () => {
    it('throws MISSING_CREDENTIALS for empty string', async () => {
        await expect(validateJwt('')).rejects.toMatchObject({
            code: 'MISSING_CREDENTIALS',
            statusCode: 401,
        });
    });
    it('throws MALFORMED_CREDENTIALS for a non-JWT string', async () => {
        await expect(validateJwt('not-a-jwt-at-all')).rejects.toMatchObject({
            code: 'MALFORMED_CREDENTIALS',
        });
    });
    it('throws MALFORMED_CREDENTIALS when header cannot be decoded', async () => {
        // A string with dots but invalid base64url header
        await expect(validateJwt('!!!.eyJzdWIiOiJ4In0.sig')).rejects.toMatchObject({
            code: 'MALFORMED_CREDENTIALS',
        });
    });
    it('throws MISSING_CREDENTIALS when no verification key is configured', async () => {
        delete process.env['JWT_SECRET'];
        delete process.env['JWT_JWKS_URI'];
        const token = await signToken({ sub: 'agent-1', iss: TEST_ISSUER });
        await expect(validateJwt(token)).rejects.toMatchObject({
            code: 'MISSING_CREDENTIALS',
        });
    });
});
// ---------------------------------------------------------------------------
// validateJwt — claim validation
// ---------------------------------------------------------------------------
describe('validateJwt — claim validation', () => {
    it('throws EXPIRED_CREDENTIALS for an expired token', async () => {
        const expiredToken = await new jose.SignJWT({ sub: 'agent-1', iss: TEST_ISSUER })
            .setProtectedHeader({ alg: 'HS256' })
            .setExpirationTime('-1s') // already expired
            .sign(new TextEncoder().encode(TEST_SECRET));
        await expect(validateJwt(expiredToken)).rejects.toMatchObject({
            code: 'EXPIRED_CREDENTIALS',
        });
    });
    it('throws MALFORMED_CREDENTIALS when issuer does not match', async () => {
        const token = await signToken({
            sub: 'agent-1',
            iss: 'https://untrusted.issuer.example',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        await expect(validateJwt(token)).rejects.toMatchObject({
            code: 'MALFORMED_CREDENTIALS',
        });
    });
    it('throws MALFORMED_CREDENTIALS when signature is invalid', async () => {
        const token = await signToken({
            sub: 'agent-1',
            iss: TEST_ISSUER,
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        // Tamper with the signature part
        const parts = token.split('.');
        parts[2] = parts[2].split('').reverse().join('');
        const tampered = parts.join('.');
        await expect(validateJwt(tampered)).rejects.toMatchObject({
            code: 'MALFORMED_CREDENTIALS',
        });
    });
    it('throws MALFORMED_CREDENTIALS when sub claim is missing', async () => {
        // No `sub` in payload
        const token = await new jose.SignJWT({ iss: TEST_ISSUER })
            .setProtectedHeader({ alg: 'HS256' })
            .setExpirationTime('1h')
            .sign(new TextEncoder().encode(TEST_SECRET));
        await expect(validateJwt(token)).rejects.toMatchObject({
            code: 'MALFORMED_CREDENTIALS',
        });
    });
});
// ---------------------------------------------------------------------------
// validateJwt — happy-path and AuthContext extraction
// ---------------------------------------------------------------------------
describe('validateJwt — successful validation', () => {
    it('returns AuthContext with identityId = sub', async () => {
        const token = await signToken({
            sub: 'agent-42',
            iss: TEST_ISSUER,
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const ctx = await validateJwt(token);
        expect(ctx.identityId).toBe('agent-42');
    });
    it('defaults identityType to "agent" when type claim is absent', async () => {
        const token = await signToken({
            sub: 'agent-1',
            iss: TEST_ISSUER,
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const ctx = await validateJwt(token);
        expect(ctx.identityType).toBe('agent');
    });
    it('extracts identityType = "provider" when type claim is "provider"', async () => {
        const token = await signToken({
            sub: 'provider-7',
            iss: TEST_ISSUER,
            type: 'provider',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const ctx = await validateJwt(token);
        expect(ctx.identityType).toBe('provider');
    });
    it('extracts permissions array from payload', async () => {
        const token = await signToken({
            sub: 'agent-3',
            iss: TEST_ISSUER,
            permissions: ['capabilities:read', 'capabilities:invoke'],
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const ctx = await validateJwt(token);
        expect(ctx.permissions).toEqual(['capabilities:read', 'capabilities:invoke']);
    });
    it('returns empty permissions array when permissions claim is absent', async () => {
        const token = await signToken({
            sub: 'agent-4',
            iss: TEST_ISSUER,
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const ctx = await validateJwt(token);
        expect(ctx.permissions).toEqual([]);
    });
    it('apiKeyId is not set (JWT auth does not produce apiKeyId)', async () => {
        const token = await signToken({
            sub: 'agent-5',
            iss: TEST_ISSUER,
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const ctx = await validateJwt(token);
        expect(ctx.apiKeyId).toBeUndefined();
    });
});
//# sourceMappingURL=jwt-validator.test.js.map