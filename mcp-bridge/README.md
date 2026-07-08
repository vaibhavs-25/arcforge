# CapabilityOS MCP Bridge

A thin, dependency-free [MCP](https://modelcontextprotocol.io) server that lets **any
MCP-compatible agent** (Claude Code / Desktop, Cursor, custom clients) connect to a
deployed CapabilityOS control plane and use it as a governed tool surface.

The agent can **discover**, **create**, and **invoke** capabilities — and every
invocation flows through CapabilityOS's `auth → policy → rate-limit → circuit-breaker →
audit` pipeline, so governance decisions are surfaced back to the agent.

## Tools exposed

| Tool | What it does |
|---|---|
| `list_capabilities` | List registered capabilities (optional keyword search) |
| `get_capability` | Full detail for one capability (input schema, invocation method, risk) |
| `register_capability` | Register one capability directly (synchronous) |
| `register_api_from_openapi` | Register a whole API from an OpenAPI/Swagger spec via the generation pipeline |
| `get_generation_status` | Poll an async generation run |
| `invoke_capability` | Invoke a capability through the governed execution proxy |

## Configuration

Set three environment variables:

| Var | Meaning |
|---|---|
| `CAPABILITYOS_API_URL` | API base incl. stage, e.g. `https://xxxx.execute-api.us-east-1.amazonaws.com/v1` |
| `CAPABILITYOS_GATEWAY_KEY` | API Gateway usage-plan key (`X-Api-Key`) |
| `CAPABILITYOS_PROVIDER_KEY` | CapabilityOS provider key (`Authorization: ApiKey …`) — seed one via `GET /v1/health?seed=true` |

> **Never commit the keys.** They live only in your MCP client config, not in this repo.

## Register with Claude Code

Runs straight from npm — no clone, no file path:

```bash
claude mcp add capabilityos \
  -e CAPABILITYOS_API_URL="https://xxxx.execute-api.us-east-1.amazonaws.com/v1" \
  -e CAPABILITYOS_GATEWAY_KEY="<gateway-key>" \
  -e CAPABILITYOS_PROVIDER_KEY="<provider-key>" \
  -- npx -y capabilityos-mcp
```

Restart Claude Code, then just ask: *"list my CapabilityOS capabilities and invoke get_post_by_id with postId 5."*

## Requirements

Node.js ≥ 22 (uses the built-in `fetch`). `npx` fetches it automatically — no install step.
