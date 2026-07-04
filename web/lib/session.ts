// ---------------------------------------------------------------------------
// Minimal cookie session. Stores the signed-in developer's email + their
// CapabilityOS provider key in an httpOnly cookie (not readable by browser JS).
//
// MVP-grade: sufficient for a gated design-partner console. For production,
// replace with a real auth provider (Clerk / Cognito) — see web/README.md.
// ---------------------------------------------------------------------------

import { cookies } from 'next/headers';

const COOKIE = 'capos_session';

export interface Session {
  email: string;
  providerId: string;
  providerKey: string;
}

export function getSession(): Session | null {
  const c = cookies().get(COOKIE);
  if (!c?.value) return null;
  try {
    return JSON.parse(c.value) as Session;
  } catch {
    return null;
  }
}

export function setSession(session: Session): void {
  cookies().set(COOKIE, JSON.stringify(session), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export function clearSession(): void {
  cookies().delete(COOKIE);
}
