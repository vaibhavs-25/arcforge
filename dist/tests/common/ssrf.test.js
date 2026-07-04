import { describe, it, expect } from 'vitest';
import { assertPublicUrl } from '../../src/common/ssrf.js';
describe('ssrf - assertPublicUrl', () => {
    it('allows ordinary public API hosts', () => {
        expect(() => assertPublicUrl('https://api.example.com/v1/things')).not.toThrow();
        expect(() => assertPublicUrl('https://jsonplaceholder.typicode.com/posts')).not.toThrow();
        expect(() => assertPublicUrl('http://httpbin.org/post')).not.toThrow();
        // Public IP literal is fine.
        expect(() => assertPublicUrl('https://8.8.8.8/')).not.toThrow();
    });
    it('blocks the cloud metadata endpoint', () => {
        expect(() => assertPublicUrl('http://169.254.169.254/latest/meta-data/')).toThrow(/not permitted/);
    });
    it('blocks loopback and localhost', () => {
        expect(() => assertPublicUrl('http://127.0.0.1:8080/')).toThrow();
        expect(() => assertPublicUrl('http://localhost/admin')).toThrow();
        expect(() => assertPublicUrl('http://foo.localhost/')).toThrow();
        expect(() => assertPublicUrl('http://[::1]/')).toThrow();
    });
    it('blocks private IPv4 ranges', () => {
        expect(() => assertPublicUrl('http://10.0.0.5/')).toThrow();
        expect(() => assertPublicUrl('http://192.168.1.10/')).toThrow();
        expect(() => assertPublicUrl('http://172.16.0.1/')).toThrow();
        expect(() => assertPublicUrl('http://172.31.255.1/')).toThrow();
    });
    it('allows public host in the 172.x range outside the private block', () => {
        expect(() => assertPublicUrl('http://172.15.0.1/')).not.toThrow();
        expect(() => assertPublicUrl('http://172.32.0.1/')).not.toThrow();
    });
    it('blocks internal hostnames and non-http schemes', () => {
        expect(() => assertPublicUrl('http://metadata.google.internal/')).toThrow();
        expect(() => assertPublicUrl('http://db.svc.internal/')).toThrow();
        expect(() => assertPublicUrl('file:///etc/passwd')).toThrow();
        expect(() => assertPublicUrl('gopher://evil/')).toThrow();
    });
});
//# sourceMappingURL=ssrf.test.js.map