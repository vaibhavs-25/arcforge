import { NextRequest, NextResponse } from 'next/server';
import { capiFetch } from '@/lib/capabilityos';
import { getSession } from '@/lib/session';

// GET /api/policies — list this provider's policies
export async function GET() {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { status, data } = await capiFetch('/v1/policies?pageSize=100', {
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}

// POST /api/policies — create a policy
export async function POST(req: NextRequest) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const { status, data } = await capiFetch('/v1/policies', {
    method: 'POST',
    body,
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}
