# BYOK Smart Model Router

A zero-dependency ES Module library for **browser-side Bring-Your-Own-Key (BYOK) model selection** in Open Agentic Websites. Works natively in modern browsers and Node.js 22+.

Built during the **Open Agentic Web Challenge** to bring transparent, quota-aware, zero-impersonation model routing to static client-side agent sites. Inspired by the local Python routing design in `multi-ai-dispatcher`.

## Core Principles

1. **Honest live availability**: A model is marked `available: true` only when the visitor actually supplies a non-empty key for its provider or when a local Ollama tag is detected. Unconfigured models remain in the pool purely to surface actionable `upgradeHints`.
2. **Zero-LLM task profiling**: Task categorization (`reasoning`, `structured_json`, `coding`, `writing`, `long_context`, `vision`, `fast_triage`) and complexity (`light`, `medium`, `heavy`) are computed deterministically with zero extra token spend.
3. **Transparent capability × cost scoring**:
   - Capability score: `cap = Σ capabilities[k] * weights[k]` (0–10).
   - `free_first` (default): `rank = cap * 2.0 - costTier * penaltyMul`, where `penaltyMul` is `3.0` (light), `1.8` (medium), or `1.1` (heavy) — keeping routine work on free/local tiers while escalating heavy reasoning to stronger models when configured.
   - `quality_first`: `rank = cap * 2.5 - costTier * 0.3`.
   - `local_only`: keeps only `costTier === 0` models, `rank = cap * 2.0`.
   - Tie-breaker: `(rankScore, capabilityScore, -costTier)` descending.
4. **Zero impersonation**: If `forceModel` names an unknown or unconfigured model, `recommendModel` returns `selected: null` with a clear error and setup hint. It never silently substitutes another model.
5. **Header-only keys & honest estimates**:
   - OpenAI-compatible endpoints receive `Authorization: Bearer <key>`.
   - Gemini receives `x-goog-api-key: <key>` as a request header (never in the URL query string).
   - Estimated USD costs are explicitly tagged `pricingBasis: "public-reference-estimate"` and execution results return actual provider `usage` and measured `durationMs`.

## Cost Tiers

| Tier | Label | Examples |
| --- | --- | --- |
| `0` | `Local Free` | Ollama models on `http://127.0.0.1:11434` |
| `1` | `Free Tier / Credits` | Hosted Otari (`alibaba/qwen3.8-flash`), OpenRouter `:free`, Gemini Flash free tier |
| `2` | `Budget API` | DeepSeek Chat / Reasoner, OpenRouter `openai/gpt-4.1-mini` |
| `3` | `Frontier API` | OpenAI direct, custom OpenAI-compatible endpoints |

## Usage

```js
import { recommendModel, executeWithRouter } from "./src/index.js";

const config = {
  keys: {
    openrouter: "",
    deepseek: "sk-...", // Visitor's own key, stored locally in browser
    otari: "",
    gemini: "",
    openai: "",
  },
  ollamaModels: ["qwen2.5-coder:7b"],
};

const rec = recommendModel({
  config,
  task: "Perform deep reasoning on an algorithm proof and architecture trade-offs",
  preference: "free_first",
});

console.log(rec.selected.id);       // "deepseek:deepseek-reasoner"
console.log(rec.reason);            // Human-readable explanation
console.log(rec.estimatedCost);     // Tagged "public-reference-estimate"
console.log(rec.alternatives);      // Runner-up candidates
console.log(rec.upgradeHints);      // Unconfigured models scoring >= +1.5 higher
```

## Browser CORS Notes

- **OpenAI, OpenRouter, Otari, DeepSeek, Gemini**: Direct browser `fetch` sends keys only in request headers. Some providers may restrict origins or specific models from browser CORS; check your provider dashboard if a preflight fails.
- **Local Ollama**: By default Ollama allows `http://localhost:*` and `http://127.0.0.1:*`. To call from another origin, set `OLLAMA_ORIGINS` explicitly to that origin (avoid `*`).

## Test

```sh
npm test
# or
node --test "tests/*.test.mjs"
```

## License

MIT
