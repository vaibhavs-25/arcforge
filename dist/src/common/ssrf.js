// ---------------------------------------------------------------------------
// SSRF egress guard
//
// The execution proxy forwards requests to a URL that originates from the
// capability registry (invocation_method.baseUrl). Without a guard, a
// registered capability could point the proxy at internal infrastructure —
// the cloud metadata endpoint (169.254.169.254), loopback, or private VPC
// ranges — and have the Lambda fetch it on the caller's behalf (SSRF).
//
// This performs a synchronous, allocation-free check of the literal host:
//   - only http/https schemes are permitted
//   - localhost / *.localhost / *.internal / metadata hosts are blocked
//   - private, loopback, link-local, CGNAT (v4) and loopback/link-local/
//     unique-local (v6) IP literals are blocked
//
// NOTE: This does not resolve DNS, so it does not catch a public hostname that
// resolves to a private address (DNS-rebinding). A resolve-then-check layer is
// a follow-up; this closes the common literal-target vector.
// ---------------------------------------------------------------------------
import { CapabilityOsError, ErrorCode } from './errors.js';
function blocked(host, reason) {
    throw new CapabilityOsError(ErrorCode.FORBIDDEN, `Destination '${host}' is not permitted (${reason})`, 403);
}
/** Private / loopback / link-local / CGNAT IPv4 ranges. */
function isPrivateV4(ip) {
    // 172.16.0.0/12 needs a range check on the second octet.
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip))
        return true;
    // 100.64.0.0/10 (carrier-grade NAT).
    if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip))
        return true;
    return (/^10\./.test(ip) || // 10.0.0.0/8
        /^127\./.test(ip) || // loopback
        /^169\.254\./.test(ip) || // link-local (incl. 169.254.169.254 metadata)
        /^192\.168\./.test(ip) || // 192.168.0.0/16
        /^0\./.test(ip) // 0.0.0.0/8
    );
}
/**
 * Throw a 403 CapabilityOsError if `rawUrl` points at a non-public destination.
 * Safe (no-op) for ordinary public API hosts.
 */
export function assertPublicUrl(rawUrl) {
    let url;
    try {
        url = new URL(rawUrl);
    }
    catch {
        blocked(rawUrl, 'invalid URL');
    }
    const proto = url.protocol.toLowerCase();
    if (proto !== 'http:' && proto !== 'https:') {
        blocked(url.hostname || rawUrl, `blocked scheme '${url.protocol}'`);
    }
    // Strip IPv6 brackets, lowercase.
    const host = url.hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
    if (host === '')
        blocked(rawUrl, 'empty host');
    if (host === 'localhost' ||
        host.endsWith('.localhost') ||
        host === 'metadata.google.internal' ||
        host.endsWith('.internal')) {
        blocked(host, 'internal host');
    }
    // IPv4 literal.
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
        if (isPrivateV4(host))
            blocked(host, 'private IPv4');
    }
    // IPv6 literal.
    if (host.includes(':')) {
        if (host === '::1' || // loopback
            host === '::' || // unspecified
            host.startsWith('fe80:') || // link-local
            host.startsWith('fc') || // unique-local fc00::/7
            host.startsWith('fd')) {
            blocked(host, 'private IPv6');
        }
    }
}
//# sourceMappingURL=ssrf.js.map