import * as jose from 'jose';
import { AuthenticationError, ErrorCode } from '../common/errors.js';
// ---------------------------------------------------------------------------
// validateJwt
//
// Verifies a JWT Bearer token using the `jose` library.
// Checks: signature (JWKS endpoint or shared secret), exp claim, iss claim.
// Returns AuthContext or throws AuthenticationError (401).
// ---------------------------------------------------------------------------
export async function validateJwt(token) {
    if (!token || token.trim() === '') {
        throw new AuthenticationError(ErrorCode.MISSING_CREDENTIALS, 'JWT token is missing');
    }
    // Step 1 — decode header without verification to inspect alg / kid
    let header;
    try {
        header = jose.decodeProtectedHeader(token);
    }
    catch {
        throw new AuthenticationError(ErrorCode.MALFORMED_CREDENTIALS, 'JWT token header is malformed and cannot be decoded');
    }
    // Step 2 — obtain verification key (JWKS or shared secret)
    const verifyInput = await resolveVerifyInput(header);
    // Step 3 — verify signature + standard claims
    let payload;
    try {
        const verifyOptions = {
            issuer: getTrustedIssuer(),
            clockTolerance: 0,
        };
        let result;
        if (typeof verifyInput === 'function') {
            // JWKS key resolver
            result = await jose.jwtVerify(token, verifyInput, verifyOptions);
        }
        else {
            // Symmetric secret or KeyLike
            result = await jose.jwtVerify(token, verifyInput, verifyOptions);
        }
        payload = result.payload;
    }
    catch (err) {
        if (err instanceof jose.errors.JWTExpired) {
            throw new AuthenticationError(ErrorCode.EXPIRED_CREDENTIALS, 'JWT token has expired');
        }
        if (err instanceof jose.errors.JWTClaimValidationFailed) {
            // Covers wrong issuer and other claim failures
            throw new AuthenticationError(ErrorCode.MALFORMED_CREDENTIALS, `JWT claim validation failed: ${err.message}`);
        }
        // Signature invalid or any other jose error
        throw new AuthenticationError(ErrorCode.MALFORMED_CREDENTIALS, `JWT verification failed: ${err.message}`);
    }
    // Step 4 — extract identity fields from payload
    const identityId = payload.sub;
    if (!identityId) {
        throw new AuthenticationError(ErrorCode.MALFORMED_CREDENTIALS, 'JWT is missing the required "sub" claim');
    }
    const rawType = payload['type'];
    const identityType = rawType === 'provider' ? 'provider' : 'agent';
    const rawPermissions = payload['permissions'];
    const permissions = Array.isArray(rawPermissions)
        ? rawPermissions.filter((p) => typeof p === 'string')
        : [];
    return {
        identityId,
        identityType,
        permissions,
    };
}
// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------
/**
 * Returns the trusted JWT issuer from the TRUSTED_JWT_ISSUER env var.
 * Defaults to an empty string so that jwtVerify throws a claim validation
 * error (which we map to MALFORMED_CREDENTIALS) when the env var is absent.
 */
function getTrustedIssuer() {
    return process.env['TRUSTED_JWT_ISSUER'] ?? '';
}
/**
 * Resolves the key or key set used to verify the JWT.
 *
 * Strategy (in order):
 *  1. If JWT_JWKS_URI is set → fetch a remote JWKS and use it (RS256 / ES256 etc.)
 *  2. If JWT_SECRET is set → use it as a symmetric shared secret (HS256)
 *  3. Otherwise throw MISSING_CREDENTIALS — no verification key configured.
 */
async function resolveVerifyInput(_header) {
    const jwksUri = process.env['JWT_JWKS_URI'];
    if (jwksUri) {
        const jwks = jose.createRemoteJWKSet(new URL(jwksUri));
        return jwks;
    }
    const secret = process.env['JWT_SECRET'];
    if (secret) {
        return new TextEncoder().encode(secret);
    }
    throw new AuthenticationError(ErrorCode.MISSING_CREDENTIALS, 'No JWT verification key configured (set JWT_JWKS_URI or JWT_SECRET)');
}
//# sourceMappingURL=jwt-validator.js.map