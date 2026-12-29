# CompeteMesh — Static Site Bundle (`site/`)

This folder is a self-contained static **Open Agentic Website**. Deploy this directory directly as your web root (e.g., Cloudflare Pages build output directory `site`, build command empty).

## Published Endpoints

| File | Purpose |
| --- | --- |
| `/index.html` | English workspace UI + embedded 5-agent runtime (`#agent-app`). |
| `/agent-manifest.json` | Machine-readable manifest (`networks[0].name = "competemesh"`). |
| `/competemesh.network.json` | Resolved data-only 5-agent network graph (generated from `competemesh.hocon`). |
| `/links.json` | Published peer link map (`version: 1`). |
| `/bridge/action-bridge.html` | Cross-origin action bridge frame loaded by calling sites. |
| `/bridge/bridge-actions.js` | Shares 3 public read-only actions (`get_workspace_state`, `run_readiness_audit`, `recommend_model`) with `"*"`. |
| `/_headers` | Cloudflare Pages CORS headers (`Access-Control-Allow-Origin: *`) for public agent files. |

**Network URL after deployment**: `https://<your-domain>/competemesh`

## Important Rules

- Do **not** edit `runtime/`, `competemesh.network.json`, `agent-mcp.json`, `.well-known/*`, `bridge/action-bridge.html`, or `bridge/agent-manifest.json` by hand.
- Edit `competemesh.hocon` or `agent-manifest.json`, then rebuild with `agentic-web/skills/agentify-website/scripts/build_network.mjs`.
- `vendor/byok-smart-router/` is synced byte-for-byte from `../tools/byok-smart-router/src/` and verified by `tests/competemesh.test.mjs`.
- All preloaded workspace data is **Sample / Demo Data**. Zero API keys are stored in any file in this directory.
