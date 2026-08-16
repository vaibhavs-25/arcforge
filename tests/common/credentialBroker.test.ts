import { describe, it, expect } from 'vitest';
import { envCredentialStore, resolveCredential } from '../../src/common/credentialBroker.js';

describe('credentialBroker', () => {
  const store = envCredentialStore({ CRED_STRIPE: 'Bearer sk_test_x' } as NodeJS.ProcessEnv);

  it('resolves an opaque reference to a stored credential', async () => {
    expect(await resolveCredential('stripe', store)).toBe('Bearer sk_test_x');
  });

  it('is case- and separator-insensitive on the reference', async () => {
    expect(await resolveCredential('Stripe', store)).toBe('Bearer sk_test_x');
  });

  it('returns null for an unknown reference (caller fails closed)', async () => {
    expect(await resolveCredential('twilio', store)).toBeNull();
  });

  it('runs the short-lived minting hook when provided', async () => {
    const minted = await resolveCredential('stripe', store, async (base) => `${base}#scoped-60s`);
    expect(minted).toBe('Bearer sk_test_x#scoped-60s');
  });
});
