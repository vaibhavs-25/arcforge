import { NextRequest, NextResponse } from 'next/server';
import { registerProvider } from '@/lib/capabilityos';
import { setSession, clearSession, getSession } from '@/lib/session';

// GET /api/auth — return the current session (email only; never the key)
export async function GET() {
  const s = getSession();
  return NextResponse.json({ signedIn: !!s, email: s?.email ?? null });
}

// POST /api/auth — sign in / sign up: provision (or refresh) a provider key by email
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase();
  const name = String(body.name ?? 'Developer').trim() || 'Developer';

  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: 'A valid email is required' }, { status: 400 });
  }

  const { status, data } = await registerProvider(email, name);
  if (status !== 201 || !data?.apiKey) {
    return NextResponse.json(
      { error: data?.error?.message ?? 'Registration failed', detail: data },
      { status: 502 },
    );
  }

  setSession({ email, providerId: data.providerId, providerKey: data.apiKey });
  return NextResponse.json({ signedIn: true, email });
}

// DELETE /api/auth — sign out
export async function DELETE() {
  clearSession();
  return NextResponse.json({ signedIn: false });
}
