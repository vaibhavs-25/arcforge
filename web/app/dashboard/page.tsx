'use client';

import { useEffect, useState } from 'react';

interface Capability {
  id: string;
  name: string;
  description: string;
  maintenanceStatus?: string;
}

export default function Dashboard() {
  const [caps, setCaps] = useState<Capability[]>([]);
  const [loading, setLoading] = useState(true);
  const [needAuth, setNeedAuth] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [params, setParams] = useState('{\n  \n}');
  const [invokeResult, setInvokeResult] = useState<string>('');
  const [invoking, setInvoking] = useState(false);

  async function load() {
    setLoading(true);
    const res = await fetch('/api/capabilities');
    if (res.status === 401) { setNeedAuth(true); setLoading(false); return; }
    const data = await res.json();
    setCaps(data.results ?? []);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function invoke(id: string) {
    setInvoking(true);
    setInvokeResult('');
    let parsed: unknown = {};
    try { parsed = JSON.parse(params || '{}'); }
    catch { setInvokeResult('Parameters must be valid JSON.'); setInvoking(false); return; }
    const res = await fetch(`/api/invoke/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parameters: parsed }),
    });
    const data = await res.json();
    setInvokeResult(JSON.stringify(data.result, null, 2));
    setInvoking(false);
  }

  if (needAuth) {
    return (
      <div className="card">
        <p>Please <a href="/">sign in</a> to view your capabilities.</p>
      </div>
    );
  }

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Capabilities</h1>
        <a href="/register"><button>+ Register a capability</button></a>
      </div>

      {loading ? (
        <p className="muted">Loading…</p>
      ) : caps.length === 0 ? (
        <div className="card">
          <p>No capabilities yet.</p>
          <a href="/register"><button>Register your first one →</button></a>
        </div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr><th>Name</th><th>Description</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {caps.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong></td>
                  <td className="muted">{c.description}</td>
                  <td>{c.maintenanceStatus ?? 'active'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="secondary"
                      onClick={() => { setSelected(selected === c.id ? null : c.id); setInvokeResult(''); }}
                    >
                      {selected === c.id ? 'Close' : 'Test'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Test invocation</h2>
          <p className="note">Enter parameters as JSON. The call runs through the governed proxy.</p>
          <label>Parameters (JSON)</label>
          <textarea value={params} onChange={(e) => setParams(e.target.value)} />
          <div style={{ marginTop: 12 }}>
            <button disabled={invoking} onClick={() => invoke(selected)}>
              {invoking ? 'Invoking…' : 'Invoke'}
            </button>
          </div>
          {invokeResult && <pre style={{ marginTop: 14 }}>{invokeResult}</pre>}
        </div>
      )}
    </>
  );
}
