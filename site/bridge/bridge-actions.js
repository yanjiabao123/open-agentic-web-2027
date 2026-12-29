// Public read-only actions shared with other Open Agentic Websites via action bridge.
// Runs in a hidden frame on this origin with no page DOM; reads only public Sample / Demo Data.
import { CompeteMeshWorkspace } from "../js/workspace.js";

function createPublicWorkspace() {
  return new CompeteMeshWorkspace({ today: "2026-12-29" });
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
}
