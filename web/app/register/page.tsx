'use client';

import { useState } from 'react';

const SAMPLE_SPEC = JSON.stringify(
  {
    openapi: '3.0.0',
    info: { title: 'Open-Meteo Weather API', version: '1.0.0' },
    servers: [{ url: 'https://api.open-meteo.com' }],
    paths: {
      '/v1/forecast': {
        get: {
          operationId: 'getCurrentWeather',
          summary: 'Get current weather for a location',
          parameters: [
            { name: 'latitude', in: 'query', required: true, schema: { type: 'number' } },
            { name: 'longitude', in: 'query', required: true, schema: { type: 'number' } },
            { name: 'current', in: 'query', required: false, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Weather data', content: { 'application/json': { schema: { type: 'object' } } } } },
        },
      },
    },
  },
  null,
  2,
);

export default function Register() {
  const [title, setTitle] = useState('');
  const [spec, setSpec] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdIds, setCreatedIds] = useState<string[]>([]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setStatus('Submitting spec…'); setCreatedIds([]);

    const start = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ specContent: spec, specTitle: title || 'Untitled API' }),
    });
    const startData = await start.json();
    if (!start.ok || !startData.executionId) {
      setBusy(false); setError(startData.error ?? 'Failed to start generation'); setStatus('');
      return;
    }

    const executionId = startData.executionId;
    setStatus('Generating capabilities… (this can take up to a minute)');

    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      const st = await fetch(`/api/generate?executionId=${encodeURIComponent(executionId)}`);
      const stData = await st.json();
      if (stData.status === 'SUCCEEDED') {
        setBusy(false);
        setStatus('Done.');
        setCreatedIds(stData.output?.capabilityIds ?? []);
        return;
      }
      if (stData.status === 'FAILED') {
        setBusy(false); setStatus(''); setError('Generation failed. Check that the spec is valid OpenAPI/Swagger.');
        return;
      }
    }
    setBusy(false);
    setStatus('Still running — check the Capabilities page in a moment.');
  }

  return (
    <>
      <h1>Register a capability</h1>
      <p className="muted">
        Paste an OpenAPI (or Swagger) spec. Each endpoint becomes a governed capability
        your agent can invoke.
      </p>

      <div className="card">
        <form onSubmit={submit}>
          <label>API title</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Open-Meteo Weather API" />

          <div className="row" style={{ justifyContent: 'space-between', marginTop: 16 }}>
            <label style={{ margin: 0 }}>OpenAPI / Swagger spec (JSON or YAML)</label>
            <button type="button" className="secondary" onClick={() => { setSpec(SAMPLE_SPEC); setTitle('Open-Meteo Weather API'); }}>
              Use sample
            </button>
          </div>
          <textarea value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="Paste your OpenAPI spec here…" />

          {error && <p className="error" style={{ marginTop: 12 }}>{error}</p>}
          {status && !error && <p className="success" style={{ marginTop: 12 }}>{status}</p>}

          <div style={{ marginTop: 16 }}>
            <button type="submit" disabled={busy || !spec.trim()}>
              {busy ? 'Working…' : 'Register'}
            </button>
          </div>
        </form>
      </div>

      {createdIds.length > 0 && (
        <div className="card">
          <p className="success">Registered {createdIds.length} capability(ies).</p>
          <a href="/dashboard"><button>View them →</button></a>
        </div>
      )}
    </>
  );
}
