'use client';

import { useEffect, useState } from 'react';

interface Capability {
  id: string;
  name: string;
  description: string;
  maintenanceStatus?: string;
}
interface Detail {
  inputSchema?: any;
  invocationMethod?: { baseUrl?: string; path?: string; method?: string };
  reliabilityScore?: number;
  version?: number;
}

function skeleton(schema: any): Record<string, unknown> {
  const props = schema?.properties ?? {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries<any>(props)) {
    const t = v?.type;
    out[k] = t === 'number' || t === 'integer' ? 0 : t === 'boolean' ? false : t === 'array' ? [] : t === 'object' ? {} : '';
  }
  return out;
}

export default function Dashboard() {
  const [caps, setCaps] = useState<Capability[]>([]);
  const [loading, setLoading] = useState(true);
  const [needAuth, setNeedAuth] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [params, setParams] = useState('{\n  \n}');
  const [invokeResult, setInvokeResult] = useState('');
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

  async function select(id: string) {
    if (selected === id) { setSelected(null); setDetail(null); return; }
    setSelected(id); setInvokeResult(''); setDetail(null);
    const res = await fetch(`/api/capabilities/${id}`);
    if (res.ok) {
      const d = await res.json();
      // The API may return these as JSON strings — normalize to objects.
      const parse = (v: any) => (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v);
      d.inputSchema = parse(d.inputSchema);
      d.invocationMethod = parse(d.invocationMethod);
      setDetail(d);
      setParams(JSON.stringify(skeleton(d.inputSchema), null, 2));
    }
  }

  async function invoke(id: string) {
    setInvoking(true); setInvokeResult('');
    let parsed: unknown = {};
    try { parsed = JSON.parse(params || '{}'); }
    catch { setInvokeResult('Parameters must be valid JSON.'); setInvoking(false); return; }
    const res = await fetch(`/api/invoke/${id}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parameters: parsed }),
    });
    const data = await res.json();
    setInvokeResult(JSON.stringify(data.result, null, 2));
    setInvoking(false);
  }

  if (needAuth) {
    return <div className="card"><p>Please <a href="/">sign in</a> to view your capabilities.</p></div>;
  }

  const im = detail?.invocationMethod;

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
            <thead><tr><th>Name</th><th>Description</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {caps.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong></td>
                  <td className="muted">{c.description}</td>
                  <td>{c.maintenanceStatus ?? 'active'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="secondary" onClick={() => select(c.id)}>
                      {selected === c.id ? 'Close' : 'Details & test'}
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
          {im && (
            <div style={{ marginBottom: 16 }}>
              <h2 style={{ marginTop: 0 }}>Details</h2>
              <p className="note" style={{ margin: '4px 0' }}>
                <strong>Calls:</strong> <code>{im.method} {im.baseUrl}{im.path}</code>
              </p>
              <p className="note" style={{ margin: '4px 0' }}>
                <strong>Version:</strong> {detail?.version ?? '—'} &nbsp;·&nbsp;
                <strong>Reliability:</strong> {detail?.reliabilityScore != null ? `${Math.round(detail.reliabilityScore * 100)}%` : '—'}
              </p>
              {detail?.inputSchema && (
                <>
                  <label>Input schema</label>
                  <pre style={{ maxHeight: 200 }}>{JSON.stringify(detail.inputSchema, null, 2)}</pre>
                </>
              )}
            </div>
          )}

          <h2 style={{ marginTop: 0 }}>Test invocation</h2>
          <p className="note">Parameters are pre-filled from the schema. The call runs through the governed proxy.</p>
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
