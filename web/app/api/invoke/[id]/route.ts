import { NextRequest, NextResponse } from 'next/server';
import { capiFetch } from '@/lib/capabilityos';
import { getSession } from '@/lib/session';

// POST /api/invoke/[id] — invoke a capability through the governed proxy
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const parameters = body.parameters ?? {};

  const { status, data } = await capiFetch(`/v1/invoke/${encodeURIComponent(params.id)}`, {
    method: 'POST',
    body: { parameters },
    providerKey: session.providerKey,
  });
  return NextResponse.json({ httpStatus: status, result: data }, { status: 200 });
}
