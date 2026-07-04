import { NextRequest, NextResponse } from 'next/server';
import { capiFetch } from '@/lib/capabilityos';
import { getSession } from '@/lib/session';

// GET /api/capabilities?query= — list capabilities in the registry
export async function GET(req: NextRequest) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const query = req.nextUrl.searchParams.get('query') ?? '';
  const q = query ? `&query=${encodeURIComponent(query)}` : '';
  const { status, data } = await capiFetch(`/v1/capabilities?pageSize=50${q}`, {
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}

// POST /api/capabilities — register a single capability directly
export async function POST(req: NextRequest) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const { status, data } = await capiFetch('/v1/capabilities', {
    method: 'POST',
    body,
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}
