import { NextRequest, NextResponse } from 'next/server';
import { capiFetch } from '@/lib/capabilityos';
import { getSession } from '@/lib/session';

// DELETE /api/policies/[id] — delete a policy
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { status, data } = await capiFetch(`/v1/policies/${encodeURIComponent(params.id)}`, {
    method: 'DELETE',
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}
