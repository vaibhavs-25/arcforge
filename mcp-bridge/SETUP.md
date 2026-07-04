# Connect to CapabilityOS in 3 minutes

Run the CapabilityOS MCP bridge locally and use the governed control plane from
any MCP client (Claude Code, Claude Desktop, Cursor, …). No hosting required —
the bridge runs on your machine.

## Prerequisites
- **Node.js ≥ 22** (the bridge uses the built-in `fetch`; no `npm install` needed)
- An MCP client — e.g. [Claude Code](https://claude.com/claude-code)

## Step 1 — Self-register to get your own API key

Anyone can register. This creates your own provider identity and returns a key
**shown only once** — store it safely.

```bash
curl -X POST https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1/v1/register \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","name":"Your Name"}'
```

Response:
```json
{ "providerId": "…", "apiKey": "hj9…SK6Q", "message": "Store this API key securely …" }
```

Copy the `apiKey` — that's your `CAPABILITYOS_PROVIDER_KEY`.

## Step 2 — Get the platform values

| Value | What it is | How to get it |
|---|---|---|
| `CAPABILITYOS_API_URL` | API base URL | `https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1` |
| `CAPABILITYOS_GATEWAY_KEY` | Shared API-Gateway throttling key | Ask the platform owner (sent privately) |
| `CAPABILITYOS_PROVIDER_KEY` | **Your** key from Step 1 | You already have it |

## Step 3 — Register the bridge with your MCP client

Grab the bridge file (`mcp-bridge/capabilityos-mcp.mjs`) from this repo, then:

```bash
claude mcp add capabilityos \
  -e CAPABILITYOS_API_URL="https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1" \
  -e CAPABILITYOS_GATEWAY_KEY="<gateway-key-from-owner>" \
  -e CAPABILITYOS_PROVIDER_KEY="<your-key-from-step-1>" \
  -- node /absolute/path/to/mcp-bridge/capabilityos-mcp.mjs
```

For **Claude Desktop / Cursor**, add the equivalent to your MCP config JSON:
```json
{
  "mcpServers": {
    "capabilityos": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-bridge/capabilityos-mcp.mjs"],
      "env": {
        "CAPABILITYOS_API_URL": "https://so3qam3a46.execute-api.us-east-1.amazonaws.com/v1",
        "CAPABILITYOS_GATEWAY_KEY": "<gateway-key-from-owner>",
        "CAPABILITYOS_PROVIDER_KEY": "<your-key-from-step-1>"
      }
    }
  }
}
```

## Step 4 — Restart your client and try it

Restart the MCP client, then ask, e.g.:
- *"List my CapabilityOS capabilities."*
- *"Invoke getCurrentWeather with latitude 28.6 longitude 77.2 and current temperature_2m."*
- *"Register this OpenAPI spec, then call one of its tools."*

## Tools you get
`list_capabilities` · `get_capability` · `register_capability` ·
`register_api_from_openapi` · `get_generation_status` · `invoke_capability`

Every invocation runs through CapabilityOS governance (auth → policy →
rate-limit → circuit-breaker → audit).

## Notes & limits (prototype stage)
- **Keys are secrets** — they live only in your MCP client config, never in the repo.
- **Shared catalog:** capabilities are currently visible to all registered
  developers (per-tenant isolation of list/invoke is on the roadmap).
- **Fair use:** each key is rate-limited server-side.
