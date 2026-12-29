# CompeteMesh v3.0 — Editorial Studio

**CompeteMesh** is an English **Open Agentic Website** for hackathon and student competition teams, built for the **Open Agentic Web Challenge (Cognizant AI Lab)**. Designed as a warm, spacious editorial studio (ivory canvas, deep pine green, serif typography, dark Privacy & Agent Boundary anchor card), it runs completely in the visitor's browser with zero backend, **`.ics` calendar export**, **team JSON export/import**, **Web Crypto SHA-256 tamper-verifiable receipts**, a **5-step Zero-Key Recorded Walkthrough**, visitor-owned BYOK inference, **11 local `website_*` site actions**, **3 read-only cross-origin bridge actions**, and a standalone open-source **BYOK Smart Model Router** package.

> **Honest Origin & Data Disclosure**
> - All preloaded projects, team members, tasks, rubric self-scores, and readiness snapshots are synthetic **Sample / Demo Data** stored only in browser memory or `localStorage`.
> - CompeteMesh upgrades an earlier single-file Chinese rule-engine prototype (**Saiyou** / 赛友), which was submitted to the 9th Chuanzhi Cup and is currently under review with **no awards, no real users, and no revenue**.
> - Token cost figures shown by `byok-smart-model-router` are strictly labeled `public-reference-estimate` (never live provider billing).

---

## What's Inside

| Path | Purpose |
| --- | --- |
| [`site/`](./site/) | Self-contained static Open Agentic Website (`agent-manifest.json`, `competemesh.hocon`, `competemesh.network.json`, unmodified official browser `runtime/`, `site-actions.js`, `bridge/`, `_headers`, UI). |
| [`tools/byok-smart-router/`](./tools/byok-smart-router/) | Standalone zero-dependency ESM package for transparent, quota-aware, zero-impersonation BYOK model selection (`npm test` runs 6 unit tests). |

---

## Multi-Agent Network (`competemesh`)

Defined in [`site/competemesh.hocon`](./site/competemesh.hocon) and compiled to [`site/competemesh.network.json`](./site/competemesh.network.json) using the official `build_network.mjs` script:

- **`competemesh_coordinator`** (`front_man`) — routes workspace summaries via `website_get_workspace_state`, recommends BYOK models via `website_recommend_model` (`public-reference-estimate`), delegates to the 4 specialists, and calls 2 verified peer networks after visitor consent.
- **`rule_breakdown_agent`** — parses pasted briefs into weighted rubric criteria, deliverables, and reverse-scheduled phase plans (`website_analyze_brief`).
- **`milestone_planner_agent`** — creates custom competition projects (`website_create_project`), imports reverse-scheduled 6-phase plans (`website_apply_brief_plan`), adds tasks, and updates task statuses on the 3×2 board (`website_add_milestone_task`, `website_update_task_status`, all run only when asked).
- **`readiness_auditor_agent`** — runs the 6-item deliverable precheck and anti-exaggeration pitch claim audit (`website_run_readiness_audit`), seals immutable local snapshots (`website_seal_submission_pack`), and resets demo data (`website_reset_demo_workspace`). Both irreversible actions enforce `expectedVersion` checks and custom browser `<dialog>` confirmation gates.
- **`pitch_coach_agent`** — logs judge Q&A practice answers with deterministic feedback on evidence and honest scope boundaries (`website_record_qa_practice`).

### Shared Cross-Origin Bridge (`site/bridge/bridge-actions.js`)

Other Open Agentic Websites can call CompeteMesh's network at `<origin>/competemesh`. The bridge shares **3 read-only public actions** (`callerOrigins: ["*"]`):
- `get_workspace_state`
- `run_readiness_audit`
- `recommend_model`

No write or irreversible actions are exposed cross-origin.

---

## Linked Sites (Cross-Site Peer Interop)

CompeteMesh keeps `peer_policy.mode: "closed"` and only allows the 2 verified HTTPS origins listed in [`site/agent-manifest.json`](./site/agent-manifest.json) under `allowed_peers`:

| Partner | Network URL | Purpose |
| --- | --- | --- |
| **Deadline Desk** | `https://deadline-desk-agent.pages.dev/deadline_desk` | Live board of open hackathons and prize contests (read-only peer bridge; note its `board_lookup` agent calls same-origin `/api/mcp` without a second card). |
| **Pricing Beacon** | `https://pricing-beacon-hub.github.io/pricing_beacon` | Public AI model rate-card and OpenRouter pricing lookup (read-only peer bridge; asks before calling external MCP). |

**Consent & Privacy**:
- Before contacting a partner, the runtime shows a **Consent Card** naming the partner label, host, and the first **140 characters** of the request (the partner receives the full request, so prompts instruct agents to keep it under 140 chars and never include names, emails, phone numbers, or codes).
- Selecting **Always allow** skips the card for that host only until the page is reloaded.
- Partner networks run in the visitor's own browser using the visitor's own LLM key and router — **the API key is never sent to peer sites**.
- Because a partner call runs a multi-step agent loop inside the browser, its actual token cost exceeds the card's request-only token estimate.

---

## Community Tool: `tools/byok-smart-router`

Extracted during this build so any static Open Agentic Website can offer transparent, honest BYOK routing without a server:
- Zero runtime dependencies (plain ESM for modern browsers and Node 22+).
- Live honest availability (unconfigured providers stay `available: false` and surface `upgradeHints`).
- Zero-LLM task classification across 7 capability dimensions (`reasoning`, `structured_json`, `coding`, `writing`, `long_context`, `vision`, `fast_triage`).
- Dynamic complexity penalty under `free_first` keeps lightweight work on free/local tiers while escalating heavy reasoning when a stronger key is configured.
- Strict zero-impersonation for `forceModel` and header-only key authentication (`Authorization: Bearer` or `x-goog-api-key`, never in query strings).

See [`tools/byok-smart-router/README.md`](./tools/byok-smart-router/README.md) for usage examples.

---

## Local Run & Verification

Requires **Node.js 22+** (zero npm install needed).

```sh
# 1. Run standalone router unit tests
node --test "tools/byok-smart-router/tests/*.test.mjs"

# 2. Run CompeteMesh site integration tests (uses real browser runtime + scripted model)
node --test "site/tests/*.test.mjs"

# 3. Serve site/ locally with CORS headers (using agentic-web's serve_site.mjs)
node <agentic-web>/skills/agentify-website/scripts/serve_site.mjs site --port 8080

# 4. Run the official Stage 1 conformance check
node <agentic-web>/conformance/check_site.mjs http://127.0.0.1:8080/ --local-site --scripted-only
```

Latest verified local results (2026-12-29, v3.0):
- `tools/byok-smart-router`: **7/7 PASS**
- `site/tests/competemesh.test.mjs`: **12/12 PASS** (coordinator call size: 10,694 / 16,000 chars)
- `build_network.mjs --check`: exit **0**, zero errors, zero warnings
- `conformance/check_site.mjs --local-site --scripted-only` (Chrome 159): **`Result: PASS`** (`N8` 15 refs, `N9`, `N10` with 11 actions, `P1`, `P3`, `P4`, `P5`, `P6` passed; expected `WARN` on `S2` for localhost HTTP; `P2` skipped under `--scripted-only`)

---

## Static Hosting

Deploy `site/` as the build output directory on **Cloudflare Pages** (no build command required). [`site/_headers`](./site/_headers) sends `Access-Control-Allow-Origin: *` for:
- `/agent-manifest.json`
- `/*.network.json`
- `/links.json`
- `/agent-mcp.json`
- `/.well-known/*`
- `/bridge/agent-manifest.json` and `/bridge/action-bridge.html`

See [`site/README.md`](./site/README.md) for deployment details. Live deployment: https://competemesh.pages.dev/

## License

[MIT](./LICENSE)
