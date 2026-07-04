# Using CapabilityOS with Your AI Agent
### A Client Onboarding Guide

---

## What is CapabilityOS?

CapabilityOS is a **governance layer that lets your AI agent safely use external APIs.**
You register an API once, and your agent can then call it through natural language —
with every action **authenticated, policy-checked, rate-limited, and fully audited**.

You connect it to the AI client you already use (Claude Code, Claude Desktop, Cursor,
or any MCP-compatible client). No new app to learn.

**By the end of this guide, your agent will be able to:**
- Discover the tools available in CapabilityOS
- Register any API you own (from its OpenAPI spec) as governed tools
- Invoke those tools safely, on your behalf

---

## Before you start

| You need | Details |
|---|---|
| An MCP-compatible AI client | Claude Code, Claude Desktop, or Cursor |
| Node.js 22 or newer | Check with `node --version` |
| The bridge file | `capabilityos-mcp.mjs` (provided with this guide) |
| Your access key | The shared access key, provided by us privately |

---

## Step 1 — Register for your personal key

Run this once to create your own account and get your API key. Replace the email and name.

```bash
curl -X POST https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1/v1/register \
  -H "Content-Type: application/json" \
  -d '{"email":"you@yourcompany.com","name":"Your Name"}'
```

You'll get back:

```json
{ "providerId": "…", "apiKey": "abc123…xyz" }
```

**Copy the `apiKey`** — this is your personal key. Keep it safe (it is shown only once).

---

## Step 2 — Gather your three values

| Setting | Value |
|---|---|
| **API URL** | `https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1` |
| **Access key** | Provided by us privately |
| **Your key** | From Step 1 |

---

## Step 3 — Connect the bridge to your AI client

### Claude Code
Run this in your terminal (fill in the two keys and the path to the bridge file):

```bash
claude mcp add capabilityos \
  -e CAPABILITYOS_API_URL="https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1" \
  -e CAPABILITYOS_GATEWAY_KEY="<access-key-from-us>" \
  -e CAPABILITYOS_PROVIDER_KEY="<your-key-from-step-1>" \
  -- node /full/path/to/capabilityos-mcp.mjs
```

### Claude Desktop or Cursor
Add this to your MCP configuration file:

```json
{
  "mcpServers": {
    "capabilityos": {
      "command": "node",
      "args": ["/full/path/to/capabilityos-mcp.mjs"],
      "env": {
        "CAPABILITYOS_API_URL": "https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1",
        "CAPABILITYOS_GATEWAY_KEY": "<access-key-from-us>",
        "CAPABILITYOS_PROVIDER_KEY": "<your-key-from-step-1>"
      }
    }
  }
}
```

---

## Step 4 — Restart and verify

1. **Restart** your AI client so it loads the new tools.
2. Confirm it connected — in Claude Code:
   ```bash
   claude mcp list
   ```
   You should see: `capabilityos: ✔ Connected`

---

## Step 5 — Use it (just talk to your agent)

From now on you never touch the terminal — you ask your agent in plain language.

**Discover what's available**
> "List my CapabilityOS capabilities."

**Register one of your own APIs** (see next section)
> "Register this OpenAPI spec in CapabilityOS: *(paste the spec)*"

**Invoke a tool**
> "Invoke getCurrentWeather for latitude 28.6, longitude 77.2."

Your agent handles the rest. If a policy blocks an action, the agent tells you *why*
(e.g. "This was denied by policy") instead of the action silently happening.

---

## Registering your own API

CapabilityOS turns an **OpenAPI (Swagger) specification** into governed tools.

1. Get the API's OpenAPI spec — a `.json` or `.yaml` file (most APIs publish one).
2. Ask your agent: *"Register this OpenAPI spec, then list what got created."*
3. The pipeline validates, compiles, and publishes each endpoint as a capability.
4. Invoke any of them by name.

**If the target API needs its own login** (e.g. a Bearer token), you supply it at call
time and CapabilityOS forwards it securely to that API — your CapabilityOS keys are
never sent to third-party services.

> Note: CapabilityOS needs a structured OpenAPI/Swagger spec, not raw HTML documentation.
> If you only have web docs, convert them to an OpenAPI spec first.

---

## What you get on every call

| Control | What it does |
|---|---|
| **Authentication** | Confirms the request is from a valid key |
| **Policy check** | Allows, denies, or requires approval based on rules (e.g. "deny refunds over $500") |
| **Rate limiting** | Prevents runaway or abusive usage |
| **Circuit breaker** | Stops calling an API that is repeatedly failing |
| **Audit log** | Records who called what, with what parameters, and the outcome |

---

## Your agent's toolset

Once connected, your agent has six tools:

| Tool | Purpose |
|---|---|
| `list_capabilities` | See registered capabilities |
| `get_capability` | Inspect one capability's inputs |
| `register_capability` | Register a single endpoint directly |
| `register_api_from_openapi` | Register a whole API from a spec |
| `get_generation_status` | Check an in-progress registration |
| `invoke_capability` | Call a capability (governed) |

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `capabilityos` not listed / tools missing | Restart your AI client — tools load at startup |
| `Failed to connect` | Re-check the three env values and the path to `capabilityos-mcp.mjs` |
| `401 Unauthorized` | Your personal key is wrong or missing — re-run Step 1 |
| `403` on register | Wait ~30 seconds and retry (first-time propagation) |
| Node errors | Ensure Node.js 22+ (`node --version`) |

---

## Support

Questions or access issues? Contact us at **<your-support-email>**.

*CapabilityOS — governed API access for AI agents.*
