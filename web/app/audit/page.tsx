'use client';

import { useEffect, useState } from 'react';

interface Blocked {
  id: string;
  capabilityName: string;
  agentId: string | null;
  policyDecision: string | null;
  parameters: Record<string, unknown> | null;
  errorCode: string | null;
  invokedAt: string;
}
interface Agent {
  agentId: string;
  totalCalls: number;
  successCalls: number;
  failedCalls: number;
  lastActive: string;
}

function decisionBadge(d: string | null, err: string | null) {
  if (d === 'deny') return <span className="badge high">denied</span>;
  if (d === 'approval_required') return <span className="badge medium">approval</span>;
  if (err) return <span className="badge medium">{err.toLowerCase()}</span>;
  return <span className="badge">rejected</span>;
}

export default function Audit() {
  const [blocked, setBlocked] = useState<Blocked[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [needAuth, setNeedAuth] = useState(false);

  async function load() {
    setLoading(true);
    const [b, a] = await Promise.all([
      fetch('/api/dashboard/blocked'),
      fetch('/api/dashboard/agents'),
    ]);
    if (b.status === 401) { setNeedAuth(true); setLoading(false); return; }
    const bd = await b.json();
    const ad = await a.json();
    setBlocked(bd.rows ?? []);
    setAgents(Array.isArray(ad) ? ad : []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  if (needAuth) {
    return <div className="card"><p>Please <a href="/">sign in</a> to view the audit log.</p></div>;
  }

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Audit</h1>
        <button className="secondary" onClick={load}>Refresh</button>
      </div>
      <p className="muted">Every governed decision is recorded. Blocked and held actions appear here.</p>

      <h2>Blocked &amp; held actions</h2>
      {loading ? (
        <p className="muted">Loading…</p>
      ) : blocked.length === 0 ? (
        <p className="muted">Nothing blocked yet. Set a policy and try an invocation that violates it.</p>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr><th>When</th><th>Capability</th><th>Decision</th><th>Parameters</th><th>Agent</th></tr>
            </thead>
            <tbody>
              {blocked.map((r) => (
                <tr key={r.id}>
                  <td className="note">{new Date(r.invokedAt).toLocaleString()}</td>
                  <td><strong>{r.capabilityName}</strong></td>
                  <td>{decisionBadge(r.policyDecision, r.errorCode)}</td>
                  <td className="note">
                    <code>{r.parameters ? JSON.stringify(r.parameters) : '—'}</code>
                  </td>
                  <td className="note">{r.agentId ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Agent activity</h2>
      {loading ? null : agents.length === 0 ? (
        <p className="muted">No agent activity recorded yet.</p>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr><th>Agent</th><th>Total</th><th>Success</th><th>Failed</th><th>Last active</th></tr>
            </thead>
            <tbody>
              {agents.map((a) => (
                <tr key={a.agentId}>
                  <td className="note">{a.agentId}</td>
                  <td>{a.totalCalls}</td>
                  <td className="success">{a.successCalls}</td>
                  <td className="error">{a.failedCalls}</td>
                  <td className="note">{a.lastActive ? new Date(a.lastActive).toLocaleString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
