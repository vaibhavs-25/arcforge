'use client';

import { useEffect, useState } from 'react';

interface Me { email: string; providerId: string; providerKey: string; gatewayKey: string; apiUrl: string; }

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="secondary"
      style={{ padding: '4px 10px', fontSize: 12 }}
      onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1200); }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

function Field({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ marginBottom: 6 }}>{label}</label>
      <div className="row" style={{ gap: 8 }}>
        <code style={{
          flex: 1, background: '#0e1119', border: '1px solid var(--border)', borderRadius: 8,
          padding: '10px 12px', overflowX: 'auto', whiteSpace: 'nowrap',
          fontFamily: mono ? 'ui-monospace, monospace' : 'inherit',
        }}>{value}</code>
        <Copy text={value} />
      </div>
    </div>
  );
}

export default function Connect() {
  const [me, setMe] = useState<Me | null>(null);
  const [needAuth, setNeedAuth] = useState(false);

  useEffect(() => {
    fetch('/api/me').then(async (r) => {
      if (r.status === 401) { setNeedAuth(true); return; }
      setMe(await r.json());
    });
  }, []);

  if (needAuth) return <div className="card"><p>Please <a href="/">sign in</a> to get your connection details.</p></div>;
  if (!me) return <p className="muted">Loading…</p>;

  const mcpAdd = `claude mcp add capabilityos \\
  -e CAPABILITYOS_API_URL="${me.apiUrl}" \\
  -e CAPABILITYOS_GATEWAY_KEY="${me.gatewayKey}" \\
  -e CAPABILITYOS_PROVIDER_KEY="${me.providerKey}" \\
  -- node /path/to/capabilityos-mcp.mjs`;

  const desktopJson = JSON.stringify({
    mcpServers: {
      capabilityos: {
        command: 'node',
        args: ['/path/to/capabilityos-mcp.mjs'],
        env: {
          CAPABILITYOS_API_URL: me.apiUrl,
          CAPABILITYOS_GATEWAY_KEY: me.gatewayKey,
          CAPABILITYOS_PROVIDER_KEY: me.providerKey,
        },
      },
    },
  }, null, 2);

  return (
    <>
      <h1>Connect your agent</h1>
      <p className="muted">
        Point any MCP-compatible client (Claude Code, Claude Desktop, Cursor) at CapabilityOS.
        Your agent gets tools to discover, register, and invoke capabilities — all governed by
        the policies you set. Every call it makes shows up under <a href="/audit">Audit</a>.
      </p>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Your credentials</h2>
        <p className="note" style={{ marginTop: 0 }}>Keep these private — they authorize actions as you.</p>
        <Field label="API URL" value={me.apiUrl} />
        <Field label="Access key (CAPABILITYOS_GATEWAY_KEY)" value={me.gatewayKey} />
        <Field label="Your key (CAPABILITYOS_PROVIDER_KEY)" value={me.providerKey} />
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Claude Code</h2>
        <p className="note">Download the bridge file (<code>capabilityos-mcp.mjs</code>), then run:</p>
        <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <pre style={{ flex: 1, margin: 0 }}>{mcpAdd}</pre>
          <Copy text={mcpAdd} />
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Claude Desktop / Cursor</h2>
        <p className="note">Add this to your MCP configuration JSON:</p>
        <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <pre style={{ flex: 1, margin: 0 }}>{desktopJson}</pre>
          <Copy text={desktopJson} />
        </div>
      </div>

      <p className="note">
        Then restart your client and ask it to “list my CapabilityOS capabilities.” New here?
        <a href="/register"> Register an API first →</a>
      </p>
    </>
  );
}
