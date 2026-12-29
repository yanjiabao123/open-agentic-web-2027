// Registers CompeteMesh browser-local actions with the Open Agentic Web runtime.
// Only names listed in agent-manifest.json actions.agentTools become website_* tools.
import { App } from "./js/app.js";
import { PHASES } from "./js/data.js";

const PROJECT_ID_FIELD = {
  type: "string",
  maxLength: 60,
  description: "Optional project id from website_get_workspace_state. Defaults to the active project.",
};

const ISO_DATE_FIELD = {
  type: "string",
  format: "date",
  description: "ISO date formatted as YYYY-MM-DD.",
};

export function registerActions(actions) {
  actions.register({
    name: "get_workspace_state",
    description:
      "Read the current CompeteMesh workspace state: today's date, active project version, Sample / Demo Data notice, site limitations, projects, team roles, role gaps, RACI issues, milestone tasks, checklist materials, Q&A practice log, and sealed snapshots. Call this before any write or irreversible action.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        projectId: PROJECT_ID_FIELD,
      },
    },
    execute: (args) => App.page.readState(args?.projectId || ""),
  });

  actions.register({
    name: "analyze_brief",
    description:
      "Run a deterministic rule-based breakdown on competition brief text to estimate rubric weights, deliverables, and a reverse-scheduled phase plan. Does not change workspace state.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["briefText"],
      properties: {
        projectId: PROJECT_ID_FIELD,
        briefText: {
          type: "string",
          minLength: 15,
          maxLength: 4000,
          description: "Competition brief or rubric rules pasted by the visitor.",
        },
        deadline: ISO_DATE_FIELD,
      },
    },
    execute: (args) => App.page.analyzeBrief(args),
  });

  actions.register({
    name: "run_readiness_audit",
    description:
      "Run a deterministic 6-item deliverable precheck and optional anti-exaggeration claim audit on draft pitch text. Does not change workspace state.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        projectId: PROJECT_ID_FIELD,
        draftPitchText: {
          type: "string",
          maxLength: 4000,
          description: "Optional submission description or pitch draft to scan for overstated claims.",
        },
      },
    },
    execute: (args) => App.page.runReadinessAudit(args),
  });

  actions.register({
    name: "add_milestone_task",
    description:
      "Call it only when the visitor asks. Add a milestone task to the project board and increment the project version. Undoable on the board.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["phase", "title", "due"],
      properties: {
        projectId: PROJECT_ID_FIELD,
        phase: {
          type: "string",
          enum: [...PHASES],
          description: "Board phase column.",
        },
        title: {
          type: "string",
          minLength: 2,
          maxLength: 140,
          description: "Concise task title.",
        },
        owner: {
          type: "string",
          maxLength: 60,
          description: "Team member responsible for the task.",
        },
        due: ISO_DATE_FIELD,
        status: {
          type: "string",
          enum: ["todo", "doing", "done"],
          description: "Initial column status; defaults to todo.",
        },
      },
    },
    execute: (args) => App.page.addMilestoneTask(args),
  });

  actions.register({
    name: "update_task_status",
    description:
      "Call it only when the visitor asks. Update an existing milestone task's status (todo, doing, or done) and increment the project version.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["taskId", "status"],
      properties: {
        projectId: PROJECT_ID_FIELD,
        taskId: {
          type: "string",
          minLength: 1,
          maxLength: 40,
          description: "Task id from website_get_workspace_state.",
        },
        status: {
          type: "string",
          enum: ["todo", "doing", "done"],
          description: "New task status.",
        },
      },
    },
    execute: (args) => App.page.updateTaskStatus(args),
  });

  actions.register({
    name: "record_qa_practice",
    description:
      "Call it only when the visitor asks. Save a judge Q&A practice answer with deterministic rubric feedback to the project's Q&A log.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["dimension", "question", "answer"],
      properties: {
        projectId: PROJECT_ID_FIELD,
        dimension: {
          type: "string",
          minLength: 2,
          maxLength: 80,
          description: "Judging dimension, e.g., Technological Implementation.",
        },
        question: {
          type: "string",
          minLength: 4,
          maxLength: 300,
          description: "Judge question being practiced.",
        },
        answer: {
          type: "string",
          minLength: 10,
          maxLength: 2000,
          description: "Draft answer to score with deterministic evidence checks.",
        },
      },
    },
    execute: (args) => App.page.recordQaPractice(args),
  });

  actions.register({
    name: "seal_submission_pack",
    description:
      "Seal an immutable local readiness snapshot with a deterministic digest. First call website_get_workspace_state in this same turn to get the current version and pass it as expectedVersion. The browser asks the visitor to confirm before saving.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["label", "expectedVersion"],
      properties: {
        projectId: PROJECT_ID_FIELD,
        label: {
          type: "string",
          minLength: 2,
          maxLength: 100,
          description: "Snapshot label, e.g., Pre-submit check v1.",
        },
        expectedVersion: {
          type: "integer",
          minimum: 1,
          description: "Current project version from website_get_workspace_state in this turn.",
        },
        draftPitchText: {
          type: "string",
          maxLength: 4000,
          description: "Optional draft pitch description to include in the sealed readiness audit.",
        },
      },
    },
    execute: (args) => App.page.sealSubmissionPack(args),
  });

  actions.register({
    name: "reset_demo_workspace",
    description:
      "Reset all projects and sealed snapshots back to the initial Sample / Demo Data. First call website_get_workspace_state in this same turn to get the current version and pass it as expectedVersion. The browser asks the visitor to confirm before resetting.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["expectedVersion"],
      properties: {
        expectedVersion: {
          type: "integer",
          minimum: 1,
          description: "Current active project version from website_get_workspace_state in this turn.",
        },
      },
    },
    execute: (args) => App.page.resetDemoWorkspace(args),
  });

  actions.register({
    name: "recommend_model",
    description:
      "Run the deterministic zero-dependency BYOK Smart Model Router locally to recommend the best model and strategy for a task. Returns public-reference-estimate pricingBasis (never live billing) and makes no network calls.",
    effect: "read",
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
          description: "Optional list of provider IDs to simulate as configured for preview only.",
        },
        ollamaModel: {
          type: "string",
          maxLength: 80,
          description: "Optional local Ollama model tag to include as costTier 0.",
        },
      },
    },
    execute: (args) => App.page.recommendModelAction(args),
  });

  actions.register({
    name: "create_project",
    description:
      "Call it only when the visitor asks. Create a new custom competition project in the browser workspace and switch to it.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["name", "deadline"],
      properties: {
        name: {
          type: "string",
          minLength: 2,
          maxLength: 80,
          description: "Competition or project name.",
        },
        track: {
          type: "string",
          maxLength: 60,
          description: "Optional competition track or theme.",
        },
        deadline: ISO_DATE_FIELD,
        members: {
          type: "string",
          maxLength: 200,
          description: "Optional comma-separated team member names.",
        },
      },
    },
    execute: (args) => App.page.createProject(args),
  });

  actions.register({
    name: "apply_brief_plan",
    description:
      "Call it only when the visitor asks. Parse a competition brief (or use a default 4-dimension rubric) and import a reverse-scheduled 6-phase task plan straight onto the project board.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        projectId: PROJECT_ID_FIELD,
        briefText: {
          type: "string",
          maxLength: 4000,
          description: "Optional competition brief text to parse for rubric weights and deliverables.",
        },
        deadline: ISO_DATE_FIELD,
      },
    },
    execute: (args) => App.page.generateAndApplyPlan(args),
  });
}
