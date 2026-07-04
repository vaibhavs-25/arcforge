import { NextResponse } from 'next/server';
import { capiFetch } from '@/lib/capabilityos';
import { getSession } from '@/lib/session';

// GET /api/dashboard/blocked — denied / approval-required / rejected invocations
export async function GET() {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { status, data } = await capiFetch('/v1/dashboard/blocked?pageSize=50', {
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}
