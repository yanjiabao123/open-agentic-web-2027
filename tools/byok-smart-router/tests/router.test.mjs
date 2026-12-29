import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLiveModelPool,
  executeWithRouter,
  profileOllamaModel,
  recommendModel,
} from "../src/index.js";

test("profileOllamaModel infers capabilities by model tag", () => {
  assert.equal(profileOllamaModel("qwen2.5-coder:7b").capabilities.coding, 9);
  assert.equal(profileOllamaModel("deepseek-r1:8b").capabilities.reasoning, 9);
  assert.equal(profileOllamaModel("qwen2.5vl:3b").capabilities.vision, 9);
  assert.equal(profileOllamaModel("bge-m3:latest").capabilities.coding, 0);
  assert.equal(profileOllamaModel("llama3.2:3b").capabilities.fast_triage, 8);
});

test("free_first picks local Ollama for light tasks and escalates heavy reasoning to DeepSeek", () => {
  const config = {
    keys: { deepseek: "sk-test-deepseek" },
    ollamaModels: ["llama3.2:3b"],
  };

  const lightRec = recommendModel({
    config,
    task: "Quick greeting triage",
    preference: "free_first",
  });
  assert.equal(lightRec.taskCategory, "fast_triage");
  assert.equal(lightRec.selected?.id, "ollama:llama3.2:3b");
  assert.equal(lightRec.selected?.costTier, 0);
  assert.equal(lightRec.estimatedCost?.estimatedUsd, 0);
  assert.equal(lightRec.estimatedCost?.pricingBasis, "public-reference-estimate");

  const heavyRec = recommendModel({
    config,
    task: "Provide a deep reasoning proof and complex multi-step architecture trade-off analysis",
    preference: "free_first",
  });
  assert.equal(heavyRec.taskCategory, "reasoning");
  assert.equal(heavyRec.complexity, "heavy");
  assert.equal(heavyRec.selected?.id, "deepseek:deepseek-reasoner");
});

test("missing keys stay unavailable and produce honest upgradeHints", () => {
  const config = {
    keys: {},
    ollamaModels: ["qwen2.5vl:3b"],
  };
  const pool = buildLiveModelPool(config);
  const ds = pool.find((m) => m.id === "deepseek:deepseek-reasoner");
  assert.equal(ds.available, false);

  const rec = recommendModel({
    config,
    task: "Provide a deep reasoning proof for this algorithm architecture",
    preference: "free_first",
  });
  assert.equal(rec.selected?.id, "ollama:qwen2.5vl:3b");
  assert.ok(rec.upgradeHints.some((hint) => hint.includes("deepseek-reasoner")));
});

test("local_only filters out cloud providers", () => {
  const config = {
    keys: { deepseek: "sk-test-ds", openai: "sk-test-oa" },
    ollamaModels: ["qwen2.5-coder:7b"],
  };
  const rec = recommendModel({
    config,
    task: "Debug this JavaScript function",
    preference: "local_only",
  });
  assert.equal(rec.selected?.id, "ollama:qwen2.5-coder:7b");

  const noLocal = recommendModel({
    config: { keys: { deepseek: "sk-test-ds" }, ollamaModels: [] },
    task: "Debug this JavaScript function",
    preference: "local_only",
  });
  assert.equal(noLocal.selected, null);
  assert.ok(noLocal.error.includes("No available model"));
});

test("forceModel obeys zero-impersonation when unavailable or unknown", () => {
  const config = {
    keys: {},
    ollamaModels: ["llama3.2:3b"],
  };

  const unavail = recommendModel({
    config,
    task: "Write code",
    forceModel: "deepseek:deepseek-reasoner",
  });
  assert.equal(unavail.selected, null);
  assert.ok(unavail.error.includes("zero-impersonation"));

  const unknown = recommendModel({
    config,
    task: "Write code",
    forceModel: "ghost:model-9000",
  });
  assert.equal(unknown.selected, null);
  assert.ok(unknown.error.includes("not found"));
});

test("executeWithRouter sends keys exclusively in HTTP headers for OpenAI-compat and Gemini", async () => {
  const seen = [];
  const fakeFetch = async (url, init) => {
    seen.push({ url, headers: init.headers, body: init.body });
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "GEMINI_OK" }] } }],
          usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 4 },
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "OPENAI_COMPAT_OK" } }],
        usage: { prompt_tokens: 9, completion_tokens: 5 },
      }),
    };
  };

  const dsKey = "sk-secret-ds-token-123";
  const resDs = await executeWithRouter({
    config: { keys: { deepseek: dsKey } },
    task: "Write a clean Python function",
    forceModel: "deepseek:deepseek-chat",
    fetchImpl: fakeFetch,
  });
  assert.equal(resDs.ok, true);
  assert.equal(resDs.execution.response, "OPENAI_COMPAT_OK");
  assert.deepEqual(resDs.execution.usage, { prompt_tokens: 9, completion_tokens: 5 });
  assert.ok(!String(seen[0].url).includes(dsKey));
  assert.equal(seen[0].headers.Authorization, `Bearer ${dsKey}`);

  const gemKey = "AIzaSecretGeminiKey456";
  const resGem = await executeWithRouter({
    config: { keys: { gemini: gemKey } },
    task: "Inspect this screenshot",
    hasImages: true,
    forceModel: "gemini:gemini-2.5-flash",
    fetchImpl: fakeFetch,
  });
  assert.equal(resGem.ok, true);
  assert.equal(resGem.execution.response, "GEMINI_OK");
  assert.deepEqual(resGem.execution.usage, { promptTokenCount: 11, candidatesTokenCount: 4 });
  assert.ok(resGem.note?.includes("text prompts only"));
  assert.ok(!String(seen[1].url).includes(gemKey));
  assert.equal(seen[1].headers["x-goog-api-key"], gemKey);
});

test("catalog keeps identical gpt-4.1-mini scoring across OpenAI and OpenRouter and routes Otari EU keys", async () => {
  const pool = buildLiveModelPool({ keys: { openai: "test", openrouter: "test", otari: "test" } });
  const direct = pool.find((m) => m.id === "openai:gpt-4.1-mini");
  const viaOr = pool.find((m) => m.id === "openrouter:openai/gpt-4.1-mini");
  assert.equal(direct.costTier, viaOr.costTier);
  assert.deepEqual(direct.capabilities, viaOr.capabilities);

  let calledUrl = "";
  const euKey = "otk_v1_eu_test_key_000";
  const res = await executeWithRouter({
    config: { keys: { otari: euKey } },
    task: "Quick summary",
    forceModel: "otari:alibaba/qwen3.8-flash",
    fetchImpl: async (url) => {
      calledUrl = String(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: "EU_OK" } }] }),
      };
    },
  });
  assert.equal(res.ok, true);
  assert.equal(calledUrl, "https://eu.api.otari.ai/api/v1/chat/completions");
});
