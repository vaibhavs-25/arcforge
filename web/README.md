# CapabilityOS Console

A web console for developers to **register and manage capabilities without an agent** —
sign in, paste an OpenAPI spec, and your endpoints become governed capabilities you can
browse and test in the browser.

It's a thin frontend + BFF over the deployed CapabilityOS REST API. No new backend.

## Architecture

- **Next.js (App Router)** — React UI + API routes acting as a **backend-for-frontend (BFF)**.
- The BFF (`app/api/*`) holds the API-Gateway key **server-side** and proxies to CapabilityOS.
  The gateway key is never exposed to the browser.
- **Auth (MVP):** email-based. On sign-in, the BFF calls `/v1/register` to provision the
  developer's provider key and stores it in an httpOnly session cookie. Good enough for a
  gated design-partner preview.
  > **Production upgrade:** replace `lib/session.ts` + `app/api/auth` with a real auth
  > provider (Clerk / Cognito) — email+password or SSO — then map each user to their
  > provider key server-side.

## Run locally

```bash
cd web
cp .env.example .env.local          # then fill in CAPABILITYOS_GATEWAY_KEY
npm install
npm run dev                          # http://localhost:3000
```

Environment (`.env.local`):

| Var | Value |
|---|---|
| `CAPABILITYOS_API_URL` | `https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1` |
| `CAPABILITYOS_GATEWAY_KEY` | your API-Gateway usage-plan key (server-side only) |

## Deploy (public URL)

Push to a Git repo and import into **Vercel** (free tier):
1. Set the two env vars in the Vercel project settings.
2. Deploy → you get `https://<project>.vercel.app`.
3. Optional: add a custom domain (`app.yourdomain.com`).

Hosting cost: **$0** on Vercel's free tier; it calls your existing AWS API.

## What's built (MVP)
- Sign in / sign up (email → provider key)
- Register a capability from an OpenAPI spec (with a sample loader)
- Browse your capabilities
- Test-invoke a capability through the governed proxy

## Roadmap (Phase 2)
- Policy editor (`/v1/policies`) — the governance UI
- Audit dashboard (`/v1/dashboard/*`) — blocked calls, usage
- Real auth (Clerk/Cognito), per-tenant isolation
- Single-endpoint registration form (in addition to spec upload)
