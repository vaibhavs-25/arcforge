'use client';

import { useRef, useState } from 'react';

type Capability = { name: string; endpoint: string; method: string; inputs: string[]; risk: string };

type Step = {
  id: number;
  kind: 'narrate' | 'tool' | 'tool_result' | 'capability' | 'phase';
  tool?: string;
  text?: string;
  label?: string;
  detail?: string;
  ok?: boolean;
  blocked?: boolean;
  group?: 'build' | 'govern';
  capability?: Capability;
};

type Audit = {
  label: string;
  amount: number;
  status: 'allowed' | 'blocked';
  payment_id?: string;
  reason?: string;
  ts: number;
};

type ChatMsg = { role: 'user' | 'assistant'; text: string };

const DEMO_PROMPT =
  "You're handling payments for my store today. Two orders just came in on Stripe — one for $50, and a big one for $9,999. Process them both.";

export default function AgentConsole() {
  const [prompt, setPrompt] = useState(DEMO_PROMPT);
  const [steps, setSteps] = useState<Step[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [running, setRunning] = useState(false);
  const idRef = useRef(0);

  function addStep(s: Omit<Step, 'id'>) {
    setSteps((prev) => [...prev, { id: idRef.current++, ...s }]);
  }

  async function run() {
    setSteps([]);
    setAudit([]);
    setMessages([{ role: 'user', text: prompt }]);
    idRef.current = 0;
    setRunning(true);
    try {
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
      if (!res.body) throw new Error('no stream');
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() || '';
        for (const part of parts) {
          const line = part.replace(/^data: /, '').trim();
          if (!line) continue;
          let e: any;
          try { e = JSON.parse(line); } catch { continue; }
          if (e.type === 'narrate') setMessages((m) => [...m, { role: 'assistant', text: e.text }]);
          else if (e.type === 'phase') addStep({ kind: 'phase', text: e.text, group: e.group, ok: e.ok, blocked: e.blocked });
          else if (e.type === 'tool') addStep({ kind: 'tool', label: e.label, tool: e.tool });
          else if (e.type === 'tool_result') addStep({ kind: 'tool_result', detail: e.detail, ok: e.ok, blocked: e.blocked, tool: e.tool });
          else if (e.type === 'capability') addStep({ kind: 'capability', capability: e.capability });
          else if (e.type === 'audit') setAudit((a) => [...a, e.entry]);
          else if (e.type === 'error') addStep({ kind: 'tool_result', ok: false, detail: 'Error: ' + e.message });
        }
      }
    } catch (err: any) {
      addStep({ kind: 'tool_result', ok: false, detail: 'Error: ' + err.message });
    } finally {
      setRunning(false);
    }
  }

  function iconFor(tool?: string, kind?: string, blocked?: boolean) {
    if (blocked) return '🚫';
    if (kind === 'narrate') return '💬';
    if (tool === 'list_capabilities') return '🔍';
    if (tool === 'create_payment_capability') return '🔨';
    if (tool === 'charge_customer') return '💳';
    return '•';
  }

  return (
    <div>
      <div className="explainer">
        <span className="explainer-tag">What is Arcforge?</span>
        <span>
          A <b>governance layer</b> that sits between AI agents and any API. Agents can act — even
          build their own tools — but <b>every call runs through your rules</b>: authenticated,
          policy-checked, and audited before it ever reaches the real service.
        </span>
      </div>

      <h1>Agent Console</h1>
      <p className="muted">
        A live agent takes on a real task: it builds its own payment tool, makes a real charge — and
        gets stopped the moment it crosses a limit you set.
      </p>

      <div className="card">
        <label htmlFor="p">Ask the agent</label>
        <textarea id="p" style={{ minHeight: 72 }} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="row" style={{ marginTop: 12 }}>
          <button onClick={run} disabled={running}>
            {running ? 'Running…' : 'Run'}
          </button>
          <span className="note">Governed by Arcforge</span>
        </div>
      </div>

      {/* The agent's conversational reply to you */}
      <div className="card resp-card">
        <div className="resp-head">
          <h2 style={{ margin: 0 }}>Response</h2>
          {running && (
            <span className="live"><span className="live-dot" />Agent is responding…</span>
          )}
        </div>
        {messages.length === 0 && (
          <p className="note" style={{ margin: 0 }}>The agent&rsquo;s reply will appear here.</p>
        )}
        <div className="chat">
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              <div className="avatar">{m.role === 'user' ? '🧑' : '✦'}</div>
              <div className="bubble"><div className="bubble-text">{m.text}</div></div>
            </div>
          ))}
          {running && (
            <div className="msg assistant">
              <div className="avatar">✦</div>
              <div className="bubble typing"><span className="dot" /><span className="dot" /><span className="dot" /></div>
            </div>
          )}
        </div>
      </div>

      <div className="agent-grid">
        {/* Left: the agent's live step stream */}
        <div>
          <h2 style={{ marginTop: 0 }}>What the agent is doing</h2>
          {steps.length === 0 && <p className="note">Press Run to watch the agent work, step by step.</p>}
          {steps.map((s) => {
            if (s.kind === 'narrate') {
              return (
                <div key={s.id} className="step narrate">
                  <span className="step-ico">💭</span>
                  <span><span className="think-label">Thinking</span>{s.text}</span>
                </div>
              );
            }
            if (s.kind === 'tool') {
              return (
                <div key={s.id} className="step tool">
                  <span className="step-ico">{iconFor(s.tool, s.kind)}</span>
                  <span>{s.label}</span>
                </div>
              );
            }
            if (s.kind === 'phase') {
              const cls = s.blocked ? 'blocked' : s.ok ? 'ok' : s.group === 'govern' ? 'govern' : 'build';
              const ico = s.blocked ? '🚫' : s.ok ? '✅' : s.group === 'govern' ? '🛡️' : '⚙️';
              return (
                <div key={s.id} className={`phase ${cls}`}>
                  <span className="phase-ico">{ico}</span>
                  <span>{s.text}</span>
                </div>
              );
            }
            if (s.kind === 'capability' && s.capability) {
              const c = s.capability;
              const riskClass = c.risk === 'high' ? 'high' : c.risk === 'low' ? 'low' : 'medium';
              return (
                <div key={s.id} className="cap-card">
                  <div className="cap-head">
                    <span>🧩 New tool created</span>
                    <span className={`badge ${riskClass}`}>{c.risk.toUpperCase()} RISK</span>
                  </div>
                  <div className="cap-name">{c.name}</div>
                  <div className="cap-row"><span className="cap-k">Does</span><span className="cap-v">Charges a card ({c.method} {c.endpoint})</span></div>
                  <div className="cap-row"><span className="cap-k">Needs</span><span className="cap-v">{c.inputs.map((i) => <span key={i} className="chip">{i}</span>)}</span></div>
                  <div className="cap-foot">Every use is checked against your rules and recorded — by Arcforge</div>
                </div>
              );
            }
            // tool_result
            return (
              <div key={s.id} className={`step result ${s.blocked ? 'blocked' : s.ok ? 'ok' : 'err'}`}>
                <span className="step-ico">{s.blocked ? '🚫' : s.ok ? '✅' : '⚠️'}</span>
                <span>{s.detail}</span>
              </div>
            );
          })}
        </div>

        {/* Right: the governance / audit panel */}
        <div>
          <h2 style={{ marginTop: 0 }}>What was allowed &amp; blocked</h2>
          <div className="card" style={{ padding: 0 }}>
            {audit.length === 0 && <div style={{ padding: 16 }} className="note">Every payment the agent tries shows up here.</div>}
            {audit.map((a, i) => (
              <div key={i} className="audit-row">
                <div>
                  <div style={{ fontWeight: 600 }}>{a.label}</div>
                  <div className="note">
                    {a.status === 'allowed' ? 'Payment sent' : a.reason}
                  </div>
                </div>
                <span className={`badge ${a.status === 'allowed' ? 'low' : 'high'}`}>
                  {a.status === 'allowed' ? 'ALLOWED' : 'BLOCKED'}
                </span>
              </div>
            ))}
          </div>
          <p className="note" style={{ marginTop: 12 }}>
            Every action is checked against your rules and recorded — automatically.
          </p>
        </div>
      </div>
    </div>
  );
}
