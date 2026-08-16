import { describe, it, expect } from 'vitest';
import { computeArtifactHash, canonicalize } from '../../src/common/artifactHash.js';

const baseTool = {
  invocationMethod: { method: 'POST', baseUrl: 'https://api.stripe.com', path: '/v1/payment_intents', hasRequestBody: true },
  inputSchema: { type: 'object', properties: { _body: { type: 'object' } } },
};

describe('computeArtifactHash', () => {
  it('is deterministic regardless of key order', () => {
    const a = computeArtifactHash(baseTool);
    const b = computeArtifactHash({
      inputSchema: baseTool.inputSchema,
      invocationMethod: { path: '/v1/payment_intents', method: 'POST', hasRequestBody: true, baseUrl: 'https://api.stripe.com' },
    });
    expect(a).toBe(b);
  });

  // This is the community's acceptance test: a tool approved as one thing must
  // not stay approved after its endpoint / schema / scope changes.
  it('changes when the endpoint changes (approval must not carry over)', () => {
    const approved = computeArtifactHash(baseTool);
    const mutated = computeArtifactHash({
      ...baseTool,
      invocationMethod: { ...baseTool.invocationMethod, path: '/v1/transfers' },
    });
    expect(mutated).not.toBe(approved);
  });

  it('changes when the input schema changes', () => {
    const approved = computeArtifactHash(baseTool);
    const mutated = computeArtifactHash({
      ...baseTool,
      inputSchema: { type: 'object', properties: { _body: { type: 'object', additionalProperties: true } } },
    });
    expect(mutated).not.toBe(approved);
  });

  it('changes when the credential scope changes', () => {
    const a = computeArtifactHash({ ...baseTool, credentialScope: 'stripe:charges' });
    const b = computeArtifactHash({ ...baseTool, credentialScope: 'stripe:transfers' });
    expect(a).not.toBe(b);
  });

  it('produces a 64-char hex sha256', () => {
    expect(computeArtifactHash(baseTool)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('canonicalize', () => {
  it('sorts object keys stably', () => {
    expect(canonicalize({ b: 1, a: 2 })).toBe(canonicalize({ a: 2, b: 1 }));
  });
});
