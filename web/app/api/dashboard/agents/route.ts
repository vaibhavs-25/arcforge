import { NextResponse } from 'next/server';
import { capiFetch } from '@/lib/capabilityos';
import { getSession } from '@/lib/session';

// GET /api/dashboard/agents — per-agent tool-call summary
export async function GET() {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { status, data } = await capiFetch('/v1/dashboard/agents', {
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}
