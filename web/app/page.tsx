'use client';

import { useEffect, useState } from 'react';

export default function Home() {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    fetch('/api/auth')
      .then((r) => r.json())
      .then((d) => setSignedIn(!!d.signedIn))
      .catch(() => setSignedIn(false));
  }, []);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? 'Sign in failed');
      return;
    }
    window.location.href = '/dashboard';
  }

  return (
    <>
      <h1>Governed API access for your AI agents</h1>
      <p className="muted">
        Register any API once, and your agent can call it safely — every action
        authenticated, policy-checked, rate-limited, and audited.
      </p>

      {signedIn ? (
        <div className="card" style={{ marginTop: 24 }}>
          <p>You&apos;re signed in.</p>
          <a href="/dashboard"><button>Go to your capabilities →</button></a>
        </div>
      ) : (
        <div className="card" style={{ marginTop: 24, maxWidth: 440 }}>
          <h2 style={{ marginTop: 0 }}>Sign in</h2>
          <p className="note">
            Enter your email to create your account and get started. No password needed
            for this preview.
          </p>
          <form onSubmit={signIn}>
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              required
            />
            <label>Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
            {error && <p className="error" style={{ marginTop: 12 }}>{error}</p>}
            <div style={{ marginTop: 16 }}>
              <button type="submit" disabled={busy}>
                {busy ? 'Signing in…' : 'Continue'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
