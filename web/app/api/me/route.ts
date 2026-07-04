import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';

// GET /api/me — the signed-in developer's connection details.
// Returns their own provider key + the platform values needed to connect an agent.
// (The provider key is theirs; the gateway key is the shared access key handed to
// onboarded developers. Both are only returned to an authenticated session.)
export async function GET() {
  const s = getSession();
  if (!s) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  return NextResponse.json({
    email: s.email,
    providerId: s.providerId,
    providerKey: s.providerKey,
    gatewayKey: process.env.CAPABILITYOS_GATEWAY_KEY ?? '',
    apiUrl: process.env.CAPABILITYOS_API_URL ?? '',
  });
}
