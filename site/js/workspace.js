// Pure client-side business logic for CompeteMesh.
// Shared identically by manual UI controls, local site-actions.js, and bridge-actions.js.
// Operations return { ok: false, reason } on invalid input without mutating state.

import {
  CLAIM_AUDIT_RULES,
  PHASES,
  PHASE_WEIGHTS,
  REQUIRED_ROLES,
  SITE_FACTS,
  buildInitialSampleState,
} from "./data.js";

const VALID_STATUSES = new Set(["todo", "doing", "done"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function deterministicHexDigest(text) {
  // Fast non-cryptographic 64-bit-style hex digest suitable synchronously in both browser & Node.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  const input = String(text || "");
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function isValidIsoDate(str) {
  const clean = String(str || "").trim();
  if (!ISO_DATE_RE.test(clean)) return false;
  const d = new Date(`${clean}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === clean;
}

function addDays(isoDate, deltaDays) {
  const safe = isValidIsoDate(isoDate) ? isoDate : new Date().toISOString().slice(0, 10);
  const d = new Date(`${safe}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function daysBetween(startIso, endIso) {
  const a = new Date(`${startIso}T00:00:00Z`).getTime();
  const b = new Date(`${endIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

function parseWeight(text, keyword, fallback) {
  const re = new RegExp(`(?:${keyword})[^\\d]{0,16}(\\d{1,3})\\s*%?`, "i");
  const match = re.exec(text);
  if (!match) return fallback;
  const val = Number.parseInt(match[1], 10);
  return val >= 5 && val <= 100 ? val : fallback;
}

export class CompeteMeshWorkspace {
  /**
   * @param {object} [options]
   * @param {string} [options.today=""] - Date anchor (YYYY-MM-DD); defaults to current UTC date.
   * @param {object} [options.initialState] - Optional hydrated state.
   * @param {() => void} [options.onChange] - Fired after valid state mutations.
   */
  constructor({ today = "", initialState = null, onChange = null } = {}) {
    this.today = isValidIsoDate(today) ? today : new Date().toISOString().slice(0, 10);
    this.state =
      initialState && Array.isArray(initialState.projects) && initialState.projects.length
        ? deepClone(initialState)
        : buildInitialSampleState(this.today);
    this.onChange = typeof onChange === "function" ? onChange : () => {};
    this.seq = 100;
    this._syncSeqFromState();
  }

  _syncSeqFromState() {
    let maxNum = 100;
    const scanId = (id) => {
      const m = /-(\d+)$/.exec(String(id || ""));
      if (m) {
        const n = Number.parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    };
    for (const p of this.state?.projects || []) {
      scanId(p?.id);
      for (const m of p?.members || []) scanId(m?.id);
      for (const t of p?.tasks || []) scanId(t?.id);
      for (const q of p?.qaLog || []) scanId(q?.id);
      for (const s of p?.sealedPacks || []) scanId(s?.id);
    }
    this.seq = maxNum;
  }

  _nextId(prefix) {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  _findProject(projectId) {
    const id = String(projectId || "").trim() || this.state.activeProjectId;
    return this.state.projects.find((p) => p.id === id) || null;
  }

  _roleGaps(project) {
    return REQUIRED_ROLES.map((req) => {
      const have = project.members.filter((m) => m.role === req.role).length;
      return { role: req.role, need: req.need, have, missing: Math.max(0, req.need - have) };
    }).filter((item) => item.missing > 0);
  }

  _raciIssues(project) {
    const issues = [];
    const accountCounts = {};
    for (const phase of PHASES) {
      const row = project.raci[phase] || {};
      const owners = Object.keys(row).filter((mid) => row[mid] === "A");
      if (!owners.length) {
        issues.push({ type: "no_owner", phase, detail: `${phase} has no Accountable (A) owner.` });
      }
      for (const mid of owners) {
        accountCounts[mid] = (accountCounts[mid] || 0) + 1;
      }
    }
    for (const [mid, count] of Object.entries(accountCounts)) {
      if (count >= 3) {
        const member = project.members.find((m) => m.id === mid);
        issues.push({
          type: "overloaded",
          member: member ? member.name : mid,
          detail: `${member ? member.name : mid} is Accountable (A) for ${count} phases.`,
        });
      }
    }
    return issues;
  }

  _summarizeProject(project) {
    const totalTasks = project.tasks.length;
    const doneTasks = project.tasks.filter((t) => t.status === "done").length;
    const overdueTasks = project.tasks.filter(
      (t) => t.status !== "done" && daysBetween(this.today, t.due) < 0,
    );
    const checkedMaterials = project.materials.filter((m) => m.checked).length;
    const materialsPct = project.materials.length
      ? Math.round((checkedMaterials / project.materials.length) * 100)
      : 0;
    const roleGaps = this._roleGaps(project);
    const raciIssues = this._raciIssues(project);
    const daysLeft = daysBetween(this.today, project.deadline);
    const riskLevel = overdueTasks.length > 0 ? "high" : roleGaps.length > 0 || materialsPct < 80 ? "medium" : "low";

    return {
      id: project.id,
      name: project.name,
      isSample: Boolean(project.isSample),
      track: project.track,
      deadline: project.deadline,
      daysLeft,
      version: project.version,
      riskLevel,
      taskProgress: { done: doneTasks, total: totalTasks, pct: totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0 },
      overdueTasks: deepClone(overdueTasks),
      materialsPct,
      roleGaps,
      raciIssues,
      members: deepClone(project.members),
      rubric: deepClone(project.rubric),
      tasks: deepClone(project.tasks),
      materials: deepClone(project.materials),
      raci: deepClone(project.raci),
      qaLog: deepClone(project.qaLog),
      sealedPacks: deepClone(project.sealedPacks),
    };
  }

  setActiveProject(projectId) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    this.state.activeProjectId = project.id;
    this.onChange();
    return { ok: true, activeProjectId: project.id };
  }

  readState(projectId = "") {
    const active = this._findProject(projectId) || this.state.projects[0];
    const summarized = this._summarizeProject(active);
    summarized.qaLog = summarized.qaLog.slice(0, 10).map((entry) => ({
      ...entry,
      answer: String(entry.answer || "").length > 240
        ? `${String(entry.answer).slice(0, 240)}…`
        : entry.answer,
    }));
    summarized.sealedPacks = summarized.sealedPacks.slice(0, 10);
    return {
      today: this.today,
      isSampleData: Boolean(active.isSample),
      activeProjectId: active.id,
      version: active.version,
      siteFacts: deepClone(SITE_FACTS),
      projects: this.state.projects.map((p) => ({
        id: p.id,
        name: p.name,
        isSample: Boolean(p.isSample),
        track: p.track,
        deadline: p.deadline,
        daysLeft: daysBetween(this.today, p.deadline),
        version: p.version,
        materialsPct: p.materials.length
          ? Math.round((p.materials.filter((m) => m.checked).length / p.materials.length) * 100)
          : 0,
      })),
      activeProject: summarized,
    };
  }

  createProject({ name = "", track = "", deadline = "", members = "" } = {}) {
    const cleanName = String(name || "").trim();
    if (cleanName.length < 2) {
      return { ok: false, reason: "Project name must be at least 2 characters." };
    }
    const cleanDeadline = String(deadline || "").trim();
    if (!isValidIsoDate(cleanDeadline)) {
      return { ok: false, reason: "Deadline must be a valid calendar date in YYYY-MM-DD format." };
    }
    const cleanTrack = String(track || "").trim() || "General Hackathon";
    const parsedNames = Array.isArray(members)
      ? members.map((n) => String(n || "").trim()).filter(Boolean)
      : String(members || "")
          .split(/[,;\n]+/)
          .map((n) => n.trim())
          .filter(Boolean);
    const memberNames = parsedNames.length ? parsedNames.slice(0, 8) : ["Owner"];
    const coreRoles = REQUIRED_ROLES.map((r) => r.role);
    const projectMembers = memberNames.map((memberName, idx) => ({
      id: this._nextId("m"),
      name: memberName,
      role: coreRoles[idx % coreRoles.length],
    }));

    const leadId = projectMembers[0].id;
    const raci = {};
    for (const phase of PHASES) {
      raci[phase] = { [leadId]: "A" };
    }

    const project = {
      id: this._nextId("proj"),
      name: cleanName,
      isSample: false,
      track: cleanTrack,
      deadline: cleanDeadline,
      version: 1,
      rubric: [
        { key: "tech", name: "Technological Implementation", weight: 25, selfScore: 50 },
        { key: "design", name: "Design & Product Flow", weight: 25, selfScore: 50 },
        { key: "impact", name: "Potential Impact & Open Tools", weight: 25, selfScore: 50 },
        { key: "idea", name: "Quality of the Idea", weight: 25, selfScore: 50 },
      ],
      members: projectMembers,
      raci,
      tasks: [],
      materials: [
        { key: "live_url", name: "Public demo URL or runnable build", checked: false, evidence: "" },
        { key: "docs", name: "Clear technical README & setup steps", checked: false, evidence: "" },
        { key: "repo", name: "Source repository & license", checked: false, evidence: "" },
        { key: "video", name: "Demo video (check time & language rules)", checked: false, evidence: "" },
        { key: "screenshots", name: "Key product screenshots or slides", checked: false, evidence: "" },
        { key: "disclosure", name: "Honest scope & prior-work disclosure", checked: false, evidence: "" },
      ],
      qaLog: [],
      sealedPacks: [],
      createdAt: this.today,
    };

    this.state.projects.push(project);
    this.state.activeProjectId = project.id;
    this.onChange();
    return { ok: true, project: this._summarizeProject(project), activeProjectId: project.id };
  }

  applyBriefPlan({ projectId = "", schedule = [], criteria = [], deliverables = [] } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    if (!Array.isArray(schedule) || !schedule.length) {
      return { ok: false, reason: "Run a brief breakdown first to generate a phase schedule." };
    }

    if (Array.isArray(criteria) && criteria.length) {
      const mapping = [
        { key: "tech", pattern: /tech/i },
        { key: "design", pattern: /design|ux/i },
        { key: "impact", pattern: /impact/i },
        { key: "idea", pattern: /idea|origin|innov/i },
      ];
      for (const crit of criteria) {
        const w = Number(crit?.weight);
        if (!Number.isFinite(w) || w < 1 || w > 100) continue;
        const mapEntry = mapping.find((m) => m.pattern.test(String(crit?.name || "")));
        if (!mapEntry) continue;
        const target = project.rubric.find((r) => r.key === mapEntry.key);
        if (target) target.weight = Math.round(w);
      }
    }

    const cleanDeliv = Array.isArray(deliverables)
      ? deliverables.map((d) => String(d || "").trim()).filter(Boolean)
      : [];
    const defaultOwner = project.members[0]?.name || "Unassigned";
    const tasksAdded = [];
    for (const step of schedule) {
      const phase = String(step?.phase || "").trim();
      let title = String(step?.output || "").trim();
      if (phase === "Build" && cleanDeliv.length) {
        title = `Build core deliverable: ${cleanDeliv[0]}`.slice(0, 120);
      } else if (phase === "Package" && cleanDeliv.length) {
        title = `Package: ${cleanDeliv.slice(0, 3).join(", ")}`.slice(0, 120);
      }
      const due = String(step?.suggestedDue || "").trim();
      if (!PHASES.includes(phase) || !title || !isValidIsoDate(due)) continue;
      const exists = project.tasks.some(
        (t) => t.phase === phase && t.title.toLowerCase() === title.toLowerCase(),
      );
      if (exists) continue;
      const task = {
        id: this._nextId("t"),
        phase,
        title,
        owner: defaultOwner,
        due,
        status: "todo",
      };
      project.tasks.push(task);
      tasksAdded.push(deepClone(task));
    }

    if (!tasksAdded.length) {
      return { ok: false, reason: "All suggested phase tasks already exist on this project board." };
    }
    project.version += 1;
    this.onChange();
    return {
      ok: true,
      addedCount: tasksAdded.length,
      tasksAdded,
      version: project.version,
      projectId: project.id,
    };
  }

  updateTaskDetails({ projectId = "", taskId = "", title = "", owner = "", due = "", phase = "" } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    const task = project.tasks.find((t) => t.id === taskId);
    if (!task) return { ok: false, reason: `Task "${taskId}" was not found in ${project.name}.` };
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) return { ok: false, reason: "Task title cannot be empty." };
    const cleanDue = String(due || "").trim();
    if (!isValidIsoDate(cleanDue)) {
      return { ok: false, reason: "Due date must be a valid calendar date in YYYY-MM-DD format." };
    }
    const cleanPhase = String(phase || "").trim();
    if (cleanPhase && !PHASES.includes(cleanPhase)) {
      return { ok: false, reason: `Invalid phase "${cleanPhase}". Choose one of: ${PHASES.join(", ")}.` };
    }
    task.title = cleanTitle;
    task.owner = String(owner || "").trim() || task.owner || "Unassigned";
    task.due = cleanDue;
    if (cleanPhase) task.phase = cleanPhase;
    project.version += 1;
    this.onChange();
    return { ok: true, task: deepClone(task), version: project.version, projectId: project.id };
  }

  restoreDeletedTask({ projectId = "", task = null } = {}) {
    const project = this._findProject(projectId);
    if (!project || !task || typeof task !== "object") {
      return { ok: false, reason: "Nothing to restore." };
    }
    if (!PHASES.includes(task.phase) || !isValidIsoDate(task.due) || !String(task.title || "").trim()) {
      return { ok: false, reason: "Saved task snapshot is invalid." };
    }
    if (project.tasks.some((t) => t.id === task.id)) {
      return { ok: false, reason: "Task is already on the board." };
    }
    project.tasks.push(deepClone(task));
    project.version += 1;
    this.onChange();
    return { ok: true, task: deepClone(task), version: project.version, projectId: project.id };
  }

  exportWorkspaceJson() {
    return {
      ok: true,
      filename: "competemesh-workspace.json",
      json: JSON.stringify(this.state, null, 2),
    };
  }

  exportCalendarIcs(projectId = "") {
    const project = this._findProject(projectId) || this.state.projects[0];
    if (!project) return { ok: false, reason: "No active project found." };

    const esc = (text) =>
      String(text || "")
        .replace(/\\/g, "\\\\")
        .replace(/;/g, "\\;")
        .replace(/,/g, "\\,")
        .replace(/\r?\n/g, "\\n");
    const compactDate = (iso) => String(iso).replace(/-/g, "");
    const nextDay = (iso) => compactDate(addDays(iso, 1));
    const dtStamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//CompeteMesh//Open Agentic Competition Workspace//EN",
      "CALSCALE:GREGORIAN",
      `X-WR-CALNAME:${esc(project.name)}`,
    ];

    let eventCount = 0;
    if (isValidIsoDate(project.deadline)) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:${esc(project.id)}-deadline@competemesh.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${compactDate(project.deadline)}`,
        `DTEND;VALUE=DATE:${nextDay(project.deadline)}`,
        `SUMMARY:${esc(`[DEADLINE] ${project.name}`)}`,
        `DESCRIPTION:${esc(`Final submission deadline (${project.track}). Exported locally from CompeteMesh.`)}`,
        "END:VEVENT",
      );
      eventCount += 1;
    }

    for (const task of project.tasks) {
      if (task.status === "done" || !isValidIsoDate(task.due)) continue;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${esc(project.id)}-${esc(task.id)}@competemesh.local`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${compactDate(task.due)}`,
        `DTEND;VALUE=DATE:${nextDay(task.due)}`,
        `SUMMARY:${esc(`[${task.phase}] ${task.title}`)}`,
        `DESCRIPTION:${esc(`Owner: ${task.owner} · Status: ${task.status} · Project: ${project.name}`)}`,
        "END:VEVENT",
      );
      eventCount += 1;
    }

    lines.push("END:VCALENDAR");
    return {
      ok: true,
      filename: `${project.id}-schedule.ics`,
      eventCount,
      ics: `${lines.join("\r\n")}\r\n`,
    };
  }

  importWorkspaceJson(rawJson) {
    let parsed;
    try {
      parsed = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
    } catch {
      return { ok: false, reason: "Invalid JSON file. Could not parse workspace export." };
    }
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.projects) || !parsed.projects.length) {
      return { ok: false, reason: "Workspace JSON must contain a non-empty projects array." };
    }
    const normalized = [];
    for (const p of parsed.projects) {
      if (!p || typeof p !== "object") {
        return { ok: false, reason: "Each project entry must be an object." };
      }
      const id = String(p.id || "").trim();
      const name = String(p.name || "").trim();
      const deadline = String(p.deadline || "").trim();
      if (!id || !name || !isValidIsoDate(deadline)) {
        return {
          ok: false,
          reason: "Each project in the JSON file needs a valid id, name, and calendar YYYY-MM-DD deadline.",
        };
      }
      const members = Array.isArray(p.members)
        ? p.members
            .filter((m) => m && typeof m === "object" && String(m.id || "").trim() && String(m.name || "").trim())
            .map((m) => ({
              id: String(m.id).trim(),
              name: String(m.name).trim(),
              role: String(m.role || "Contributor").trim(),
            }))
        : [];
      const tasks = Array.isArray(p.tasks)
        ? p.tasks
            .filter(
              (t) =>
                t &&
                typeof t === "object" &&
                String(t.id || "").trim() &&
                String(t.title || "").trim() &&
                PHASES.includes(t.phase) &&
                isValidIsoDate(t.due),
            )
            .map((t) => ({
              id: String(t.id).trim(),
              phase: t.phase,
              title: String(t.title).trim(),
              owner: String(t.owner || members[0]?.name || "Unassigned").trim(),
              due: String(t.due).trim(),
              status: VALID_STATUSES.has(t.status) ? t.status : "todo",
            }))
        : [];
      const materials = Array.isArray(p.materials)
        ? p.materials
            .filter((m) => m && typeof m === "object" && String(m.key || "").trim() && String(m.name || "").trim())
            .map((m) => ({
              key: String(m.key).trim(),
              name: String(m.name).trim(),
              checked: Boolean(m.checked),
              evidence: String(m.evidence || ""),
            }))
        : [];
      const rubric =
        Array.isArray(p.rubric) && p.rubric.length
          ? p.rubric
              .filter((r) => r && typeof r === "object" && String(r.key || "").trim())
              .map((r) => ({
                key: String(r.key).trim(),
                name: String(r.name || r.key).trim(),
                weight: Math.max(0, Math.min(100, Math.round(Number(r.weight) || 25))),
                selfScore: Math.max(0, Math.min(100, Math.round(Number(r.selfScore) || 50))),
              }))
          : [
              { key: "tech", name: "Technological Implementation", weight: 25, selfScore: 50 },
              { key: "design", name: "Design & Product Flow", weight: 25, selfScore: 50 },
              { key: "impact", name: "Potential Impact & Open Tools", weight: 25, selfScore: 50 },
              { key: "idea", name: "Quality of the Idea", weight: 25, selfScore: 50 },
            ];
      normalized.push({
        id,
        name,
        isSample: Boolean(p.isSample),
        track: String(p.track || "General Hackathon").trim(),
        deadline,
        version: Number.isInteger(p.version) && p.version >= 1 ? p.version : 1,
        rubric,
        members,
        raci: p.raci && typeof p.raci === "object" ? deepClone(p.raci) : {},
        tasks,
        materials,
        qaLog: Array.isArray(p.qaLog) ? p.qaLog.filter((q) => q && typeof q === "object").map(deepClone) : [],
        sealedPacks: Array.isArray(p.sealedPacks)
          ? p.sealedPacks.filter((s) => s && typeof s === "object").map(deepClone)
          : [],
        createdAt: isValidIsoDate(String(p.createdAt || "")) ? p.createdAt : this.today,
      });
    }
    if (!normalized.length) {
      return { ok: false, reason: "No valid projects found in the uploaded JSON file." };
    }
    const desiredActive = String(parsed.activeProjectId || "").trim();
    const activeProjectId = normalized.some((p) => p.id === desiredActive)
      ? desiredActive
      : normalized[0].id;
    this.state = {
      schemaVersion: 1,
      isSampleData: normalized.every((p) => p.isSample),
      activeProjectId,
      projects: normalized,
    };
    this._syncSeqFromState();
    this.onChange();
    return { ok: true, projectCount: normalized.length, activeProjectId };
  }

  deleteMilestoneTask({ projectId = "", taskId = "" } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    const idx = project.tasks.findIndex((t) => t.id === taskId);
    if (idx < 0) return { ok: false, reason: `Task "${taskId}" was not found in ${project.name}.` };
    const [removed] = project.tasks.splice(idx, 1);
    project.version += 1;
    this.onChange();
    return { ok: true, removedTask: deepClone(removed), version: project.version, projectId: project.id };
  }

  updateRubricScore({ projectId = "", key = "", selfScore } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    const item = project.rubric.find((r) => r.key === key);
    if (!item) return { ok: false, reason: `Rubric dimension "${key}" not found.` };
    const num = Number(selfScore);
    if (!Number.isFinite(num)) {
      return { ok: false, reason: "Rubric self-score must be a number between 0 and 100." };
    }
    item.selfScore = Math.max(0, Math.min(100, Math.round(num)));
    project.version += 1;
    this.onChange();
    return { ok: true, item: deepClone(item), version: project.version, projectId: project.id };
  }

  analyzeBrief({ projectId = "", briefText = "", deadline = "" } = {}) {
    const text = String(briefText || "").trim();
    if (text.length < 15) {
      return { ok: false, reason: "Please provide at least 15 characters of competition brief text." };
    }
    const project = this._findProject(projectId) || this.state.projects[0];
    const targetDeadline = ISO_DATE_RE.test(deadline) ? deadline : project.deadline;
    const span = Math.max(6, daysBetween(this.today, targetDeadline));

    const criteria = [
      { name: "Technological Implementation", weight: parseWeight(text, "tech(?:nical|nological)?", 25) },
      { name: "Design & UX", weight: parseWeight(text, "design|ux|usability", 25) },
      { name: "Potential Impact", weight: parseWeight(text, "impact|community|adoption", 25) },
      { name: "Quality of the Idea", weight: parseWeight(text, "idea|innovation|originality", 25) },
    ];

    const deliverables = [];
    if (/video|youtube|demo/i.test(text)) deliverables.push("Public YouTube demo video (<2 min, human voice narration)");
    if (/manifest|json|hocon|agentic/i.test(text)) deliverables.push("Public CORS-enabled agent-manifest.json and .network.json");
    if (/open[- ]source|github|mit|license/i.test(text)) deliverables.push("Public open-source repository with license");
    if (/byok|key|router/i.test(text)) deliverables.push("Visitor-controlled BYOK model configuration UI");
    if (/slide|deck|pitch|presentation/i.test(text)) deliverables.push("Pitch deck / presentation slides");
    if (/figma|mockup|wireframe|prototype|ui\s*\/?\s*ux/i.test(text)) deliverables.push("Interactive UI prototype or Figma wireframes");
    if (/dataset|notebook|model|accuracy|eval|benchmark|ml|machine learning/i.test(text)) deliverables.push("Reproducible dataset / evaluation notebook");
    if (/report|paper|pdf|documentation|write[- ]?up/i.test(text)) deliverables.push("Written technical report / documentation PDF");
    if (!deliverables.length) {
      deliverables.push("Working public demo URL", "Clear written project description", "Screenshots and verification checklist");
    }

    let elapsedRatio = 0;
    const schedule = PHASE_WEIGHTS.map((p) => {
      elapsedRatio += p.ratio;
      const offset = Math.min(span, Math.max(1, Math.round(span * elapsedRatio)));
      return {
        phase: p.name,
        suggestedDue: addDays(this.today, offset),
        output: p.output,
      };
    });

    return {
      ok: true,
      mode: "deterministic-rule-breakdown",
      projectId: project.id,
      deadline: targetDeadline,
      daysAvailable: span,
      criteria,
      deliverables,
      schedule,
      note: "Rule-based estimate from browser logic; confirm exact rubric weights against the official rules.",
    };
  }

  addMilestoneTask({ projectId = "", phase = "", title = "", owner = "", due = "", status = "todo" } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    if (!PHASES.includes(phase)) {
      return { ok: false, reason: `Invalid phase "${phase}". Choose one of: ${PHASES.join(", ")}.` };
    }
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) return { ok: false, reason: "Task title is required." };
    const cleanOwner = String(owner || "").trim() || (project.members[0]?.name || "Unassigned");
    if (!ISO_DATE_RE.test(String(due || "").trim())) {
      return { ok: false, reason: "Due date must use YYYY-MM-DD format." };
    }
    const cleanStatus = VALID_STATUSES.has(status) ? status : "todo";
    const task = {
      id: this._nextId("t"),
      phase,
      title: cleanTitle,
      owner: cleanOwner,
      due: String(due).trim(),
      status: cleanStatus,
    };
    project.tasks.push(task);
    project.version += 1;
    this.onChange();
    return { ok: true, task: deepClone(task), version: project.version, projectId: project.id };
  }

  updateTaskStatus({ projectId = "", taskId = "", status = "" } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    const task = project.tasks.find((t) => t.id === taskId);
    if (!task) return { ok: false, reason: `Task "${taskId}" was not found in ${project.name}.` };
    if (!VALID_STATUSES.has(status)) {
      return { ok: false, reason: `Invalid status "${status}". Choose todo, doing, or done.` };
    }
    task.status = status;
    project.version += 1;
    this.onChange();
    return { ok: true, task: deepClone(task), version: project.version, projectId: project.id };
  }

  toggleMaterial({ projectId = "", key = "", checked = false, evidence = null } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    const item = project.materials.find((m) => m.key === key);
    if (!item) return { ok: false, reason: `Material item "${key}" not found.` };
    item.checked = Boolean(checked);
    if (evidence !== null) item.evidence = String(evidence).trim();
    project.version += 1;
    this.onChange();
    return { ok: true, item: deepClone(item), version: project.version };
  }

  updateRaciCell({ projectId = "", phase = "", memberId = "", roleCode = "" } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    if (!PHASES.includes(phase)) {
      return { ok: false, reason: `Invalid phase "${phase}". Choose one of: ${PHASES.join(", ")}.` };
    }
    const member = project.members.find((m) => m.id === memberId);
    if (!member) {
      return { ok: false, reason: `Unknown member "${memberId}".` };
    }
    const code = String(roleCode || "").trim().toUpperCase();
    if (!["", "R", "A", "C", "I"].includes(code)) {
      return { ok: false, reason: `Invalid RACI code "${roleCode}". Use R, A, C, I, or blank.` };
    }
    if (!project.raci[phase]) project.raci[phase] = {};
    if (code === "") {
      delete project.raci[phase][memberId];
    } else {
      project.raci[phase][memberId] = code;
    }
    project.version += 1;
    this.onChange();
    return {
      ok: true,
      phase,
      memberId,
      roleCode: code,
      version: project.version,
      raciIssues: this._raciIssues(project),
    };
  }

  buildWorkshopMarkdown({ projectId = "", kind = "readme" } = {}) {
    const project = this._findProject(projectId) || this.state.projects[0];
    const summary = this._summarizeProject(project);
    const audit = this.runReadinessAudit({ projectId: project.id });
    const cleanKind = ["readme", "video_script", "disclosure"].includes(kind) ? kind : "readme";

    if (cleanKind === "video_script") {
      return {
        ok: true,
        kind: cleanKind,
        filename: `${project.id}-video-script.md`,
        markdown: [
          `# ${project.name} — <2 Min Demo Script (Human Voice)`,
          "",
          "> Reminder: Must be recorded in your own voice (no AI voiceover) and stay under 2:00.",
          "",
          "## 0:00–0:20 · Problem & Honest Context",
          `- Introduce ${project.name} (explicitly noting preloaded data is **Sample / Demo Data**).`,
          `- Explain the workflow gap: teams miss rubric weights, overload one owner, or submit unverified claims.`,
          "",
          "## 0:20–0:55 · Browser Workspace & 5-Agent Network",
          `- Show ${summary.taskProgress.done}/${summary.taskProgress.total} sample tasks across 6 phases and RACI ownership.`,
          `- Open the AI assistant (` + "`#agent-app`" + `), show **BYOK** settings (key stays in browser), and run one tool-grounded read.`,
          "",
          "## 0:55–1:25 · Safety Gate & Cross-Site Peer Interop",
          `- Trigger an irreversible action (e.g., Seal Snapshot) and show the confirmation dialog + version check.`,
          `- Show the linked peer sites (${SITE_FACTS.linkedPeers.map((p) => p.name).join(", ")}), noting the Consent Card appears before contact.`,
          "",
          "## 1:25–1:50 · Community Tool & Verification",
          `- Show the standalone **BYOK Smart Model Router** tab: cost tiers, transparent selection reason, public-reference-estimate disclaimer, and zero impersonation.`,
          `- Close with the Stage 1 conformance result (no fabricated usage metrics).`,
        ].join("\n"),
      };
    }

    if (cleanKind === "disclosure") {
      return {
        ok: true,
        kind: cleanKind,
        filename: `${project.id}-honest-disclosure.md`,
        markdown: [
          `# Honest Disclosure — ${project.name}`,
          "",
          `- **Data Status**: All preloaded projects, team members, milestones, and readiness scores are synthetic **Sample / Demo Data** stored locally in the visitor's browser.`,
          `- **Origin & Update Disclosure**: ${SITE_FACTS.originHistoryNote}`,
          `- **Cost Estimates**: Token/USD figures in \`byok-smart-model-router\` are labeled \`public-reference-estimate\` (not live provider billing).`,
          `- **Known Limitations**:`,
          ...SITE_FACTS.limitations.map((line) => `  - ${line}`),
        ].join("\n"),
      };
    }

    return {
      ok: true,
      kind: cleanKind,
      filename: `${project.id}-devpost-readme.md`,
      markdown: [
        `# ${project.name}`,
        "",
        `> **Status Notice**: Preloaded records are **Sample / Demo Data** (v${summary.version}, deadline \`${summary.deadline}\`, ${summary.daysLeft} day(s) remaining from \`${this.today}\`).`,
        "",
        "## Rubric Snapshot",
        ...summary.rubric.map((r) => `- **${r.name}** (${r.weight}% weight) — Sample self-check: ${r.selfScore}/100`),
        "",
        `## Readiness Checklist (${audit.score}/100 · ${audit.verdict})`,
        ...audit.itemResults.map((i) => `- [${i.status === "pass" ? "x" : " "}] **${i.name}** — ${i.evidence || i.note}`),
        "",
        "## Milestone Progress",
        `- Completed: **${summary.taskProgress.done}/${summary.taskProgress.total}** (${summary.taskProgress.pct}%)`,
        `- Overdue tasks: **${summary.overdueTasks.length}**`,
        `- Role gaps: ${summary.roleGaps.length ? summary.roleGaps.map((g) => `${g.role} (-${g.missing})`).join(", ") : "None"}`,
        "",
        "## Linked Open Agentic Web Peers",
        ...SITE_FACTS.linkedPeers.map((p) => `- [${p.name}](${p.pageUrl}) — ${p.purpose}`),
        "",
        "## Origin & Honesty Disclosure",
        SITE_FACTS.originHistoryNote,
      ].join("\n"),
    };
  }

  runReadinessAudit({ projectId = "", draftPitchText = "" } = {}) {
    const project = this._findProject(projectId) || this.state.projects[0];
    const itemResults = project.materials.map((m) => {
      const hasEvidence = String(m.evidence || "").trim().length >= 8;
      let status = "missing";
      let note = "Not checked yet.";
      if (m.checked && hasEvidence) {
        status = "pass";
        note = "Checked with supporting evidence.";
      } else if (m.checked) {
        status = "risk";
        note = "Checked, but evidence note is too short to verify.";
      }
      return { key: m.key, name: m.name, status, note, evidence: m.evidence };
    });

    const claimWarnings = [];
    const pitch = String(draftPitchText || "").trim();
    if (pitch) {
      for (const rule of CLAIM_AUDIT_RULES) {
        const match = rule.pattern.exec(pitch);
        if (match) {
          claimWarnings.push({
            ruleId: rule.id,
            label: rule.label,
            excerpt: match[0],
            suggestion: rule.suggestion,
          });
        }
      }
    }

    const passCount = itemResults.filter((r) => r.status === "pass").length;
    const riskCount = itemResults.filter((r) => r.status === "risk").length;
    const baseScore = itemResults.length
      ? Math.round(((passCount + riskCount * 0.5) / itemResults.length) * 100)
      : 0;
    const penalty = Math.min(30, claimWarnings.length * 10);
    const score = Math.max(0, baseScore - penalty);
    const verdict = score >= 85 && claimWarnings.length === 0 ? "ready" : score >= 55 ? "needs_work" : "blocked";

    return {
      ok: true,
      mode: "deterministic-honesty-audit",
      projectId: project.id,
      projectName: project.name,
      isSampleData: Boolean(project.isSample),
      version: project.version,
      score,
      verdict,
      itemResults,
      claimWarnings,
      summary: `${passCount}/${itemResults.length} checklist items backed by evidence; ${claimWarnings.length} claim warning(s) detected.`,
    };
  }

  recordQaPractice({ projectId = "", dimension = "", question = "", answer = "" } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    const cleanDim = String(dimension || "").trim() || "Technical Implementation";
    const cleanQuestion = String(question || "").trim();
    const cleanAnswer = String(answer || "").trim();
    if (!cleanQuestion || cleanAnswer.length < 10) {
      return { ok: false, reason: "Provide both a question and an answer of at least 10 characters." };
    }

    const wordCount = (cleanAnswer.match(/[a-zA-Z]{2,}/g) || []).length;
    const hasEvidence = wordCount >= 6 && /(http|manifest|test|check|repo|demo|sample|conformance|sha-?256|byok|\d+%|\/\d+)/i.test(cleanAnswer);
    const hasBoundary = wordCount >= 6 && /(limit|cannot|doesn't|manual|local|demo|sample|fallback|pending|browser-only|no backend)/i.test(cleanAnswer);
    const score = Math.min(
      10,
      3 + (wordCount >= 10 ? 2 : 0) + (hasEvidence ? 3 : 0) + (hasBoundary ? 2 : 0),
    );
    const tips = [];
    if (wordCount < 10) tips.push("Expand into a complete explanation (at least 10 real words) before claiming evidence.");
    if (!hasEvidence) tips.push("Cite concrete evidence (file name, live URL, conformance check, or test result).");
    if (!hasBoundary) tips.push("State one explicit boundary or honest limitation (e.g., Sample Data, no backend).");
    if (!tips.length) tips.push("Strong grounded answer with evidence and clear scope boundaries.");

    const entry = {
      id: this._nextId("qa"),
      dimension: cleanDim,
      question: cleanQuestion,
      answer: cleanAnswer,
      rubricScore: score,
      feedback: tips.join(" "),
      recordedAt: new Date().toISOString(),
    };
    project.qaLog.unshift(entry);
    project.version += 1;
    this.onChange();
    return { ok: true, entry: deepClone(entry), version: project.version, projectId: project.id };
  }

  checkSealSubmission({ projectId = "", label = "", expectedVersion, draftPitchText = "" } = {}) {
    const project = this._findProject(projectId);
    if (!project) return { ok: false, reason: `Unknown project "${projectId}".` };
    const cleanLabel = String(label || "").trim();
    if (!cleanLabel) return { ok: false, reason: "Snapshot label is required." };
    if (expectedVersion !== project.version) {
      return {
        ok: false,
        reason: `Project state changed (expected version ${expectedVersion}, current version ${project.version}). Read the latest workspace state first.`,
      };
    }
    const audit = this.runReadinessAudit({ projectId: project.id, draftPitchText });
    const payloadJson = JSON.stringify({
      projectId: project.id,
      projectName: project.name,
      version: project.version,
      label: cleanLabel,
      score: audit.score,
      verdict: audit.verdict,
      claimWarningsCount: audit.claimWarnings.length,
      today: this.today,
    });
    return {
      ok: true,
      project: { id: project.id, name: project.name, version: project.version },
      label: cleanLabel,
      score: audit.score,
      verdict: audit.verdict,
      claimWarningsCount: audit.claimWarnings.length,
      summary: audit.summary,
      payloadJson,
      digest: `cm-${deterministicHexDigest(payloadJson)}`,
    };
  }

  sealSubmissionPack(args = {}) {
    const check = this.checkSealSubmission(args);
    if (!check.ok) return check;
    const project = this._findProject(check.project.id);
    const pack = {
      id: this._nextId("seal"),
      label: check.label,
      projectVersion: check.project.version,
      score: check.score,
      verdict: check.verdict,
      claimWarningsCount: check.claimWarningsCount,
      payloadJson: check.payloadJson,
      digest: check.digest,
      sealedAt: new Date().toISOString(),
    };
    project.sealedPacks.unshift(pack);
    project.version += 1;
    this.onChange();
    return { ok: true, pack: deepClone(pack), version: project.version };
  }

  checkResetWorkspace({ expectedVersion } = {}) {
    const active = this._findProject(this.state.activeProjectId) || this.state.projects[0];
    if (expectedVersion !== active.version) {
      return {
        ok: false,
        reason: `Workspace version mismatch (expected ${expectedVersion}, current ${active.version}). Read the latest workspace state first.`,
      };
    }
    return {
      ok: true,
      activeProjectName: active.name,
      currentVersion: active.version,
      taskCount: this.state.projects.reduce((sum, p) => sum + p.tasks.length, 0),
      sealedCount: this.state.projects.reduce((sum, p) => sum + p.sealedPacks.length, 0),
    };
  }

  resetDemoWorkspace(args = {}) {
    const check = this.checkResetWorkspace(args);
    if (!check.ok) return check;
    this.state = buildInitialSampleState(this.today);
    this._syncSeqFromState();
    this.onChange();
    return { ok: true, reset: true, activeProjectId: this.state.activeProjectId, version: this.readState().version };
  }
}
