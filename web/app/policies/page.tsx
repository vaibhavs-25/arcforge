'use client';

import { useEffect, useState } from 'react';

const OPERATORS = ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'in', 'not_in'] as const;
type Operator = (typeof OPERATORS)[number];

interface Condition { field: string; operator: Operator; value: string; }
interface Policy {
  id: string;
  capabilityPattern: string;
  effect: 'allow' | 'deny';
  requiresApproval: boolean;
  conditions: { field: string; operator: string; value: unknown }[];
  description?: string;
}

function coerceScalar(s: string): unknown {
  const t = s.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t !== '' && !isNaN(Number(t))) return Number(t);
  return t;
}
function coerceValue(op: Operator, raw: string): unknown {
  if (op === 'in' || op === 'not_in') {
    return raw.split(',').map((s) => coerceScalar(s));
  }
  return coerceScalar(raw);
}

export default function Policies() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [needAuth, setNeedAuth] = useState(false);
  const [loading, setLoading] = useState(true);

  const [pattern, setPattern] = useState('*');
  const [effect, setEffect] = useState<'allow' | 'deny'>('deny');
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [description, setDescription] = useState('');
  const [conditions, setConditions] = useState<Condition[]>([{ field: 'amount', operator: 'gt', value: '500' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    const res = await fetch('/api/policies');
    if (res.status === 401) { setNeedAuth(true); setLoading(false); return; }
    const data = await res.json();
    setPolicies(data.policies ?? []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  function setCond(i: number, patch: Partial<Condition>) {
    setConditions((cs) => cs.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
  }
  function addCond() { setConditions((cs) => [...cs, { field: '', operator: 'eq', value: '' }]); }
  function removeCond(i: number) { setConditions((cs) => cs.filter((_, idx) => idx !== i)); }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    const built = conditions
      .filter((c) => c.field.trim() !== '')
      .map((c) => ({ field: c.field.trim(), operator: c.operator, value: coerceValue(c.operator, c.value) }));
    const res = await fetch('/api/policies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        capabilityPattern: pattern.trim() || '*',
        effect,
        requiresApproval,
        conditions: built,
        description: description.trim() || undefined,
      }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) { setError(data?.error?.message ?? data?.error ?? 'Failed to create policy'); return; }
    setDescription('');
    await load();
  }

  async function remove(id: string) {
    await fetch(`/api/policies/${id}`, { method: 'DELETE' });
    await load();
  }

  if (needAuth) {
    return <div className="card"><p>Please <a href="/">sign in</a> to manage policies.</p></div>;
  }

  return (
    <>
      <h1>Policies</h1>
      <p className="muted">
        Rules the governance engine enforces on every invocation. Order of precedence:
        <strong> deny &gt; approval &gt; allow</strong>.
      </p>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>New policy</h2>
        <form onSubmit={create}>
          <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px' }}>
              <label>Capability pattern</label>
              <input value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="e.g. Refund*  or  *" />
            </div>
            <div style={{ flex: '0 0 140px' }}>
              <label>Effect</label>
              <select value={effect} onChange={(e) => setEffect(e.target.value as 'allow' | 'deny')}>
                <option value="deny">deny</option>
                <option value="allow">allow</option>
              </select>
            </div>
            <div style={{ flex: '0 0 auto', alignSelf: 'end', paddingBottom: 10 }}>
              <label style={{ margin: 0 }}>
                <input type="checkbox" style={{ width: 'auto', marginRight: 8 }}
                  checked={requiresApproval} onChange={(e) => setRequiresApproval(e.target.checked)} />
                Requires human approval
              </label>
            </div>
          </div>

          <label>Conditions (all must match; leave empty to apply unconditionally)</label>
          {conditions.map((c, i) => (
            <div key={i} className="row" style={{ gap: 8, marginBottom: 8 }}>
              <input style={{ flex: '1 1 140px' }} placeholder="parameter (e.g. amount)"
                value={c.field} onChange={(e) => setCond(i, { field: e.target.value })} />
              <select style={{ flex: '0 0 100px' }} value={c.operator}
                onChange={(e) => setCond(i, { operator: e.target.value as Operator })}>
                {OPERATORS.map((op) => <option key={op} value={op}>{op}</option>)}
              </select>
              <input style={{ flex: '1 1 120px' }} placeholder="value (comma-list for in/not_in)"
                value={c.value} onChange={(e) => setCond(i, { value: e.target.value })} />
              <button type="button" className="secondary" onClick={() => removeCond(i)}>×</button>
            </div>
          ))}
          <button type="button" className="secondary" onClick={addCond} style={{ marginTop: 4 }}>+ Add condition</button>

          <label style={{ marginTop: 16 }}>Description (optional)</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Deny refunds over $500" />

          {error && <p className="error" style={{ marginTop: 12 }}>{error}</p>}
          <div style={{ marginTop: 16 }}>
            <button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create policy'}</button>
          </div>
        </form>
      </div>

      <h2>Existing policies</h2>
      {loading ? (
        <p className="muted">Loading…</p>
      ) : policies.length === 0 ? (
        <p className="muted">No policies yet. Anything without a matching policy is currently allowed.</p>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr><th>Pattern</th><th>Effect</th><th>Conditions</th><th>Description</th><th></th></tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id}>
                  <td><code>{p.capabilityPattern}</code></td>
                  <td>
                    <span className={`badge ${p.effect === 'deny' ? 'high' : p.requiresApproval ? 'medium' : 'low'}`}>
                      {p.requiresApproval ? 'approval' : p.effect}
                    </span>
                  </td>
                  <td className="note">
                    {(p.conditions ?? []).length === 0
                      ? '—'
                      : p.conditions.map((c) => `${c.field} ${c.operator} ${JSON.stringify(c.value)}`).join(', ')}
                  </td>
                  <td className="muted">{p.description ?? ''}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="secondary" onClick={() => remove(p.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
