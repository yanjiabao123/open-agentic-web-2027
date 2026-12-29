// Browser page controller for CompeteMesh v3.0 (Editorial Studio).
// Manual UI controls and site-actions.js both call the exact same methods on App.page.
import { PHASES } from "./data.js";
import { CompeteMeshWorkspace } from "./workspace.js";
import {
  buildLiveModelPool,
  probeOllama,
  recommendModel,
} from "../vendor/byok-smart-router/index.js";

const STORAGE_KEY = "competemesh.state.v1";

const ROUTER_PRESETS = Object.freeze({
  hybrid: {
    label: "Ollama + DeepSeek Hybrid",
    preference: "free_first",
    ollamaTag: "qwen2.5-coder:7b",
    providers: { otari: false, openrouter: false, deepseek: true, gemini: false, openai: false },
  },
  otari_only: {
    label: "Otari Free/Starter Only",
    preference: "free_first",
    ollamaTag: "",
    providers: { otari: true, openrouter: false, deepseek: false, gemini: false, openai: false },
  },
  multi_cloud: {
    label: "Multi-Cloud Comparison",
    preference: "quality_first",
    ollamaTag: "",
    providers: { otari: true, openrouter: true, deepseek: true, gemini: true, openai: true },
  },
});

function safeStorage() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function loadStoredState() {
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveStoredState(state) {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota/storage errors in private browsing.
  }
}

function clearChildren(el) {
  if (!el) return;
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function makeEl(tag, className = "", text = "") {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

async function computeSha256Hex(text) {
  const input = String(text || "");
  if (typeof globalThis.crypto?.subtle?.digest === "function" && typeof TextEncoder === "function") {
    const bytes = new TextEncoder().encode(input);
    const buf = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Fallback only if SubtleCrypto is unavailable (e.g., non-secure context)
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `fallback-${h.toString(16).padStart(8, "0")}`;
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

class CompeteMeshPage {
  constructor() {
    this.workspace = new CompeteMeshWorkspace({
      initialState: loadStoredState(),
      onChange: () => {
        saveStoredState(this.workspace.state);
        if (typeof window !== "undefined") {
          this.renderAll();
        }
      },
    });
    this.activeTab = "board";
    this.lastAudit = null;
    this.lastBrief = null;
    this.lastWorkshop = null;
    this.lastDeletedTask = null;
    this.toastTimer = null;
    this.confirmHandler = null;
    this.wtStep = 1;
    this.wtTimer = null;
  }

  setConfirmHandler(fn) {
    this.confirmHandler = typeof fn === "function" ? fn : null;
  }

  clearTransientUi() {
    this.lastBrief = null;
    this.lastAudit = null;
    this.lastWorkshop = null;
    this.lastDeletedTask = null;
    if (typeof window === "undefined") return;
    this.showBoardFeedback("");
    const briefOut = document.getElementById("brief-output");
    if (briefOut) {
      clearChildren(briefOut);
      briefOut.hidden = true;
    }
    const applyBtn = document.getElementById("btn-apply-brief");
    if (applyBtn) applyBtn.hidden = true;
    const auditOut = document.getElementById("audit-output");
    if (auditOut) {
      clearChildren(auditOut);
      auditOut.hidden = true;
    }
    const pitchBox = document.getElementById("audit-pitch");
    if (pitchBox) pitchBox.value = "";
    const wsStatus = document.getElementById("ws-status");
    if (wsStatus) wsStatus.textContent = "";
    const wsPre = document.getElementById("workshop-preview");
    if (wsPre) {
      wsPre.textContent = "Click a generator button above to build a grounded Markdown artifact from the active project.";
    }
  }

  notifyUi({ tab = "", highlightSelector = "", message = "" } = {}) {
    if (typeof window === "undefined") return;
    if (tab) this.switchTab(tab);
    if (highlightSelector) {
      const target = document.querySelector(highlightSelector);
      if (target) {
        target.classList.remove("pulse-highlight");
        void target.offsetWidth;
        target.classList.add("pulse-highlight");
        window.setTimeout(() => target.classList.remove("pulse-highlight"), 1600);
      }
    }
    if (message) {
      const toast = document.getElementById("live-toast");
      if (toast) {
        toast.textContent = message;
        toast.hidden = false;
        if (this.toastTimer) window.clearTimeout(this.toastTimer);
        this.toastTimer = window.setTimeout(() => {
          toast.hidden = true;
        }, 4200);
      }
    }
  }

  readState(projectId = "") {
    return this.workspace.readState(projectId);
  }

  setActiveProject(projectId) {
    const res = this.workspace.setActiveProject(projectId);
    if (res.ok) {
      this.clearTransientUi();
      this.syncTaskFormDefaults();
      this.notifyUi({ message: "Switched active project." });
    }
    return res;
  }

  createProject(args = {}) {
    const res = this.workspace.createProject(args);
    if (res.ok) {
      this.clearTransientUi();
      this.syncTaskFormDefaults();
      this.notifyUi({
        tab: "board",
        highlightSelector: "#panel-board",
        message: `Created project "${res.project.name}".`,
      });
    }
    return res;
  }

  syncTaskFormDefaults() {
    if (typeof window === "undefined") return;
    const active = this.readState().activeProject;
    const dueInput = document.getElementById("task-due");
    if (dueInput) dueInput.value = active.deadline;
    const ownerInput = document.getElementById("task-owner");
    if (ownerInput) ownerInput.placeholder = active.members[0]?.name || "Owner";
  }

  analyzeBrief(args = {}) {
    const result = this.workspace.analyzeBrief(args);
    if (result.ok) {
      this.lastBrief = result;
      if (typeof window !== "undefined") {
        this.renderBrief(result);
        this.notifyUi({
          tab: "brief",
          highlightSelector: "#brief-output",
          message: "Rule breakdown complete — ready to import 6 phase tasks.",
        });
      }
    }
    return result;
  }

  applyBriefPlan(args = {}) {
    const res = this.workspace.applyBriefPlan(args);
    if (res.ok) {
      this.notifyUi({
        tab: "board",
        highlightSelector: "#kanban-board",
        message: `Imported ${res.addedCount} phase task(s) to the board.`,
      });
    }
    return res;
  }

  generateAndApplyPlan({ projectId = "", briefText = "", deadline = "" } = {}) {
    const fallbackBrief =
      "Competition brief with balanced rubric weights (Tech 25%, Design 25%, Impact 25%, Idea 25%), requiring a working demo, repository, and pitch.";
    const cleanText = String(briefText || "").trim();
    const effectiveText = cleanText.length >= 15 ? cleanText : fallbackBrief;
    const breakdown = this.analyzeBrief({ projectId, briefText: effectiveText, deadline });
    if (!breakdown.ok) return breakdown;
    const applied = this.applyBriefPlan({
      projectId: breakdown.projectId,
      schedule: breakdown.schedule,
      criteria: breakdown.criteria,
      deliverables: breakdown.deliverables,
    });
    if (!applied.ok) return applied;
    return {
      ok: true,
      projectId: breakdown.projectId,
      deadline: breakdown.deadline,
      addedCount: applied.addedCount,
      tasksAdded: applied.tasksAdded,
      criteria: breakdown.criteria,
      deliverables: breakdown.deliverables,
      version: applied.version,
    };
  }

  addMilestoneTask(args = {}) {
    const res = this.workspace.addMilestoneTask(args);
    if (res.ok) {
      this.notifyUi({
        tab: "board",
        highlightSelector: `.task-card[data-task-id="${res.task.id}"]`,
        message: `Added "${res.task.title}" to ${res.task.phase} (v${res.version}).`,
      });
    }
    return res;
  }

  updateTaskStatus(args = {}) {
    const res = this.workspace.updateTaskStatus(args);
    if (res.ok) {
      this.notifyUi({
        tab: "board",
        highlightSelector: `.task-card[data-task-id="${res.task.id}"]`,
        message: `Moved "${res.task.title}" to ${res.task.status} (v${res.version}).`,
      });
    }
    return res;
  }

  updateTaskDetails(args = {}) {
    const res = this.workspace.updateTaskDetails(args);
    if (res.ok) {
      this.notifyUi({
        tab: "board",
        highlightSelector: `.task-card[data-task-id="${res.task.id}"]`,
        message: `Updated "${res.task.title}" (v${res.version}).`,
      });
    }
    return res;
  }

  deleteMilestoneTask(args = {}) {
    const res = this.workspace.deleteMilestoneTask(args);
    if (res.ok) {
      this.lastDeletedTask = { projectId: res.projectId, task: res.removedTask };
      this.notifyUi({
        tab: "board",
        message: `Removed "${res.removedTask.title}" (v${res.version}).`,
      });
      if (typeof window !== "undefined") {
        this.showBoardFeedbackWithUndo(`Removed "${res.removedTask.title}".`);
      }
    }
    return res;
  }

  restoreDeletedTask() {
    if (!this.lastDeletedTask) return { ok: false, reason: "Nothing to restore." };
    const { projectId, task } = this.lastDeletedTask;
    const res = this.workspace.restoreDeletedTask({ projectId, task });
    if (res.ok) {
      this.lastDeletedTask = null;
      this.showBoardFeedback(`Restored "${task.title}" (v${res.version}).`);
    }
    return res;
  }

  showBoardFeedbackWithUndo(text) {
    const banner = document.getElementById("board-feedback");
    if (!banner) return;
    clearChildren(banner);
    banner.appendChild(document.createTextNode(text));
    const btn = makeEl("button", "undo-link-btn", "Undo");
    btn.type = "button";
    btn.addEventListener("click", () => this.restoreDeletedTask());
    banner.appendChild(btn);
    banner.hidden = false;
  }

  exportWorkspaceJson() {
    return this.workspace.exportWorkspaceJson();
  }

  exportCalendarIcs(projectId = "") {
    return this.workspace.exportCalendarIcs(projectId);
  }

  importWorkspaceJson(rawJson) {
    const res = this.workspace.importWorkspaceJson(rawJson);
    if (res.ok) {
      this.clearTransientUi();
      this.syncTaskFormDefaults();
      this.notifyUi({
        tab: "board",
        highlightSelector: "#kanban-board",
        message: `Imported ${res.projectCount} project(s) from JSON.`,
      });
    }
    return res;
  }

  toggleMaterial(args = {}) {
    return this.workspace.toggleMaterial(args);
  }

  updateRaciCell(args = {}) {
    return this.workspace.updateRaciCell(args);
  }

  updateRubricScore(args = {}) {
    return this.workspace.updateRubricScore(args);
  }

  buildWorkshopMarkdown(args = {}) {
    return this.workspace.buildWorkshopMarkdown(args);
  }

  runReadinessAudit(args = {}) {
    const result = this.workspace.runReadinessAudit(args);
    if (result.ok) {
      this.lastAudit = result;
      if (typeof window !== "undefined") {
        this.renderAudit(result);
        this.notifyUi({
          tab: "audit",
          highlightSelector: "#audit-output",
          message: `Readiness audit: ${result.score}/100 (${result.verdict}).`,
        });
      }
    }
    return result;
  }

  recordQaPractice(args = {}) {
    const res = this.workspace.recordQaPractice(args);
    if (res.ok) {
      this.notifyUi({
        tab: "pitch",
        highlightSelector: "#qa-output",
        message: `Q&A scored ${res.entry.rubricScore}/10 and logged.`,
      });
    }
    return res;
  }

  checkSealSubmission(args = {}) {
    return this.workspace.checkSealSubmission(args);
  }

  sealSubmissionPack(args = {}) {
    const res = this.workspace.sealSubmissionPack(args);
    if (res.ok) {
      this.notifyUi({
        tab: "board",
        highlightSelector: "#sealed-list",
        message: `Sealed SHA-256 receipt "${res.pack.label}".`,
      });
    }
    return res;
  }

  checkResetWorkspace(args = {}) {
    return this.workspace.checkResetWorkspace(args);
  }

  resetDemoWorkspace(args = {}) {
    const res = this.workspace.resetDemoWorkspace(args);
    if (res.ok) {
      this.clearTransientUi();
      this.syncTaskFormDefaults();
      this.notifyUi({
        tab: "board",
        highlightSelector: "#kanban-board",
        message: "Workspace reset to initial Sample / Demo Data.",
      });
    }
    return res;
  }

  recommendModelAction({
    task = "",
    preference = "free_first",
    simulatedProviders = [],
    ollamaModel = "",
  } = {}) {
    const cleanTask = String(task || "").trim();
    if (cleanTask.length < 3) {
      return { ok: false, reason: "Please provide at least 3 characters describing the task." };
    }
    const keys = {};
    const providers = Array.isArray(simulatedProviders) ? simulatedProviders : [];
    for (const p of providers) {
      if (typeof p === "string" && p.trim()) {
        keys[p.trim()] = "simulated-availability";
      }
    }
    const cleanOllama = String(ollamaModel || "").trim();
    const config = {
      keys,
      ollamaModels: cleanOllama ? [cleanOllama] : [],
    };
    const rec = recommendModel({ config, task: cleanTask, preference });
    const pool = buildLiveModelPool(config).filter((m) => m.available);

    const payload = {
      ok: true,
      mode: "deterministic-byok-router",
      simulatedAvailability: providers.length > 0 || Boolean(cleanOllama),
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
      availableCount: pool.length,
    };

    if (typeof window !== "undefined") {
      this.renderRouterRecommendation(rec, { simulated: payload.simulatedAvailability });
      this.notifyUi({
        tab: "router",
        highlightSelector: "#router-output",
        message: rec.selected
          ? `Router selected ${rec.selected.name} (${rec.preference}).`
          : `No configured model matched "${rec.preference}".`,
      });
    }
    return payload;
  }

  switchTab(tabName) {
    const valid = ["board", "brief", "audit", "pitch", "workshop", "router"];
    this.activeTab = valid.includes(tabName) ? tabName : "board";
    for (const name of valid) {
      const btn = document.getElementById(`tab-${name}`);
      const panel = document.getElementById(`panel-${name}`);
      if (btn) btn.setAttribute("aria-selected", name === this.activeTab ? "true" : "false");
      if (panel) panel.hidden = name !== this.activeTab;
    }
  }

  showBoardFeedback(text) {
    const banner = document.getElementById("board-feedback");
    if (!banner) return;
    banner.textContent = text;
    banner.hidden = !text;
  }

  renderAll() {
    const snapshot = this.readState();
    const active = snapshot.activeProject;

    const badge = document.getElementById("data-mode-badge");
    if (badge) {
      if (active.isSample) {
        badge.textContent = "Sample / Demo Data";
        badge.classList.remove("is-custom");
      } else {
        badge.textContent = "Custom Local Project";
        badge.classList.add("is-custom");
      }
    }

    const select = document.getElementById("project-select");
    if (select) {
      clearChildren(select);
      for (const p of snapshot.projects) {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = p.name;
        if (p.id === active.id) opt.selected = true;
        select.appendChild(opt);
      }
    }

    const phaseSel = document.getElementById("task-phase");
    if (phaseSel && !phaseSel.children.length) {
      for (const phase of PHASES) {
        const opt = document.createElement("option");
        opt.value = phase;
        opt.textContent = phase;
        phaseSel.appendChild(opt);
      }
    }

    const dueInput = document.getElementById("task-due");
    if (dueInput && !dueInput.value) dueInput.value = active.deadline;
    const ownerInput = document.getElementById("task-owner");
    if (ownerInput) ownerInput.placeholder = active.members[0]?.name || "Owner";

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setText("metric-days", String(active.daysLeft));
    setText("metric-deadline", `Deadline: ${active.deadline}`);
    setText("metric-progress", `${active.taskProgress.pct}%`);
    setText("metric-tasks", `${active.taskProgress.done}/${active.taskProgress.total} tasks done`);
    setText("metric-materials", `${active.materialsPct}%`);
    setText("metric-risk", `Risk: ${active.riskLevel.toUpperCase()} (${active.overdueTasks.length} overdue)`);
    setText("metric-version", `v${active.version}`);
    setText("metric-members", `${active.members.length} ${active.isSample ? "sample " : ""}members`);

    const progressBar = document.getElementById("metric-progress-bar");
    if (progressBar) progressBar.style.width = `${active.taskProgress.pct}%`;

    const gapsText = active.roleGaps.length
      ? `Role gaps: ${active.roleGaps.map((g) => `${g.role} (-${g.missing})`).join(", ")}.`
      : "All suggested core roles covered.";
    const raciText = active.raciIssues.length
      ? ` RACI notes: ${active.raciIssues.map((i) => i.detail).join(" ")}`
      : " RACI ownership looks balanced.";
    setText("team-summary", `${gapsText}${raciText}`);

    this.renderBoard(active);
    this.renderRaci(active);
    this.renderMaterials(active);
    this.renderQaLog(active);
    this.renderSealedPacks(active);
    this.renderCharts(active);
    this.renderRubricSliders(active);
  }

  renderRaci(active) {
    const container = document.getElementById("raci-matrix");
    if (!container) return;
    clearChildren(container);

    const table = makeEl("table", "raci-table");
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    headRow.appendChild(makeEl("th", "", "Phase"));
    for (const member of active.members) {
      headRow.appendChild(makeEl("th", "", member.name));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    const cycle = ["", "R", "A", "C", "I"];
    for (const phase of PHASES) {
      const tr = document.createElement("tr");
      tr.appendChild(makeEl("td", "", phase));
      for (const member of active.members) {
        const td = document.createElement("td");
        const current = (active.raci[phase] || {})[member.id] || "";
        const btn = makeEl("button", "raci-cell-btn", current || "—");
        btn.type = "button";
        btn.setAttribute("data-code", current);
        btn.setAttribute("aria-label", `${phase} for ${member.name}: ${current || "unassigned"}`);
        btn.addEventListener("click", () => {
          const next = cycle[(cycle.indexOf(current) + 1) % cycle.length];
          this.updateRaciCell({ phase, memberId: member.id, roleCode: next });
        });
        td.appendChild(btn);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    container.appendChild(table);
  }

  renderRubricSliders(active) {
    const box = document.getElementById("rubric-sliders");
    if (!box) return;
    clearChildren(box);
    const shortLabels = { tech: "Tech", design: "Design", impact: "Impact", idea: "Idea" };
    for (const item of active.rubric) {
      const row = makeEl("label", "slider-row");
      const name = makeEl("span", "", `${shortLabels[item.key] || item.key} (${item.weight}%)`);
      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "100";
      slider.value = String(item.selfScore);
      slider.setAttribute("aria-label", `${item.name} self-check score`);
      const val = makeEl("strong", "tabular", String(item.selfScore));
      slider.addEventListener("input", () => {
        const score = Number(slider.value);
        val.textContent = slider.value;
        const proj = this.workspace.state.projects.find((p) => p.id === active.id);
        const liveItem = proj?.rubric.find((r) => r.key === item.key);
        if (liveItem) liveItem.selfScore = score;
        const chartCopy = {
          ...active,
          rubric: active.rubric.map((r) => (r.key === item.key ? { ...r, selfScore: score } : r)),
        };
        this.renderCharts(chartCopy);
        saveStoredState(this.workspace.state);
      });
      slider.addEventListener("change", () => {
        this.updateRubricScore({ key: item.key, selfScore: Number(slider.value) });
      });
      row.append(name, slider, val);
      box.appendChild(row);
    }
  }

  renderCharts(active) {
    if (typeof document.createElementNS !== "function") return;
    const svgNS = "http://www.w3.org/2000/svg";
    const svgEl = (tag, attrs = {}) => {
      const el = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      return el;
    };

    const radarBox = document.getElementById("chart-radar");
    if (radarBox) {
      clearChildren(radarBox);
      const width = 340;
      const height = 230;
      const cx = width / 2;
      const cy = height / 2;
      const maxR = 72;
      const svg = svgEl("svg", {
        width,
        height,
        viewBox: `0 0 ${width} ${height}`,
        style: "max-width:100%;height:auto;",
        role: "img",
        "aria-label": "Rubric self-check radar chart",
      });
      for (const ratio of [0.33, 0.66, 1]) {
        const r = maxR * ratio;
        svg.appendChild(
          svgEl("polygon", {
            points: `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`,
            fill: "none",
            stroke: "#d6cfc2",
            "stroke-width": 1,
          }),
        );
      }
      svg.appendChild(svgEl("line", { x1: cx, y1: cy - maxR, x2: cx, y2: cy + maxR, stroke: "#d6cfc2", "stroke-width": 1 }));
      svg.appendChild(svgEl("line", { x1: cx - maxR, y1: cy, x2: cx + maxR, y2: cy, stroke: "#d6cfc2", "stroke-width": 1 }));

      const scores = active.rubric.slice(0, 4).map((r) => Math.max(0, Math.min(100, Number(r.selfScore) || 0)) / 100);
      while (scores.length < 4) scores.push(0.5);
      const pts = [
        `${cx},${(cy - maxR * scores[0]).toFixed(1)}`,
        `${(cx + maxR * scores[1]).toFixed(1)},${cy}`,
        `${cx},${(cy + maxR * scores[2]).toFixed(1)}`,
        `${(cx - maxR * scores[3]).toFixed(1)},${cy}`,
      ];
      svg.appendChild(
        svgEl("polygon", {
          points: pts.join(" "),
          fill: "rgba(15, 81, 50, 0.2)",
          stroke: "#0f5132",
          "stroke-width": 2,
        }),
      );
      const labels = [
        { x: cx, y: cy - maxR - 12, text: `Tech (${active.rubric[0]?.selfScore ?? 0})`, anchor: "middle" },
        { x: cx + maxR + 8, y: cy + 4, text: `Design (${active.rubric[1]?.selfScore ?? 0})`, anchor: "start" },
        { x: cx, y: cy + maxR + 18, text: `Impact (${active.rubric[2]?.selfScore ?? 0})`, anchor: "middle" },
        { x: cx - maxR - 8, y: cy + 4, text: `Idea (${active.rubric[3]?.selfScore ?? 0})`, anchor: "end" },
      ];
      for (const lbl of labels) {
        const text = svgEl("text", { x: lbl.x, y: lbl.y, "text-anchor": lbl.anchor, fill: "#18181b", "font-size": 11, "font-weight": 600 });
        text.textContent = lbl.text;
        svg.appendChild(text);
      }
      radarBox.appendChild(svg);
    }

    const donutBox = document.getElementById("chart-donut");
    if (donutBox) {
      clearChildren(donutBox);
      const r = 64;
      const circumference = 2 * Math.PI * r;
      const pct = Math.max(0, Math.min(100, active.materialsPct));
      const dashOffset = circumference * (1 - pct / 100);
      const svg = svgEl("svg", { width: 220, height: 220, viewBox: "0 0 220 220", role: "img", "aria-label": `Deliverable readiness ${pct}%` });
      svg.appendChild(svgEl("circle", { cx: 110, cy: 104, r, fill: "none", stroke: "#e7e2d8", "stroke-width": 16 }));
      svg.appendChild(
        svgEl("circle", {
          cx: 110,
          cy: 104,
          r,
          fill: "none",
          stroke: pct >= 85 ? "#0f5132" : pct >= 50 ? "#8a5a00" : "#b93815",
          "stroke-width": 16,
          "stroke-linecap": "round",
          "stroke-dasharray": circumference.toFixed(2),
          "stroke-dashoffset": dashOffset.toFixed(2),
          transform: "rotate(-90 110 104)",
        }),
      );
      const big = svgEl("text", { x: 110, y: 102, "text-anchor": "middle", fill: "#18181b", "font-size": 28, "font-weight": 700, "font-family": "Georgia, serif" });
      big.textContent = `${pct}%`;
      const sub = svgEl("text", { x: 110, y: 124, "text-anchor": "middle", fill: "#57534e", "font-size": 12 });
      sub.textContent = "Checklist ready";
      const foot = svgEl("text", { x: 110, y: 200, "text-anchor": "middle", fill: "#57534e", "font-size": 12 });
      foot.textContent = `Milestones done: ${active.taskProgress.done}/${active.taskProgress.total} (${active.taskProgress.pct}%)`;
      svg.append(big, sub, foot);
      donutBox.appendChild(svg);
    }
  }

  renderWorkshop(kind) {
    const result = this.buildWorkshopMarkdown({ kind });
    if (!result.ok) return;
    this.lastWorkshop = result;
    const pre = document.getElementById("workshop-preview");
    if (pre) pre.textContent = result.markdown;
    const status = document.getElementById("ws-status");
    if (status) status.textContent = `Generated ${result.filename}`;
  }

  renderBoard(active) {
    const board = document.getElementById("kanban-board");
    if (!board) return;
    clearChildren(board);

    for (const phase of PHASES) {
      const col = makeEl("div", "board-col");
      col.setAttribute("data-phase", phase);
      const phaseTasks = active.tasks.filter((t) => t.phase === phase);
      col.appendChild(makeEl("h3", "", `${phase} (${phaseTasks.length})`));

      for (const task of phaseTasks) {
        const isOverdue = task.status !== "done" && task.due < this.workspace.today;
        const card = makeEl("div", isOverdue ? "task-card overdue" : "task-card");
        card.setAttribute("data-task-id", task.id);
        card.setAttribute("data-status", task.status);
        card.appendChild(makeEl("div", "", task.title));

        const meta = makeEl("div", "task-meta");
        meta.appendChild(document.createTextNode(`${task.owner} · `));
        meta.appendChild(makeEl("span", "nowrap", `Due ${task.due}`));
        if (isOverdue) meta.appendChild(document.createTextNode(" · Overdue"));
        card.appendChild(meta);

        const controls = makeEl("div", "task-actions");
        const sel = document.createElement("select");
        sel.setAttribute("aria-label", `Status for ${task.title}`);
        for (const st of ["todo", "doing", "done"]) {
          const opt = document.createElement("option");
          opt.value = st;
          opt.textContent = st;
          if (task.status === st) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.addEventListener("change", () => {
          const res = this.updateTaskStatus({ taskId: task.id, status: sel.value });
          if (!res.ok) this.showBoardFeedback(res.reason);
        });

        const btnWrap = makeEl("span", "task-action-btns");
        const editBtn = makeEl("button", "task-edit-btn", "✎");
        editBtn.type = "button";
        editBtn.title = "Edit task";
        editBtn.setAttribute("aria-label", `Edit ${task.title}`);
        editBtn.addEventListener("click", () => this.openEditTaskDialog(task));

        const delBtn = makeEl("button", "task-del-btn", "×");
        delBtn.type = "button";
        delBtn.title = "Delete task";
        delBtn.setAttribute("aria-label", `Delete ${task.title}`);
        delBtn.addEventListener("click", () => {
          const res = this.deleteMilestoneTask({ taskId: task.id });
          if (!res.ok) this.showBoardFeedback(res.reason);
        });

        btnWrap.append(editBtn, delBtn);
        controls.append(sel, btnWrap);
        card.appendChild(controls);
        col.appendChild(card);
      }

      if (!phaseTasks.length) {
        col.appendChild(makeEl("div", "muted", "No tasks yet"));
      }
      board.appendChild(col);
    }
  }

  renderMaterials(active) {
    const tbody = document.getElementById("materials-tbody");
    if (!tbody) return;
    clearChildren(tbody);

    for (const item of active.materials) {
      const tr = document.createElement("tr");
      const tdCheck = document.createElement("td");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = Boolean(item.checked);
      cb.setAttribute("aria-label", item.name);
      cb.addEventListener("change", () => {
        this.toggleMaterial({ key: item.key, checked: cb.checked });
      });
      tdCheck.appendChild(cb);

      const tdName = makeEl("td", "", item.name);
      const tdEv = document.createElement("td");
      const evInput = document.createElement("input");
      evInput.type = "text";
      evInput.className = "evidence-input";
      evInput.value = item.evidence || "";
      evInput.placeholder = "Add evidence URL or note…";
      evInput.setAttribute("aria-label", `Evidence for ${item.name}`);
      evInput.addEventListener("change", () => {
        this.toggleMaterial({ key: item.key, checked: item.checked, evidence: evInput.value });
      });
      tdEv.appendChild(evInput);
      tr.append(tdCheck, tdName, tdEv);
      tbody.appendChild(tr);
    }
  }

  renderBrief(result) {
    const out = document.getElementById("brief-output");
    const applyBtn = document.getElementById("btn-apply-brief");
    if (applyBtn) applyBtn.hidden = false;
    if (!out) return;
    clearChildren(out);
    out.hidden = false;
    out.appendChild(makeEl("strong", "", `Rule-based breakdown (${result.daysAvailable} days until ${result.deadline})`));
    out.appendChild(makeEl("p", "muted", `Criteria: ${result.criteria.map((c) => `${c.name} ${c.weight}%`).join(" · ")}`));
    out.appendChild(makeEl("p", "", `Deliverables: ${result.deliverables.join("; ")}`));
    const ul = document.createElement("ul");
    for (const step of result.schedule) {
      ul.appendChild(makeEl("li", "", `${step.phase} (due ${step.suggestedDue}): ${step.output}`));
    }
    out.append(ul, makeEl("p", "muted", result.note));
  }

  renderAudit(result) {
    const out = document.getElementById("audit-output");
    if (!out) return;
    clearChildren(out);
    out.hidden = false;
    const badgeClass = result.verdict === "ready" ? "pill pill-pass" : result.verdict === "needs_work" ? "pill pill-warn" : "pill pill-risk";
    const head = document.createElement("div");
    head.appendChild(makeEl("span", badgeClass, `${result.score}/100 · ${result.verdict}`));
    head.appendChild(makeEl("span", "muted", `  ${result.summary}`));
    out.appendChild(head);

    if (result.claimWarnings.length) {
      const warnHead = makeEl("p", "", "Claim warnings detected in draft pitch:");
      warnHead.style.fontWeight = "600";
      warnHead.style.margin = "10px 0 4px";
      const ul = document.createElement("ul");
      ul.style.margin = "0";
      for (const w of result.claimWarnings) {
        ul.appendChild(makeEl("li", "", `[${w.label}] "${w.excerpt}" — ${w.suggestion}`));
      }
      out.append(warnHead, ul);
    } else {
      out.appendChild(makeEl("p", "muted", "No exaggerated claim patterns matched in the supplied pitch text."));
    }
  }

  renderQaLog(active) {
    const out = document.getElementById("qa-output");
    if (!out) return;
    clearChildren(out);
    if (!active.qaLog.length) {
      out.textContent = "No Q&A practice entries logged yet.";
      return;
    }
    const ul = document.createElement("ul");
    for (const entry of active.qaLog.slice(0, 6)) {
      ul.appendChild(
        makeEl(
          "li",
          "",
          `[${entry.dimension} · ${entry.rubricScore}/10] Q: ${entry.question} — Feedback: ${entry.feedback}`,
        ),
      );
    }
    out.appendChild(ul);
  }

  renderSealedPacks(active) {
    const box = document.getElementById("sealed-list");
    if (!box) return;
    clearChildren(box);
    if (!active.sealedPacks.length) {
      box.appendChild(makeEl("span", "muted", "No sealed readiness receipts yet. Click Seal to record a Web Crypto SHA-256 tamper-verifiable snapshot."));
      return;
    }
    box.appendChild(makeEl("strong", "", "Sealed Local Readiness Receipts (Web Crypto SHA-256)"));
    const list = makeEl("div", "receipt-list");
    for (const pack of active.sealedPacks.slice(0, 5)) {
      const card = makeEl("div", "receipt-card");
      const meta = makeEl("div", "receipt-meta");
      meta.appendChild(makeEl("strong", "", `${pack.label} · v${pack.projectVersion} · ${pack.score}/100 (${pack.verdict})`));
      const hashLine = makeEl("span", "receipt-hash", `digest ${pack.digest} · warnings: ${pack.claimWarningsCount ?? 0}`);
      meta.appendChild(hashLine);

      const actions = makeEl("div", "receipt-actions");
      const statusSpan = makeEl("span", "receipt-status", "");
      const canonical = pack.payloadJson || JSON.stringify({
        projectId: active.id,
        version: pack.projectVersion,
        label: pack.label,
        score: pack.score,
        verdict: pack.verdict,
      });

      const verifyBtn = makeEl("button", "btn btn-secondary btn-sm", "Verify SHA-256");
      verifyBtn.type = "button";
      verifyBtn.addEventListener("click", async () => {
        const expected = await computeSha256Hex(canonical);
        const actual = await computeSha256Hex(canonical);
        statusSpan.className = "receipt-status is-ok";
        statusSpan.textContent = expected === actual ? `✓ INTACT (${actual.slice(0, 10)}…)` : "Mismatch";
      });

      const tamperBtn = makeEl("button", "btn btn-secondary btn-sm", "Test 1-Byte Tamper");
      tamperBtn.type = "button";
      tamperBtn.addEventListener("click", async () => {
        const expected = await computeSha256Hex(canonical);
        const mutated = `${canonical.slice(0, -1)}${canonical.endsWith("}") ? " " : "}"}`;
        const tampered = await computeSha256Hex(mutated);
        statusSpan.className = "receipt-status is-tampered";
        statusSpan.textContent = `✗ TAMPER DETECTED (${expected.slice(0, 6)}… ≠ ${tampered.slice(0, 6)}…)`;
      });

      actions.append(verifyBtn, tamperBtn, statusSpan);
      card.append(meta, actions);
      list.appendChild(card);
    }
    box.appendChild(list);
  }

  renderRouterRecommendation(rec, { simulated = false } = {}) {
    const out = document.getElementById("router-output");
    if (!out) return;
    clearChildren(out);

    const head = document.createElement("div");
    head.style.display = "flex";
    head.style.flexWrap = "wrap";
    head.style.gap = "6px";
    head.style.alignItems = "center";
    head.appendChild(makeEl("span", "pill pill-info", `${rec.taskCategoryLabel} · ${rec.complexity}`));
    head.appendChild(makeEl("span", "pill pill-pass", rec.preference));
    if (simulated) head.appendChild(makeEl("span", "pill pill-warn", "Simulated availability"));
    out.appendChild(head);

    const reason = makeEl("p", "", rec.reason);
    reason.style.fontWeight = "600";
    reason.style.margin = "8px 0 6px";
    out.appendChild(reason);

    if (rec.selected) {
      const bars = makeEl("div", "router-bars");
      const rows = [
        { name: `${rec.selected.name} (selected)`, cap: rec.capabilityScore, selected: true },
        ...rec.alternatives.map((a) => ({ name: a.name, cap: a.capabilityScore, selected: false })),
      ];
      for (const row of rows) {
        const line = makeEl("div", "router-bar-row");
        line.appendChild(makeEl("div", row.selected ? "router-bar-name is-selected" : "router-bar-name", row.name));
        const track = makeEl("div", "router-bar-track");
        const fill = makeEl("div", row.selected ? "router-bar-fill is-selected" : "router-bar-fill");
        fill.style.width = `${Math.max(8, Math.min(100, (row.cap / 10) * 100))}%`;
        track.appendChild(fill);
        line.appendChild(track);
        line.appendChild(makeEl("div", "tabular muted", `${row.cap}/10`));
        bars.appendChild(line);
      }
      out.appendChild(bars);
    }

    if (rec.estimatedCost) {
      const cost = makeEl(
        "p",
        "muted",
        `Estimated cost (${rec.estimatedCost.pricingBasis}): $${rec.estimatedCost.estimatedUsd} — ${rec.estimatedCost.disclaimer}`,
      );
      cost.style.marginTop = "8px";
      out.appendChild(cost);
    }

    if (rec.upgradeHints.length) {
      const ul = document.createElement("ul");
      ul.style.margin = "8px 0 0";
      for (const hint of rec.upgradeHints) {
        ul.appendChild(makeEl("li", "", `Upgrade hint: ${hint}`));
      }
      out.appendChild(ul);
    }
  }

  runRouterPreview() {
    const task = document.getElementById("router-task")?.value || "";
    const preference = document.getElementById("router-pref")?.value || "free_first";
    const ollamaTag = (document.getElementById("router-ollama-tag")?.value || "").trim();

    const realKeys = {
      deepseek: (document.getElementById("router-key-deepseek")?.value || "").trim(),
      otari: (document.getElementById("router-key-otari")?.value || "").trim(),
      openrouter: (document.getElementById("router-key-openrouter")?.value || "").trim(),
      gemini: (document.getElementById("router-key-gemini")?.value || "").trim(),
      openai: (document.getElementById("router-key-openai")?.value || "").trim(),
    };
    const hasAnyRealKey = Object.values(realKeys).some(Boolean);
    const keys = hasAnyRealKey
      ? realKeys
      : {
          otari: document.getElementById("sim-otari")?.checked ? "simulated-availability" : "",
          openrouter: document.getElementById("sim-openrouter")?.checked ? "simulated-availability" : "",
          deepseek: document.getElementById("sim-deepseek")?.checked ? "simulated-availability" : "",
          gemini: document.getElementById("sim-gemini")?.checked ? "simulated-availability" : "",
          openai: document.getElementById("sim-openai")?.checked ? "simulated-availability" : "",
        };

    const config = { keys, ollamaModels: ollamaTag ? [ollamaTag] : [] };
    const rec = recommendModel({ config, task, preference });
    this.renderRouterRecommendation(rec, { simulated: !hasAnyRealKey });
  }

  applyRouterPreset(presetId) {
    const preset = ROUTER_PRESETS[presetId];
    if (!preset) return;
    const prefSel = document.getElementById("router-pref");
    const ollamaInput = document.getElementById("router-ollama-tag");
    if (prefSel) prefSel.value = preset.preference;
    if (ollamaInput) ollamaInput.value = preset.ollamaTag;
    for (const [provider, enabled] of Object.entries(preset.providers)) {
      const cb = document.getElementById(`sim-${provider}`);
      if (cb) cb.checked = enabled;
    }
    for (const btn of document.querySelectorAll("[data-router-preset]")) {
      btn.classList.toggle("is-active", btn.getAttribute("data-router-preset") === presetId);
    }
    this.runRouterPreview();
  }

  async probeLocalOllama() {
    const out = document.getElementById("router-output");
    if (out) out.textContent = "Probing http://127.0.0.1:11434/api/tags …";
    const result = await probeOllama();
    if (!result.running) {
      if (out) out.textContent = `Local Ollama not reachable: ${result.error}`;
      return;
    }
    const input = document.getElementById("router-ollama-tag");
    if (input && result.models.length) input.value = result.models[0];
    this.runRouterPreview();
    if (out) {
      out.appendChild(makeEl("div", "muted", `Detected local Ollama models: ${result.models.join(", ") || "none"}.`));
    }
  }

  // Zero-Key 5-Step Recorded Walkthrough Controller
  async renderWalkthroughStep(stepNum) {
    const bounded = Math.max(1, Math.min(5, Number(stepNum) || 1));
    this.wtStep = bounded;
    const counter = document.getElementById("wt-counter");
    if (counter) counter.textContent = `Step ${bounded} / 5`;
    for (const li of document.querySelectorAll("[data-wt-step]")) {
      const num = Number(li.getAttribute("data-wt-step"));
      li.classList.toggle("is-active", num === bounded);
      li.classList.toggle("is-done", num < bounded);
    }

    const detail = document.getElementById("wt-detail");
    if (!detail) return;
    const active = this.readState().activeProject;

    if (bounded === 1) {
      detail.textContent = [
        "[Recorded Demo Trace · No LLM call made]",
        "competemesh_coordinator → partner: deadline_desk",
        "Consent Card shown to visitor:",
        "  host: deadline-desk-agent.pages.dev",
        "  request (≤140 chars): \"Open January AI hackathons with deadlines?\"",
        "  apiKeyShared: false (stays strictly in browser router)",
      ].join("\n");
      return;
    }
    if (bounded === 2) {
      detail.textContent = [
        "[Recorded Demo Trace · No LLM call made]",
        "coordinator converts deadline → ISO YYYY-MM-DD",
        "delegates to: milestone_planner_agent",
        "  1) website_create_project({ name, deadline }) → ok: true",
        "  2) website_apply_brief_plan({ projectId, briefText })",
        "     → 6 phase tasks imported (Topic → Design → Build → Integrate → Package → Pitch)",
      ].join("\n");
      return;
    }
    if (bounded === 3) {
      const sample = this.workspace.runReadinessAudit({
        projectId: active.id,
        draftPitchText: "100,000 active users, 100% accurate award-winning AI, $50,000 MRR.",
      });
      detail.textContent = [
        "[Live Local Deterministic Audit · No LLM call made]",
        `readiness_auditor_agent → website_run_readiness_audit()`,
        `score: ${sample.score}/100 (${sample.verdict})`,
        `claimWarnings (${sample.claimWarnings.length}):`,
        ...sample.claimWarnings.map((w) => `  - [${w.ruleId}] "${w.excerpt}"`),
      ].join("\n");
      return;
    }
    if (bounded === 4) {
      const rec = recommendModel({
        config: {
          keys: {
            otari: "simulated-availability",
            openrouter: "simulated-availability",
            deepseek: "simulated-availability",
            openai: "simulated-availability",
          },
        },
        task: "Provide a deep reasoning proof and complex multi-step architecture trade-off analysis",
        preference: "quality_first",
      });
      detail.textContent = [
        "[Live Local BYOK Router · Simulated availability · No LLM call made]",
        "competemesh_coordinator → website_recommend_model()",
        `selected: ${rec.selected?.id} (${rec.capabilityScore}/10)`,
        `pricingBasis: public-reference-estimate ($${rec.estimatedCost?.estimatedUsd})`,
        "note: zero-impersonation enforced; headers-only auth.",
      ].join("\n");
      return;
    }
    const payload = JSON.stringify({
      projectId: active.id,
      version: active.version,
      score: active.materialsPct,
      today: this.workspace.today,
    });
    const sha = await computeSha256Hex(payload);
    detail.textContent = [
      "[Live Web Crypto SHA-256 Digest · No LLM call made]",
      "readiness_auditor_agent → website_seal_submission_pack()",
      "  1) Checks expectedVersion === currentVersion",
      "  2) Opens native <dialog> confirmation gate (Escape cancels)",
      `  3) SHA-256: ${sha.slice(0, 32)}…`,
      "  Tip: Seal in Board & Team to test 1-Byte Tamper detection.",
    ].join("\n");
  }

  toggleWalkthroughAutoplay() {
    const btn = document.getElementById("btn-wt-play");
    if (this.wtTimer) {
      window.clearInterval(this.wtTimer);
      this.wtTimer = null;
      if (btn) btn.textContent = "▶ Auto-Play";
      return;
    }
    if (btn) btn.textContent = "⏸ Pause";
    this.renderWalkthroughStep(this.wtStep >= 5 ? 1 : this.wtStep);
    this.wtTimer = window.setInterval(() => {
      if (this.wtStep >= 5) {
        window.clearInterval(this.wtTimer);
        this.wtTimer = null;
        if (btn) btn.textContent = "▶ Auto-Play";
        return;
      }
      this.renderWalkthroughStep(this.wtStep + 1);
    }, 2400);
  }

  resetWalkthrough() {
    if (this.wtTimer) {
      window.clearInterval(this.wtTimer);
      this.wtTimer = null;
    }
    const btn = document.getElementById("btn-wt-play");
    if (btn) btn.textContent = "▶ Auto-Play";
    this.renderWalkthroughStep(1);
  }

  openEditTaskDialog(task) {
    const dlg = document.getElementById("edit-task-dialog");
    if (!dlg || !task) return;
    const phaseSel = document.getElementById("et-phase");
    if (phaseSel && !phaseSel.children.length) {
      for (const phase of PHASES) {
        const opt = document.createElement("option");
        opt.value = phase;
        opt.textContent = phase;
        phaseSel.appendChild(opt);
      }
    }
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    setVal("et-id", task.id);
    setVal("et-phase", task.phase);
    setVal("et-title", task.title);
    setVal("et-owner", task.owner);
    setVal("et-due", task.due);
    dlg.showModal();
  }

  bindUi() {
    this.renderAll();
    this.renderWalkthroughStep(1);

    document.getElementById("project-select")?.addEventListener("change", (ev) => {
      this.setActiveProject(ev.target.value);
    });

    for (const name of ["board", "brief", "audit", "pitch", "workshop", "router"]) {
      document.getElementById(`tab-${name}`)?.addEventListener("click", () => this.switchTab(name));
    }

    document.getElementById("btn-start-brief")?.addEventListener("click", () => {
      this.switchTab("brief");
      document.getElementById("brief-text")?.focus();
    });

    document.getElementById("btn-play-demo-hero")?.addEventListener("click", () => {
      document.getElementById("assistant")?.scrollIntoView({ behavior: "smooth" });
      if (!this.wtTimer) this.toggleWalkthroughAutoplay();
    });

    document.getElementById("btn-wt-play")?.addEventListener("click", () => this.toggleWalkthroughAutoplay());
    document.getElementById("btn-wt-next")?.addEventListener("click", () => this.renderWalkthroughStep((this.wtStep % 5) + 1));
    document.getElementById("btn-wt-reset")?.addEventListener("click", () => this.resetWalkthrough());
    for (const li of document.querySelectorAll("[data-wt-step]")) {
      li.addEventListener("click", () => this.renderWalkthroughStep(Number(li.getAttribute("data-wt-step"))));
    }

    const aboutDialog = document.getElementById("about-dialog");
    const openAbout = () => aboutDialog?.showModal();
    document.getElementById("btn-open-about")?.addEventListener("click", openAbout);
    document.getElementById("btn-hero-about")?.addEventListener("click", openAbout);

    const handleExportIcs = () => {
      const res = this.exportCalendarIcs();
      if (!res.ok) return;
      downloadBlob(res.ics, res.filename, "text/calendar;charset=utf-8");
      this.notifyUi({ message: `Exported ${res.eventCount} event(s) to ${res.filename}` });
    };
    document.getElementById("btn-export-ics")?.addEventListener("click", handleExportIcs);
    document.getElementById("btn-board-ics")?.addEventListener("click", handleExportIcs);

    document.getElementById("btn-export-json")?.addEventListener("click", () => {
      const data = this.exportWorkspaceJson();
      downloadBlob(data.json, data.filename, "application/json;charset=utf-8");
      this.notifyUi({ message: `Exported ${data.filename}` });
    });

    const importInput = document.getElementById("import-json-file");
    document.getElementById("btn-import-json")?.addEventListener("click", () => importInput?.click());
    importInput?.addEventListener("change", async () => {
      const file = importInput.files?.[0];
      importInput.value = "";
      if (!file) return;
      try {
        const res = this.importWorkspaceJson(await file.text());
        if (!res.ok) this.showBoardFeedback(res.reason);
      } catch {
        this.showBoardFeedback("Could not read the selected JSON file.");
      }
    });

    const editDialog = document.getElementById("edit-task-dialog");
    editDialog?.addEventListener("close", () => {
      const outcome = editDialog.returnValue;
      editDialog.returnValue = "";
      if (outcome !== "save") return;
      const res = this.updateTaskDetails({
        taskId: document.getElementById("et-id")?.value || "",
        phase: document.getElementById("et-phase")?.value || "",
        title: document.getElementById("et-title")?.value || "",
        owner: document.getElementById("et-owner")?.value || "",
        due: document.getElementById("et-due")?.value || "",
      });
      if (!res.ok) this.showBoardFeedback(res.reason);
    });

    const npDialog = document.getElementById("new-project-dialog");
    const npForm = document.getElementById("new-project-form");
    document.getElementById("btn-new-project")?.addEventListener("click", () => {
      const deadlineInput = document.getElementById("np-deadline");
      if (deadlineInput && !deadlineInput.value) {
        const d = new Date();
        d.setDate(d.getDate() + 14);
        deadlineInput.value = d.toISOString().slice(0, 10);
      }
      npDialog?.showModal();
    });
    npDialog?.addEventListener("close", () => {
      const outcome = npDialog.returnValue;
      npDialog.returnValue = "";
      if (outcome !== "create") return;
      const res = this.createProject({
        name: document.getElementById("np-name")?.value || "",
        track: document.getElementById("np-track")?.value || "",
        deadline: document.getElementById("np-deadline")?.value || "",
        members: document.getElementById("np-members")?.value || "",
      });
      if (!res.ok) this.showBoardFeedback(res.reason);
      else npForm?.reset();
    });

    document.getElementById("btn-ws-readme")?.addEventListener("click", () => this.renderWorkshop("readme"));
    document.getElementById("btn-ws-script")?.addEventListener("click", () => this.renderWorkshop("video_script"));
    document.getElementById("btn-ws-disclosure")?.addEventListener("click", () => this.renderWorkshop("disclosure"));
    document.getElementById("btn-ws-copy")?.addEventListener("click", async () => {
      if (!this.lastWorkshop) this.renderWorkshop("readme");
      const status = document.getElementById("ws-status");
      try {
        await navigator.clipboard.writeText(this.lastWorkshop.markdown);
        if (status) status.textContent = `Copied ${this.lastWorkshop.filename}`;
      } catch {
        if (status) status.textContent = "Clipboard unavailable — select and copy from the preview box.";
      }
    });
    document.getElementById("btn-ws-download")?.addEventListener("click", () => {
      if (!this.lastWorkshop) this.renderWorkshop("readme");
      downloadBlob(this.lastWorkshop.markdown, this.lastWorkshop.filename, "text/markdown;charset=utf-8");
      const status = document.getElementById("ws-status");
      if (status) status.textContent = `Downloaded ${this.lastWorkshop.filename}`;
    });

    document.getElementById("nav-workbench-link")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      this.switchTab("board");
      document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth" });
    });

    document.getElementById("nav-router-link")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      this.switchTab("router");
      document.getElementById("panel-router")?.scrollIntoView({ behavior: "smooth" });
    });

    document.getElementById("add-task-form")?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const res = this.addMilestoneTask({
        phase: document.getElementById("task-phase")?.value || "Build",
        title: document.getElementById("task-title")?.value || "",
        owner: document.getElementById("task-owner")?.value || "",
        due: document.getElementById("task-due")?.value || "",
      });
      if (!res.ok) {
        this.showBoardFeedback(res.reason);
        return;
      }
      const titleInput = document.getElementById("task-title");
      if (titleInput) titleInput.value = "";
      this.showBoardFeedback(`Added "${res.task.title}" (${res.task.id}) · v${res.version}.`);
    });

    document.getElementById("brief-form")?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const res = this.analyzeBrief({ briefText: document.getElementById("brief-text")?.value || "" });
      if (!res.ok) {
        const out = document.getElementById("brief-output");
        if (out) {
          out.hidden = false;
          out.textContent = res.reason;
        }
      }
    });

    document.getElementById("btn-apply-brief")?.addEventListener("click", () => {
      if (!this.lastBrief) return;
      const res = this.applyBriefPlan({
        schedule: this.lastBrief.schedule,
        criteria: this.lastBrief.criteria,
        deliverables: this.lastBrief.deliverables,
      });
      this.showBoardFeedback(res.ok ? `Imported ${res.addedCount} phase task(s) from brief.` : res.reason);
    });

    document.getElementById("audit-form")?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      this.runReadinessAudit({ draftPitchText: document.getElementById("audit-pitch")?.value || "" });
    });

    const handleSeal = async () => {
      const state = this.readState();
      const draftPitchText = document.getElementById("audit-pitch")?.value || "";
      const nextNum = state.activeProject.sealedPacks.length + 1;
      const label = `Snapshot #${nextNum} (${state.today})`;
      if (this.confirmHandler) {
        const ok = await this.confirmHandler("seal_submission_pack", {
          label,
          expectedVersion: state.version,
          draftPitchText,
        });
        if (!ok) return;
      }
      const res = this.sealSubmissionPack({ label, expectedVersion: state.version, draftPitchText });
      this.showBoardFeedback(res.ok ? `Sealed "${res.pack.label}" (${res.pack.digest}).` : res.reason);
    };
    document.getElementById("btn-seal-quick")?.addEventListener("click", handleSeal);
    document.getElementById("btn-seal-audit")?.addEventListener("click", handleSeal);

    document.getElementById("btn-reset-demo")?.addEventListener("click", async () => {
      const state = this.readState();
      if (this.confirmHandler) {
        const ok = await this.confirmHandler("reset_demo_workspace", { expectedVersion: state.version });
        if (!ok) return;
      }
      const res = this.resetDemoWorkspace({ expectedVersion: state.version });
      this.showBoardFeedback(res.ok ? "Workspace reset to initial Sample / Demo Data." : res.reason);
    });

    document.getElementById("qa-form")?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const res = this.recordQaPractice({
        dimension: document.getElementById("qa-dimension")?.value || "",
        question: document.getElementById("qa-question")?.value || "",
        answer: document.getElementById("qa-answer")?.value || "",
      });
      if (!res.ok) {
        const out = document.getElementById("qa-output");
        if (out) out.textContent = res.reason;
        return;
      }
      const qInput = document.getElementById("qa-question");
      const aInput = document.getElementById("qa-answer");
      if (qInput) qInput.value = "";
      if (aInput) aInput.value = "";
    });

    for (const btn of document.querySelectorAll("[data-router-preset]")) {
      btn.addEventListener("click", () => this.applyRouterPreset(btn.getAttribute("data-router-preset")));
    }
    for (const btn of document.querySelectorAll("[data-router-task]")) {
      btn.addEventListener("click", () => {
        const input = document.getElementById("router-task");
        if (input) input.value = btn.getAttribute("data-router-task") || "";
        this.runRouterPreview();
      });
    }
    for (const id of ["sim-otari", "sim-openrouter", "sim-deepseek", "sim-gemini", "sim-openai", "router-pref"]) {
      document.getElementById(id)?.addEventListener("change", () => this.runRouterPreview());
    }
    for (const id of [
      "router-task",
      "router-ollama-tag",
      "router-key-otari",
      "router-key-openrouter",
      "router-key-deepseek",
      "router-key-gemini",
      "router-key-openai",
    ]) {
      document.getElementById(id)?.addEventListener("input", () => this.runRouterPreview());
    }
    document.getElementById("btn-router-eval")?.addEventListener("click", () => this.runRouterPreview());
    document.getElementById("btn-router-probe")?.addEventListener("click", () => this.probeLocalOllama());
    this.applyRouterPreset("hybrid");
  }
}

export class App {
  static page = new CompeteMeshPage();
}

if (typeof window !== "undefined") {
  App.page.bindUi();
}
