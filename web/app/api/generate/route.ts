import { NextRequest, NextResponse } from 'next/server';
import { capiFetch } from '@/lib/capabilityos';
import { getSession } from '@/lib/session';

// POST /api/generate — submit an OpenAPI spec to the generation pipeline
export async function POST(req: NextRequest) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const specContent = String(body.specContent ?? '');
  const specTitle = String(body.specTitle ?? 'Untitled API').trim() || 'Untitled API';
  const contentType = body.contentType === 'application/yaml' ? 'application/yaml' : 'application/json';

  if (!specContent.trim()) {
    return NextResponse.json({ error: 'specContent (the OpenAPI spec) is required' }, { status: 400 });
  }

  // Base64-encode the spec as the pipeline expects.
  const specBase64 = Buffer.from(specContent, 'utf-8').toString('base64');
  const { status, data } = await capiFetch('/v1/generate', {
    method: 'POST',
    body: { specContent: specBase64, contentType, specTitle },
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}

// GET /api/generate?executionId= — poll generation status
export async function GET(req: NextRequest) {
  const session = getSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const executionId = req.nextUrl.searchParams.get('executionId');
  if (!executionId) return NextResponse.json({ error: 'executionId is required' }, { status: 400 });

  const { status, data } = await capiFetch(`/v1/generate/${encodeURIComponent(executionId)}`, {
    providerKey: session.providerKey,
  });
  return NextResponse.json(data, { status });
}
