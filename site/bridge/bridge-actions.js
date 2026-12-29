// Public read-only actions shared with other Open Agentic Websites via action bridge.
// Runs in a hidden frame on this origin with no page DOM; reads only public Sample / Demo Data.
import { CompeteMeshWorkspace } from "../js/workspace.js";
import { recommendModel } from "../vendor/byok-smart-router/index.js";

function createPublicWorkspace() {
  return new CompeteMeshWorkspace();
}

export function registerActions(actions) {
  actions.register({
    name: "get_workspace_state",
    description:
      "Read CompeteMesh's public Sample / Demo Data workspace state, deadlines, checklists, and known limitations.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        projectId: {
          type: "string",
          maxLength: 60,
          description: "Optional sample project id.",
        },
      },
    },
    execute: (args) => createPublicWorkspace().readState(args?.projectId || ""),
  });

  actions.register({
    name: "run_readiness_audit",
    description:
      "Run CompeteMesh's deterministic readiness and anti-exaggeration claim audit on public sample data and optional draft pitch text.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        projectId: {
          type: "string",
          maxLength: 60,
          description: "Optional sample project id.",
        },
        draftPitchText: {
          type: "string",
          maxLength: 4000,
          description: "Optional draft pitch text to scan for overstated claims.",
        },
      },
    },
    execute: (args) => createPublicWorkspace().runReadinessAudit(args || {}),
  });

  actions.register({
    name: "recommend_model",
    description:
      "Run CompeteMesh's deterministic BYOK Smart Model Router preview (no network call, no secrets). Cost figures are strictly labeled public-reference-estimate.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["task"],
      properties: {
        task: {
          type: "string",
          minLength: 3,
          maxLength: 1000,
          description: "Task description to classify and route.",
        },
        preference: {
          type: "string",
          enum: ["free_first", "quality_first", "local_only"],
          description: "Routing strategy; defaults to free_first.",
        },
        simulatedProviders: {
          type: "array",
          items: {
            type: "string",
            enum: ["otari", "deepseek", "gemini", "openai", "openrouter"],
          },
          description: "Optional provider IDs simulated as available for preview.",
        },
        ollamaModel: {
          type: "string",
          maxLength: 80,
          description: "Optional local Ollama tag.",
        },
      },
    },
    execute: (args = {}) => {
      const providers = Array.isArray(args.simulatedProviders) ? args.simulatedProviders : [];
      const keys = {};
      for (const p of providers) {
        if (typeof p === "string" && p.trim()) keys[p.trim()] = "simulated-preview";
      }
      const ollamaTag = String(args.ollamaModel || "").trim();
      const rec = recommendModel({
        config: {
          keys,
          ollamaModels: ollamaTag ? [ollamaTag] : [],
        },
        task: String(args.task || ""),
        preference: args.preference || "free_first",
      });
      return {
        ok: true,
        mode: "deterministic-byok-router",
        simulatedAvailability: true,
        pricingBasis: "public-reference-estimate",
        taskCategory: rec.taskCategory,
        taskCategoryLabel: rec.taskCategoryLabel,
        complexity: rec.complexity,
        preference: rec.preference,
        selected: rec.selected
          ? {
              id: rec.selected.id,
              name: rec.selected.name,
              provider: rec.selected.provider,
              costTier: rec.selected.costTier,
              costLabel: rec.selected.costLabel,
            }
          : null,
        capabilityScore: rec.capabilityScore,
        selectedScore: rec.selectedScore,
        estimatedCost: rec.estimatedCost,
        reason: rec.reason,
        alternatives: rec.alternatives,
        upgradeHints: rec.upgradeHints,
      };
    },
  });
}
