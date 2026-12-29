// Model catalog and capability profiling helpers for BYOK Smart Model Router.
// Zero external dependencies; works in modern browsers and Node.js 22+.

export const COST_TIERS = Object.freeze({
  0: "Local Free",
  1: "Free Tier / Credits",
  2: "Budget API",
  3: "Frontier API",
});

export const CATEGORY_LABELS = Object.freeze({
  reasoning: "Deep Reasoning / Architecture",
  structured_json: "Structured JSON / Schema Output",
  coding: "Coding / Debugging",
  writing: "Writing / Pitch / Polish",
  long_context: "Long Context / Document Breakdown",
  vision: "Vision / Screenshot Analysis",
  fast_triage: "Fast Triage / Lightweight Chat",
});

export const COMPLEXITY_LABELS = Object.freeze({
  light: "light",
  medium: "medium",
  heavy: "heavy",
});

export const ROLE_PROFILE_DEFAULTS = Object.freeze({
  rule_breakdown: {
    category: "long_context",
    complexity: "medium",
    weights: { long_context: 0.55, structured_json: 0.25, reasoning: 0.2 },
  },
  milestone_planner: {
    category: "structured_json",
    complexity: "medium",
    weights: { structured_json: 0.65, reasoning: 0.2, fast_triage: 0.15 },
  },
  readiness_auditor: {
    category: "reasoning",
    complexity: "medium",
    weights: { reasoning: 0.55, structured_json: 0.25, writing: 0.2 },
  },
  pitch_coach: {
    category: "writing",
    complexity: "medium",
    weights: { writing: 0.65, reasoning: 0.2, fast_triage: 0.15 },
  },
});

export const PRICING_DISCLAIMER =
  "Public reference estimate only (not live provider billing). Always verify pricing on your provider dashboard.";

/**
 * Default cloud model profiles. Reference USD/1M token figures are indicative
 * public-reference-estimate values used strictly for transparent comparison.
 */
export const DEFAULT_CLOUD_MODELS = Object.freeze([
  {
    id: "otari:alibaba/qwen3.8-flash",
    name: "Otari · qwen3.8-flash",
    provider: "otari",
    model: "alibaba/qwen3.8-flash",
    baseUrl: "https://api.otari.ai/api/v1",
    apiStyle: "openai_compat",
    costTier: 1,
    costLabel: COST_TIERS[1],
    browserCors: true,
    refInputUsdPer1M: 0.1,
    refOutputUsdPer1M: 0.4,
    capabilities: {
      reasoning: 7,
      structured_json: 8,
      coding: 7,
      writing: 8,
      long_context: 8,
      vision: 0,
      fast_triage: 9,
    },
    strengths: "Open Agentic Web default gateway model; fast tool calls and low cost.",
    setupHint: "Add an Otari API key (otk_...) in BYOK settings to use https://api.otari.ai/api/v1.",
  },
  {
    id: "openrouter:google/gemma-4-31b-it:free",
    name: "OpenRouter · gemma-4-31b-it (free)",
    provider: "openrouter",
    model: "google/gemma-4-31b-it:free",
    baseUrl: "https://openrouter.ai/api/v1",
    apiStyle: "openai_compat",
    costTier: 1,
    costLabel: COST_TIERS[1],
    browserCors: true,
    refInputUsdPer1M: 0,
    refOutputUsdPer1M: 0,
    capabilities: {
      reasoning: 7,
      structured_json: 7,
      coding: 7,
      writing: 8,
      long_context: 7,
      vision: 0,
      fast_triage: 9,
    },
    strengths: "Free OpenRouter tier for light triage, drafting, and low-cost testing (rate limited).",
    setupHint: "Add an OpenRouter API key (sk-or-...) to enable browser-direct calls.",
  },
  {
    id: "openrouter:openai/gpt-4.1-mini",
    name: "OpenRouter · openai/gpt-4.1-mini",
    provider: "openrouter",
    model: "openai/gpt-4.1-mini",
    baseUrl: "https://openrouter.ai/api/v1",
    apiStyle: "openai_compat",
    costTier: 2,
    costLabel: COST_TIERS[2],
    browserCors: true,
    refInputUsdPer1M: 0.4,
    refOutputUsdPer1M: 1.6,
    capabilities: {
      reasoning: 9,
      structured_json: 9,
      coding: 9,
      writing: 9,
      long_context: 9,
      vision: 8,
      fast_triage: 9,
    },
    strengths: "Reliable structured JSON, tool calling, and multimodal vision over OpenRouter.",
    setupHint: "Add an OpenRouter API key (sk-or-...) to enable openai/gpt-4.1-mini.",
  },
  {
    id: "gemini:gemini-2.5-flash",
    name: "Gemini · gemini-2.5-flash",
    provider: "gemini",
    model: "gemini-2.5-flash",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    apiStyle: "gemini",
    costTier: 1,
    costLabel: COST_TIERS[1],
    browserCors: true,
    refInputUsdPer1M: 0.15,
    refOutputUsdPer1M: 0.6,
    capabilities: {
      reasoning: 8,
      structured_json: 8,
      coding: 8,
      writing: 8,
      long_context: 10,
      vision: 9,
      fast_triage: 9,
    },
    strengths: "Long-context brief analysis, vision inspection, and generous free/credit tier.",
    setupHint: "Add a Gemini API key (sent strictly in x-goog-api-key header, never in the URL).",
  },
  {
    id: "deepseek:deepseek-chat",
    name: "DeepSeek · deepseek-chat",
    provider: "deepseek",
    model: "deepseek-chat",
    baseUrl: "https://api.deepseek.com/v1",
    apiStyle: "openai_compat",
    costTier: 2,
    costLabel: COST_TIERS[2],
    browserCors: true,
    refInputUsdPer1M: 0.27,
    refOutputUsdPer1M: 1.1,
    capabilities: {
      reasoning: 8,
      structured_json: 9,
      coding: 9,
      writing: 8,
      long_context: 8,
      vision: 0,
      fast_triage: 9,
    },
    strengths: "Budget API strong at coding, structured extraction, and general drafting.",
    setupHint: "Add a DeepSeek API key to enable deepseek-chat.",
  },
  {
    id: "deepseek:deepseek-reasoner",
    name: "DeepSeek · deepseek-reasoner",
    provider: "deepseek",
    model: "deepseek-reasoner",
    baseUrl: "https://api.deepseek.com/v1",
    apiStyle: "openai_compat",
    costTier: 2,
    costLabel: COST_TIERS[2],
    browserCors: true,
    refInputUsdPer1M: 0.55,
    refOutputUsdPer1M: 2.19,
    capabilities: {
      reasoning: 10,
      structured_json: 8,
      coding: 9,
      writing: 7,
      long_context: 8,
      vision: 0,
      fast_triage: 6,
    },
    strengths: "Deep multi-step reasoning, proofs, and complex architecture trade-offs.",
    setupHint: "Add a DeepSeek API key to unlock automatic escalation for heavy reasoning.",
  },
  {
    id: "groq:openai/gpt-oss-120b",
    name: "Groq · gpt-oss-120b",
    provider: "groq",
    model: "openai/gpt-oss-120b",
    baseUrl: "https://api.groq.com/openai/v1",
    apiStyle: "openai_compat",
    costTier: 1,
    costLabel: COST_TIERS[1],
    browserCors: true,
    refInputUsdPer1M: 0.15,
    refOutputUsdPer1M: 0.6,
    capabilities: {
      reasoning: 8,
      structured_json: 8,
      coding: 8,
      writing: 8,
      long_context: 7,
      vision: 0,
      fast_triage: 10,
    },
    strengths: "Ultra-fast inference with generous free developer tier on Groq.",
    setupHint: "Add a Groq API key (gsk_...) to enable https://api.groq.com/openai/v1.",
  },
  {
    id: "openai:gpt-4.1-mini",
    name: "OpenAI · gpt-4.1-mini",
    provider: "openai",
    model: "gpt-4.1-mini",
    baseUrl: "https://api.openai.com/v1",
    apiStyle: "openai_compat",
    costTier: 2,
    costLabel: COST_TIERS[2],
    browserCors: true,
    refInputUsdPer1M: 0.4,
    refOutputUsdPer1M: 1.6,
    capabilities: {
      reasoning: 9,
      structured_json: 9,
      coding: 9,
      writing: 9,
      long_context: 9,
      vision: 8,
      fast_triage: 9,
    },
    strengths: "Direct OpenAI endpoint with strong tool calling and structured output reliability.",
    setupHint: "Add an OpenAI API key to call https://api.openai.com/v1 directly.",
  },
  {
    id: "openai:gpt-5.5",
    name: "OpenAI · gpt-5.5",
    provider: "openai",
    model: "gpt-5.5",
    baseUrl: "https://api.openai.com/v1",
    apiStyle: "openai_compat",
    costTier: 3,
    costLabel: COST_TIERS[3],
    browserCors: true,
    refInputUsdPer1M: 1.25,
    refOutputUsdPer1M: 10,
    capabilities: {
      reasoning: 10,
      structured_json: 10,
      coding: 10,
      writing: 9,
      long_context: 9,
      vision: 9,
      fast_triage: 8,
    },
    strengths: "Frontier reasoning, complex architecture, and tool calling directly on OpenAI.",
    setupHint: "Add an OpenAI API key with billing enabled to use gpt-5.5.",
  },
  {
    id: "openai_compat:custom",
    name: "Custom OpenAI-Compatible Endpoint",
    provider: "openai_compat",
    model: "",
    baseUrl: "",
    apiStyle: "openai_compat",
    costTier: 3,
    costLabel: COST_TIERS[3],
    browserCors: true,
    refInputUsdPer1M: 0.5,
    refOutputUsdPer1M: 1.5,
    capabilities: {
      reasoning: 8,
      structured_json: 8,
      coding: 8,
      writing: 8,
      long_context: 8,
      vision: 0,
      fast_triage: 8,
    },
    strengths: "Bring any CORS-enabled OpenAI-compatible router (LiteLLM, Groq, self-hosted Otari).",
    setupHint: "Configure custom base URL, model ID, and API key.",
  },
]);

/**
 * Automatically infer capability scores for a locally detected Ollama model tag.
 *
 * @param {string} name - Ollama tag such as "qwen2.5-coder:7b" or "deepseek-r1:8b".
 * @param {boolean} [available=true] - Whether the model is currently usable locally.
 * @param {string} [baseUrl="http://127.0.0.1:11434"] - Local Ollama base URL.
 * @returns {object} Normalized ModelProfile.
 */
export function profileOllamaModel(
  name,
  available = true,
  baseUrl = "http://127.0.0.1:11434",
) {
  const cleanName = String(name || "").trim();
  const low = cleanName.toLowerCase();
  const base = {
    id: `ollama:${cleanName}`,
    provider: "ollama",
    model: cleanName,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiStyle: "ollama",
    available: Boolean(available && cleanName),
    costTier: 0,
    costLabel: COST_TIERS[0],
    browserCors: true,
    refInputUsdPer1M: 0,
    refOutputUsdPer1M: 0,
    setupHint: "Run Ollama locally and allow this page origin via OLLAMA_ORIGINS if not on localhost.",
  };

  if (/(embed|bge|nomic|m3)/.test(low)) {
    return {
      ...base,
      name: `Ollama Local Embedding · ${cleanName}`,
      capabilities: {
        reasoning: 0,
        structured_json: 0,
        coding: 0,
        writing: 0,
        long_context: 0,
        vision: 0,
        fast_triage: 0,
      },
      strengths: "Local free embedding model (not intended for chat generation).",
    };
  }

  if (/(vl|vision|llava|minicpm-v)/.test(low)) {
    return {
      ...base,
      name: `Ollama Local Vision · ${cleanName}`,
      capabilities: {
        reasoning: 4,
        structured_json: 5,
        coding: 4,
        writing: 6,
        long_context: 5,
        vision: 9,
        fast_triage: 7,
      },
      strengths: "Local free screenshot understanding, OCR, and lightweight triage.",
    };
  }

  if (/(coder|code)/.test(low)) {
    return {
      ...base,
      name: `Ollama Local Coder · ${cleanName}`,
      capabilities: {
        reasoning: 7,
        structured_json: 8,
        coding: 9,
        writing: 5,
        long_context: 6,
        vision: 0,
        fast_triage: 7,
      },
      strengths: "Local free code generation, debugging, and structured JSON output.",
    };
  }

  if (/(r1|qwq|reason)/.test(low)) {
    return {
      ...base,
      name: `Ollama Local Reasoning · ${cleanName}`,
      capabilities: {
        reasoning: 9,
        structured_json: 7,
        coding: 7,
        writing: 6,
        long_context: 6,
        vision: 0,
        fast_triage: 6,
      },
      strengths: "Local free chain-of-thought reasoning and logic checks.",
    };
  }

  return {
    ...base,
    name: `Ollama Local · ${cleanName}`,
    capabilities: {
      reasoning: 6,
      structured_json: 6,
      coding: 6,
      writing: 7,
      long_context: 6,
      vision: 0,
      fast_triage: 8,
    },
    strengths: "Local free general chat, summaries, and lightweight triage.",
  };
}
