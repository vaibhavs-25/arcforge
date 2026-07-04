import { NextRequest, NextResponse } from 'next/server';
import { capiFetch } from '@/lib/capabilityos';
import { getSession } from '@/lib/session';

// GET /api/capabilities/[id] — full detail for one capability
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { status, data } = await capiFetch(`/v1/capabilities/${encodeURIComponent(params.id)}`, {
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}
