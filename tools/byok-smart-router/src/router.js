// Core BYOK Smart Model Router logic.
// Zero LLM calls for routing; strict honest availability & zero-impersonation guarantees.

import {
  CATEGORY_LABELS,
  COMPLEXITY_LABELS,
  DEFAULT_CLOUD_MODELS,
  PRICING_DISCLAIMER,
  ROLE_PROFILE_DEFAULTS,
  profileOllamaModel,
} from "./catalog.js";

const CODE_EXTENSIONS = new Set([
  ".js", ".mjs", ".ts", ".tsx", ".jsx", ".py", ".go", ".rs", ".java", ".cpp", ".sql", ".css", ".html",
]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const DOC_EXTENSIONS = new Set([".pdf", ".md", ".txt", ".docx"]);

function extensionOf(fileName) {
  const clean = String(fileName || "").trim().toLowerCase();
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot) : "";
}

function round(num, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(num * factor) / factor;
}

/**
 * Deterministically infer task capability category, complexity, and weights.
 *
 * @param {object} input
 * @param {string} input.task
 * @param {boolean} [input.hasImages=false]
 * @param {string[]} [input.fileNames=[]]
 * @param {string} [input.roleHint=""]
 * @returns {{ category: string, categoryLabel: string, complexity: string, weights: Record<string, number> }}
 */
export function inferTaskProfile({
  task = "",
  hasImages = false,
  fileNames = [],
  roleHint = "",
} = {}) {
  const text = String(task || "");
  const low = text.toLowerCase();
  const exts = new Set(fileNames.map(extensionOf).filter(Boolean));
  const imageAttached = hasImages || [...exts].some((e) => IMAGE_EXTENSIONS.has(e));

  if (roleHint && Object.hasOwn(ROLE_PROFILE_DEFAULTS, roleHint) && !imageAttached) {
    const preset = ROLE_PROFILE_DEFAULTS[roleHint];
    const heavy = text.length > 260 || /(proof|architecture|deep|complex|trade-?off|audit)/.test(low);
    const complexity = heavy ? "heavy" : preset.complexity;
    return {
      category: preset.category,
      categoryLabel: CATEGORY_LABELS[preset.category] || preset.category,
      complexity,
      weights: { ...preset.weights },
    };
  }

  let category = "fast_triage";
  let complexity = "light";
  let weights = { fast_triage: 0.7, writing: 0.3 };

  if (imageAttached || /\b(screenshot|image|diagram|ocr|vision|look at this photo)\b/.test(low)) {
    category = "vision";
    complexity = text.length > 140 || /(architect|error|debug|analyz)/.test(low) ? "medium" : "light";
    weights = { vision: 0.85, fast_triage: 0.15 };
  } else if (/\b(proof|theorem|algorithm|deep reasoning|architecture|trade-?off|multi-step|deduce)\b/.test(low)) {
    category = "reasoning";
    complexity = "heavy";
    weights = { reasoning: 0.75, coding: 0.15, long_context: 0.1 };
  } else if (/\b(json|schema|manifest|structured|yaml|table|extract fields|checklist)\b/.test(low)) {
    category = "structured_json";
    complexity = text.length > 160 ? "medium" : "light";
    weights = { structured_json: 0.7, reasoning: 0.2, fast_triage: 0.1 };
  } else if (
    /\b(code|bug|debug|refactor|function|script|python|javascript|typescript|api|html|css|sql)\b/.test(low) ||
    [...exts].some((e) => CODE_EXTENSIONS.has(e))
  ) {
    category = "coding";
    complexity = text.length > 160 || /(refactor|architecture|concurrency|security|optimiz)/.test(low) ? "heavy" : "medium";
    weights = { coding: 0.75, reasoning: 0.25 };
  } else if (
    /\b(long document|paper|rubric|brief|pdf|transcript|specification|spec)\b/.test(low) ||
    [...exts].some((e) => DOC_EXTENSIONS.has(e))
  ) {
    category = "long_context";
    complexity = text.length > 220 || [...exts].includes(".pdf") ? "heavy" : "medium";
    weights = { long_context: 0.65, reasoning: 0.2, writing: 0.15 };
  } else if (/\b(pitch|essay|rewrite|polish|draft|summary|summarize|copy|q&a|coach)\b/.test(low)) {
    category = "writing";
    complexity = text.length > 140 ? "medium" : "light";
    weights = { writing: 0.75, fast_triage: 0.25 };
  }

  return {
    category,
    categoryLabel: CATEGORY_LABELS[category] || category,
    complexity: COMPLEXITY_LABELS[complexity] || complexity,
    weights,
  };
}

/**
 * Build an honest live model pool reflecting only real configured keys and local Ollama tags.
 *
 * @param {object} [config={}]
 * @returns {Array<object>}
 */
export function buildLiveModelPool(config = {}) {
  const keys = config.keys || {};
  const ollamaUrl = String(config.ollamaBaseUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const ollamaModels = Array.isArray(config.ollamaModels) ? config.ollamaModels : [];
  const customModels = Array.isArray(config.customModels) ? config.customModels : [];
  const customEndpoint = config.customEndpoint || {};

  const pool = [];

  // 1. Detected local Ollama models (costTier = 0)
  const seenIds = new Set();
  for (const tag of ollamaModels) {
    const clean = String(tag || "").trim();
    if (!clean) continue;
    const profile = profileOllamaModel(clean, true, ollamaUrl);
    if (!seenIds.has(profile.id)) {
      seenIds.add(profile.id);
      pool.push(profile);
    }
  }

  // 2. Built-in cloud models (strictly honest availability)
  for (const item of DEFAULT_CLOUD_MODELS) {
    if (item.id === "openai_compat:custom") {
      const baseUrl = String(customEndpoint.baseUrl || "").trim();
      const model = String(customEndpoint.model || "").trim();
      const key = String(keys.openai_compat || "").trim();
      const available = Boolean(baseUrl && model && key);
      pool.push({
        ...item,
        name: model ? `Custom Endpoint · ${model}` : item.name,
        baseUrl,
        model,
        available,
        capabilities: { ...item.capabilities },
      });
      seenIds.add(item.id);
      continue;
    }

    const key = String(keys[item.provider] || "").trim();
    pool.push({
      ...item,
      available: Boolean(key),
      capabilities: { ...item.capabilities },
    });
    seenIds.add(item.id);
  }

  // 3. Optional caller-supplied custom model profiles
  for (const custom of customModels) {
    if (!custom || typeof custom !== "object" || !custom.id || seenIds.has(custom.id)) continue;
    seenIds.add(custom.id);
    pool.push({
      ...custom,
      available: Boolean(custom.available),
      capabilities: { ...(custom.capabilities || {}) },
    });
  }

  return pool;
}

/**
 * Compute an indicative USD cost estimate explicitly labeled as public-reference-estimate.
 *
 * @param {object} profile
 * @param {number} [inputTokens=1200]
 * @param {number} [outputTokens=600]
 */
export function estimateCostUsd(profile, inputTokens = 1200, outputTokens = 600) {
  if (!profile) return null;
  if (profile.costTier === 0 || (profile.refInputUsdPer1M === 0 && profile.refOutputUsdPer1M === 0)) {
    return {
      estimatedUsd: 0,
      inputTokens,
      outputTokens,
      pricingBasis: "public-reference-estimate",
      disclaimer: profile.costTier === 0
        ? "Runs locally on your hardware (zero API token charge)."
        : PRICING_DISCLAIMER,
    };
  }
  const inCost = (Math.max(0, inputTokens) / 1_000_000) * (profile.refInputUsdPer1M || 0);
  const outCost = (Math.max(0, outputTokens) / 1_000_000) * (profile.refOutputUsdPer1M || 0);
  return {
    estimatedUsd: Number((inCost + outCost).toFixed(6)),
    inputTokens,
    outputTokens,
    pricingBasis: "public-reference-estimate",
    disclaimer: PRICING_DISCLAIMER,
  };
}

function capabilityScoreFor(model, weights) {
  let score = 0;
  for (const [dim, weight] of Object.entries(weights)) {
    score += (Number(model.capabilities?.[dim]) || 0) * weight;
  }
  return score;
}

function rankScoreFor(cap, costTier, preference, complexity) {
  if (preference === "free_first") {
    const penaltyMul = { light: 3.0, medium: 1.8, heavy: 1.1 }[complexity] ?? 1.8;
    return round(cap * 2.0 - costTier * penaltyMul, 2);
  }
  if (preference === "quality_first") {
    return round(cap * 2.5 - costTier * 0.3, 2);
  }
  return round(cap * 2.0, 2);
}

/**
 * Recommend the best honestly available model using capability match and cost priority.
 *
 * @param {object} options
 * @returns {object} Recommendation with selected model, transparent reason, alternatives, and upgradeHints.
 */
export function recommendModel({
  config = {},
  task = "",
  hasImages = false,
  fileNames = [],
  roleHint = "",
  preference = "free_first",
  forceModel = "",
  estimatedInputTokens = 1200,
  estimatedOutputTokens = 600,
} = {}) {
  const validPref = ["free_first", "quality_first", "local_only"].includes(preference)
    ? preference
    : "free_first";
  const inferred = inferTaskProfile({ task, hasImages, fileNames, roleHint });
  const pool = buildLiveModelPool(config);

  const forced = String(forceModel || "").trim();
  if (forced) {
    const match = pool.find((m) => m.id === forced || m.model === forced);
    if (!match) {
      const availIds = pool.filter((m) => m.available).map((m) => m.id);
      return {
        taskCategory: inferred.category,
        taskCategoryLabel: inferred.categoryLabel,
        complexity: inferred.complexity,
        preference: validPref,
        selected: null,
        capabilityScore: 0,
        selectedScore: 0,
        estimatedCost: null,
        reason: `Requested model "${forced}" was not found. Currently available: ${availIds.length ? availIds.join(", ") : "none"}.`,
        alternatives: [],
        upgradeHints: [],
        error: `Model "${forced}" not found (zero-impersonation policy: refusing to substitute).`,
      };
    }
    if (!match.available) {
      return {
        taskCategory: inferred.category,
        taskCategoryLabel: inferred.categoryLabel,
        complexity: inferred.complexity,
        preference: validPref,
        selected: null,
        capabilityScore: 0,
        selectedScore: 0,
        estimatedCost: null,
        reason: `Requested model "${match.id}" is unavailable. ${match.setupHint || "Configure credentials or start local Ollama."}`,
        alternatives: [],
        upgradeHints: match.setupHint ? [`${match.name}: ${match.setupHint}`] : [],
        error: `Model "${match.id}" is unavailable (zero-impersonation policy: refusing to substitute).`,
      };
    }
    const cap = capabilityScoreFor(match, inferred.weights);
    return {
      taskCategory: inferred.category,
      taskCategoryLabel: inferred.categoryLabel,
      complexity: inferred.complexity,
      preference: validPref,
      selected: match,
      capabilityScore: round(cap, 1),
      selectedScore: 100,
      estimatedCost: estimateCostUsd(match, estimatedInputTokens, estimatedOutputTokens),
      reason: `Using explicitly forced model ${match.name} (${match.id} · ${match.costLabel}).`,
      alternatives: [],
      upgradeHints: [],
      error: "",
    };
  }

  const candidates = [];
  for (const model of pool) {
    if (!model.available) continue;
    if (validPref === "local_only" && model.costTier !== 0) continue;
    if ((Number(model.capabilities?.[inferred.category]) || 0) <= 0) continue;
    const cap = capabilityScoreFor(model, inferred.weights);
    const rank = rankScoreFor(cap, model.costTier, validPref, inferred.complexity);
    candidates.push({ rank, cap, model });
  }

  candidates.sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    if (b.cap !== a.cap) return b.cap - a.cap;
    return a.model.costTier - b.model.costTier;
  });

  if (!candidates.length) {
    const hints = pool
      .filter((m) => !m.available && (Number(m.capabilities?.[inferred.category]) || 0) > 0 && m.setupHint)
      .sort((a, b) => {
        const diff = capabilityScoreFor(b, inferred.weights) - capabilityScoreFor(a, inferred.weights);
        return diff !== 0 ? diff : a.costTier - b.costTier;
      })
      .slice(0, 2)
      .map((m) => `${m.name} (${round(capabilityScoreFor(m, inferred.weights), 1)}/10): ${m.setupHint}`);
    return {
      taskCategory: inferred.category,
      taskCategoryLabel: inferred.categoryLabel,
      complexity: inferred.complexity,
      preference: validPref,
      selected: null,
      capabilityScore: 0,
      selectedScore: 0,
      estimatedCost: null,
      reason: `Classified as "${inferred.categoryLabel}" (${inferred.complexity}), but no configured model matches strategy "${validPref}".`,
      alternatives: [],
      upgradeHints: hints,
      error: "No available model matches the current keys and routing strategy.",
    };
  }

  const best = candidates[0];
  const alternatives = candidates.slice(1, 4).map((item) => ({
    id: item.model.id,
    name: item.model.name,
    costTier: item.model.costTier,
    costLabel: item.model.costLabel,
    capabilityScore: round(item.cap, 1),
    rankScore: item.rank,
  }));

  const upgradeHints = pool
    .filter((m) => {
      if (m.available || !m.setupHint) return false;
      if ((Number(m.capabilities?.[inferred.category]) || 0) <= 0) return false;
      return capabilityScoreFor(m, inferred.weights) - best.cap >= 1.5;
    })
    .sort((a, b) => {
      const diff = capabilityScoreFor(b, inferred.weights) - capabilityScoreFor(a, inferred.weights);
      return diff !== 0 ? diff : a.costTier - b.costTier;
    })
    .slice(0, 2)
    .map((m) => {
      const mCap = round(capabilityScoreFor(m, inferred.weights), 1);
      return `Configure ${m.name} (${mCap}/10 vs current ${round(best.cap, 1)}/10): ${m.setupHint}`;
    });

  const est = estimateCostUsd(best.model, estimatedInputTokens, estimatedOutputTokens);
  const reason =
    `Classified as "${inferred.categoryLabel}" (${inferred.complexity}). ` +
    `Under "${validPref}", selected ${best.model.name} (${best.model.id}) — ` +
    `capability ${round(best.cap, 1)}/10, tier: ${best.model.costLabel}.`;

  return {
    taskCategory: inferred.category,
    taskCategoryLabel: inferred.categoryLabel,
    complexity: inferred.complexity,
    preference: validPref,
    selected: best.model,
    capabilityScore: round(best.cap, 1),
    selectedScore: best.rank,
    estimatedCost: est,
    reason,
    alternatives,
    upgradeHints,
    error: "",
  };
}

/**
 * Probe a local Ollama instance via GET /api/tags.
 *
 * @param {string} [baseUrl="http://127.0.0.1:11434"]
 * @param {typeof fetch} [fetchImpl=globalThis.fetch]
 */
export async function probeOllama(
  baseUrl = "http://127.0.0.1:11434",
  fetchImpl = globalThis.fetch,
) {
  const cleanUrl = String(baseUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  if (typeof fetchImpl !== "function") {
    return { running: false, models: [], error: "fetch API is unavailable in this environment." };
  }
  try {
    const resp = await fetchImpl(`${cleanUrl}/api/tags`, { method: "GET" });
    if (!resp.ok) {
      return { running: false, models: [], error: `Ollama returned HTTP ${resp.status}.` };
    }
    const data = await resp.json();
    const models = (data?.models || [])
      .map((item) => (item && typeof item.name === "string" ? item.name.trim() : ""))
      .filter(Boolean);
    return { running: true, models, error: "" };
  } catch (error) {
    return {
      running: false,
      models: [],
      error: `Could not reach ${cleanUrl} (${error?.message || "network/CORS error"}).`,
    };
  }
}

/**
 * Route a task and execute strictly against the selected model's real API endpoint.
 * Keys are sent exclusively in HTTP headers and never placed in URLs or returned payloads.
 */
export async function executeWithRouter({
  config = {},
  task = "",
  systemPrompt = "",
  hasImages = false,
  fileNames = [],
  roleHint = "",
  preference = "free_first",
  forceModel = "",
  fetchImpl = globalThis.fetch,
} = {}) {
  const recommendation = recommendModel({
    config,
    task,
    hasImages,
    fileNames,
    roleHint,
    preference,
    forceModel,
  });

  if (!recommendation.selected) {
    return {
      ok: false,
      selectedModel: null,
      selectionReason: recommendation.reason,
      recommendation,
      execution: {
        status: 0,
        response: "",
        usage: {},
        durationMs: 0,
        error: recommendation.error || recommendation.reason,
      },
    };
  }

  if (typeof fetchImpl !== "function") {
    return {
      ok: false,
      selectedModel: recommendation.selected,
      selectionReason: recommendation.reason,
      recommendation,
      execution: {
        status: 0,
        response: "",
        usage: {},
        durationMs: 0,
        error: "fetch API is unavailable in this environment.",
      },
    };
  }

  const sel = recommendation.selected;
  const keys = config.keys || {};
  const started = Date.now();
  const timeoutSignal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(30000)
      : undefined;
  const visionNote = hasImages
    ? "Note: executeWithRouter sends text prompts only; attach base64/image parts directly in your provider payload for vision calls."
    : "";

  try {
    if (sel.apiStyle === "ollama") {
      const messages = [];
      if (systemPrompt.trim()) messages.push({ role: "system", content: systemPrompt.trim() });
      messages.push({ role: "user", content: task });
      const resp = await fetchImpl(`${sel.baseUrl.replace(/\/+$/, "")}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: sel.model, messages, stream: false }),
        ...(timeoutSignal ? { signal: timeoutSignal } : {}),
      });
      const durationMs = Date.now() - started;
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          selectedModel: sel,
          selectionReason: recommendation.reason,
          recommendation,
          execution: {
            status: resp.status,
            response: "",
            usage: {},
            durationMs,
            error: data?.error || `Ollama returned HTTP ${resp.status}.`,
          },
        };
      }
      return {
        ok: true,
        selectedModel: sel,
        selectionReason: recommendation.reason,
        recommendation,
        execution: {
          status: resp.status,
          response: String(data?.message?.content || ""),
          usage: {
            promptTokens: data?.prompt_eval_count ?? 0,
            completionTokens: data?.eval_count ?? 0,
          },
          durationMs,
          error: "",
        },
      };
    }

    const apiKey = String(keys[sel.provider] || "").trim();
    if (!apiKey) {
      return {
        ok: false,
        selectedModel: sel,
        selectionReason: recommendation.reason,
        recommendation,
        execution: {
          status: 0,
          response: "",
          usage: {},
          durationMs: 0,
          error: `Missing API key for provider "${sel.provider}".`,
        },
      };
    }

    if (sel.apiStyle === "gemini") {
      const url = `${sel.baseUrl.replace(/\/+$/, "")}/models/${encodeURIComponent(sel.model)}:generateContent`;
      const payload = { contents: [{ role: "user", parts: [{ text: task }] }] };
      if (systemPrompt.trim()) {
        payload.systemInstruction = { parts: [{ text: systemPrompt.trim() }] };
      }
      const resp = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(payload),
        ...(timeoutSignal ? { signal: timeoutSignal } : {}),
      });
      const durationMs = Date.now() - started;
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          selectedModel: sel,
          selectionReason: recommendation.reason,
          recommendation,
          execution: {
            status: resp.status,
            response: "",
            usage: {},
            durationMs,
            error: data?.error?.message || `Gemini returned HTTP ${resp.status}.`,
          },
        };
      }
      const text = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "");
      return {
        ok: true,
        selectedModel: sel,
        selectionReason: recommendation.reason,
        recommendation,
        ...(visionNote ? { note: visionNote } : {}),
        execution: {
          status: resp.status,
          response: text,
          usage: data?.usageMetadata || {},
          durationMs,
          error: "",
        },
      };
    }

    // Standard OpenAI-compatible chat completions endpoint (with Otari EU region routing)
    let resolvedBaseUrl = sel.baseUrl.replace(/\/+$/, "");
    if (sel.provider === "otari" && apiKey.startsWith("otk_v1_eu_")) {
      resolvedBaseUrl = "https://eu.api.otari.ai/api/v1";
    }
    const url = `${resolvedBaseUrl}/chat/completions`;
    const messages = [];
    if (systemPrompt.trim()) messages.push({ role: "system", content: systemPrompt.trim() });
    messages.push({ role: "user", content: task });
    const resp = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: sel.model, messages }),
      ...(timeoutSignal ? { signal: timeoutSignal } : {}),
    });
    const durationMs = Date.now() - started;
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        ok: false,
        selectedModel: sel,
        selectionReason: recommendation.reason,
        recommendation,
        execution: {
          status: resp.status,
          response: "",
          usage: {},
          durationMs,
          error: data?.error?.message || `Provider returned HTTP ${resp.status}.`,
        },
      };
    }
    const text = String(data?.choices?.[0]?.message?.content || "");
    return {
      ok: true,
      selectedModel: sel,
      selectionReason: recommendation.reason,
      recommendation,
      ...(visionNote ? { note: visionNote } : {}),
      execution: {
        status: resp.status,
        response: text,
        usage: data?.usage || {},
        durationMs,
        error: "",
      },
    };
  } catch (error) {
    return {
      ok: false,
      selectedModel: sel,
      selectionReason: recommendation.reason,
      recommendation,
      execution: {
        status: 0,
        response: "",
        usage: {},
        durationMs: Date.now() - started,
        error: error?.message || "Network or CORS error during execution.",
      },
    };
  }
}
