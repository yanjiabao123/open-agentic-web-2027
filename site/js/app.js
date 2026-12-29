// Browser page controller for CompeteMesh.
// Manual UI controls and site-actions.js both call the exact same methods on App.page.
import { PHASES } from "./data.js";
import { CompeteMeshWorkspace } from "./workspace.js";
import { probeOllama, recommendModel } from "../vendor/byok-smart-router/index.js";

const STORAGE_KEY = "competemesh.state.v1";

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

class CompeteMeshPage {
  constructor() {
    this.workspace = new CompeteMeshWorkspace({
      today: "2026-12-29",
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
  }

  readState(projectId = "") {
    return this.workspace.readState(projectId);
  }

  setActiveProject(projectId) {
    return this.workspace.setActiveProject(projectId);
  }

  analyzeBrief(args = {}) {
    const result = this.workspace.analyzeBrief(args);
    if (result.ok) {
      this.lastBrief = result;
      if (typeof window !== "undefined") this.renderBrief(result);
    }
    return result;
  }

  addMilestoneTask(args = {}) {
    return this.workspace.addMilestoneTask(args);
  }

  updateTaskStatus(args = {}) {
    return this.workspace.updateTaskStatus(args);
  }

  toggleMaterial(args = {}) {
    return this.workspace.toggleMaterial(args);
  }

  updateRaciCell(args = {}) {
    return this.workspace.updateRaciCell(args);
  }

  buildWorkshopMarkdown(args = {}) {
    return this.workspace.buildWorkshopMarkdown(args);
  }

  runReadinessAudit(args = {}) {
    const result = this.workspace.runReadinessAudit(args);
    if (result.ok) {
      this.lastAudit = result;
      if (typeof window !== "undefined") this.renderAudit(result);
    }
    return result;
  }

  recordQaPractice(args = {}) {
    return this.workspace.recordQaPractice(args);
  }

  checkSealSubmission(args = {}) {
    return this.workspace.checkSealSubmission(args);
  }

  sealSubmissionPack(args = {}) {
    return this.workspace.sealSubmissionPack(args);
  }

  checkResetWorkspace(args = {}) {
    return this.workspace.checkResetWorkspace(args);
  }

  resetDemoWorkspace(args = {}) {
    return this.workspace.resetDemoWorkspace(args);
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
    if (dueInput && !dueInput.value) {
      dueInput.value = active.deadline;
    }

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
    setText("metric-members", `${active.members.length} sample members`);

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

  renderCharts(active) {
    if (typeof document.createElementNS !== "function") return;
    const svgNS = "http://www.w3.org/2000/svg";
    const svgEl = (tag, attrs = {}) => {
      const el = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
      }
      return el;
    };

    // 1. 4-Dimension Rubric Radar SVG
    const radarBox = document.getElementById("chart-radar");
    if (radarBox) {
      clearChildren(radarBox);
      const width = 340;
      const height = 230;
      const cx = width / 2;
      const cy = height / 2;
      const maxR = 72;
      const svg = svgEl("svg", { width, height, viewBox: `0 0 ${width} ${height}`, style: "max-width:100%;height:auto;", role: "img", "aria-label": "Sample rubric self-check radar chart" });
      for (const ratio of [0.33, 0.66, 1]) {
        const r = maxR * ratio;
        svg.appendChild(svgEl("polygon", {
          points: `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`,
          fill: "none",
          stroke: "#cbd5e1",
          "stroke-width": 1,
        }));
      }
      svg.appendChild(svgEl("line", { x1: cx, y1: cy - maxR, x2: cx, y2: cy + maxR, stroke: "#cbd5e1", "stroke-width": 1 }));
      svg.appendChild(svgEl("line", { x1: cx - maxR, y1: cy, x2: cx + maxR, y2: cy, stroke: "#cbd5e1", "stroke-width": 1 }));

      const scores = active.rubric.slice(0, 4).map((r) => Math.max(0, Math.min(100, Number(r.selfScore) || 0)) / 100);
      while (scores.length < 4) scores.push(0.5);
      const pts = [
        `${cx},${(cy - maxR * scores[0]).toFixed(1)}`,
        `${(cx + maxR * scores[1]).toFixed(1)},${cy}`,
        `${cx},${(cy + maxR * scores[2]).toFixed(1)}`,
        `${(cx - maxR * scores[3]).toFixed(1)},${cy}`,
      ];
      svg.appendChild(svgEl("polygon", {
        points: pts.join(" "),
        fill: "rgba(29, 78, 216, 0.2)",
        stroke: "#1d4ed8",
        "stroke-width": 2,
      }));
      const labels = [
        { x: cx, y: cy - maxR - 12, text: `Tech (${active.rubric[0]?.selfScore ?? 0})`, anchor: "middle" },
        { x: cx + maxR + 8, y: cy + 4, text: `Design (${active.rubric[1]?.selfScore ?? 0})`, anchor: "start" },
        { x: cx, y: cy + maxR + 18, text: `Impact (${active.rubric[2]?.selfScore ?? 0})`, anchor: "middle" },
        { x: cx - maxR - 8, y: cy + 4, text: `Idea (${active.rubric[3]?.selfScore ?? 0})`, anchor: "end" },
      ];
      for (const lbl of labels) {
        const text = svgEl("text", { x: lbl.x, y: lbl.y, "text-anchor": lbl.anchor, fill: "#334155", "font-size": 11, "font-weight": 600 });
        text.textContent = lbl.text;
        svg.appendChild(text);
      }
      radarBox.appendChild(svg);
    }

    // 2. Deliverable Readiness Donut SVG
    const donutBox = document.getElementById("chart-donut");
    if (donutBox) {
      clearChildren(donutBox);
      const r = 64;
      const circumference = 2 * Math.PI * r;
      const pct = Math.max(0, Math.min(100, active.materialsPct));
      const dashOffset = circumference * (1 - pct / 100);
      const svg = svgEl("svg", { width: 220, height: 220, viewBox: "0 0 220 220", role: "img", "aria-label": `Deliverable readiness ${pct}%` });
      svg.appendChild(svgEl("circle", { cx: 110, cy: 104, r, fill: "none", stroke: "#e2e8f0", "stroke-width": 16 }));
      svg.appendChild(svgEl("circle", {
        cx: 110,
        cy: 104,
        r,
        fill: "none",
        stroke: pct >= 85 ? "#047857" : pct >= 50 ? "#1d4ed8" : "#b45309",
        "stroke-width": 16,
        "stroke-linecap": "round",
        "stroke-dasharray": circumference.toFixed(2),
        "stroke-dashoffset": dashOffset.toFixed(2),
        transform: "rotate(-90 110 104)",
      }));
      const big = svgEl("text", { x: 110, y: 102, "text-anchor": "middle", fill: "#0f172a", "font-size": 28, "font-weight": 700 });
      big.textContent = `${pct}%`;
      const sub = svgEl("text", { x: 110, y: 124, "text-anchor": "middle", fill: "#475569", "font-size": 12 });
      sub.textContent = "Checklist ready";
      const foot = svgEl("text", { x: 110, y: 200, "text-anchor": "middle", fill: "#475569", "font-size": 12 });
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
      const phaseTasks = active.tasks.filter((t) => t.phase === phase);
      col.appendChild(makeEl("h3", "", `${phase} (${phaseTasks.length})`));

      for (const task of phaseTasks) {
        const isOverdue = task.status !== "done" && task.due < this.workspace.today;
        const card = makeEl("div", isOverdue ? "task-card overdue" : "task-card");
        card.appendChild(makeEl("div", "", task.title));
        card.appendChild(makeEl("div", "task-meta", `${task.owner} · Due ${task.due}${isOverdue ? " · Overdue" : ""}`));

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
        controls.appendChild(sel);
        card.appendChild(controls);
        col.appendChild(card);
      }

      if (!phaseTasks.length) {
        col.appendChild(makeEl("div", "muted", "No tasks"));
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
      const tdEv = makeEl("td", "", item.evidence || "No evidence noted yet");
      tr.append(tdCheck, tdName, tdEv);
      tbody.appendChild(tr);
    }
  }

  renderBrief(result) {
    const out = document.getElementById("brief-output");
    if (!out) return;
    clearChildren(out);
    out.hidden = false;
    out.appendChild(makeEl("strong", "", `Rule-based breakdown (${result.daysAvailable} days until ${result.deadline})`));

    const critList = makeEl("p", "muted", `Criteria: ${result.criteria.map((c) => `${c.name} ${c.weight}%`).join(" · ")}`);
    const deliv = makeEl("p", "", `Deliverables: ${result.deliverables.join("; ")}`);
    const ul = document.createElement("ul");
    for (const step of result.schedule) {
      ul.appendChild(makeEl("li", "", `${step.phase} (due ${step.suggestedDue}): ${step.output}`));
    }
    out.append(critList, deliv, ul, makeEl("p", "muted", result.note));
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
      const ul = document.createElement("ul");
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
      const li = makeEl(
        "li",
        "",
        `[${entry.dimension} · ${entry.rubricScore}/10] Q: ${entry.question} — Feedback: ${entry.feedback}`,
      );
      ul.appendChild(li);
    }
    out.appendChild(ul);
  }

  renderSealedPacks(active) {
    const box = document.getElementById("sealed-list");
    if (!box) return;
    clearChildren(box);
    if (!active.sealedPacks.length) {
      box.textContent = "No sealed readiness snapshots yet.";
      return;
    }
    box.appendChild(makeEl("strong", "", "Sealed local readiness snapshots:"));
    const ul = document.createElement("ul");
    for (const pack of active.sealedPacks.slice(0, 5)) {
      ul.appendChild(
        makeEl(
          "li",
          "",
          `${pack.label} · v${pack.projectVersion} · ${pack.score}/100 (${pack.verdict}) · digest ${pack.digest}`,
        ),
      );
    }
    box.appendChild(ul);
  }

  runRouterPreview() {
    const task = document.getElementById("router-task")?.value || "";
    const preference = document.getElementById("router-pref")?.value || "free_first";
    const ollamaTag = (document.getElementById("router-ollama-tag")?.value || "").trim();
    const config = {
      keys: {
        deepseek: (document.getElementById("router-key-deepseek")?.value || "").trim(),
        otari: (document.getElementById("router-key-otari")?.value || "").trim(),
        gemini: (document.getElementById("router-key-gemini")?.value || "").trim(),
      },
      ollamaModels: ollamaTag ? [ollamaTag] : [],
    };
    const rec = recommendModel({ config, task, preference });
    const out = document.getElementById("router-output");
    if (!out) return;
    clearChildren(out);
    out.appendChild(makeEl("div", "", `Category: ${rec.taskCategoryLabel} · Complexity: ${rec.complexity} · Strategy: ${rec.preference}`));
    const reason = makeEl("p", "", rec.reason);
    reason.style.fontWeight = "600";
    out.appendChild(reason);
    if (rec.estimatedCost) {
      out.appendChild(
        makeEl(
          "div",
          "muted",
          `Estimated cost (${rec.estimatedCost.pricingBasis}): $${rec.estimatedCost.estimatedUsd} — ${rec.estimatedCost.disclaimer}`,
        ),
      );
    }
    if (rec.alternatives.length) {
      out.appendChild(
        makeEl(
          "div",
          "muted",
          `Alternatives: ${rec.alternatives.map((a) => `${a.name} (${a.capabilityScore}/10, rank ${a.rankScore})`).join(" | ")}`,
        ),
      );
    }
    if (rec.upgradeHints.length) {
      const ul = document.createElement("ul");
      for (const hint of rec.upgradeHints) {
        ul.appendChild(makeEl("li", "", `Upgrade hint: ${hint}`));
      }
      out.appendChild(ul);
    }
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
    if (input && result.models.length) {
      input.value = result.models[0];
    }
    this.runRouterPreview();
    if (out) {
      out.appendChild(
        makeEl("div", "muted", `Detected local Ollama models: ${result.models.join(", ") || "none"}.`),
      );
    }
  }

  bindUi() {
    this.renderAll();

    document.getElementById("project-select")?.addEventListener("change", (ev) => {
      this.setActiveProject(ev.target.value);
    });

    for (const name of ["board", "brief", "audit", "pitch", "workshop", "router"]) {
      document.getElementById(`tab-${name}`)?.addEventListener("click", () => this.switchTab(name));
    }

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
      const blob = new Blob([this.lastWorkshop.markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = this.lastWorkshop.filename;
      a.click();
      URL.revokeObjectURL(url);
      const status = document.getElementById("ws-status");
      if (status) status.textContent = `Downloaded ${this.lastWorkshop.filename}`;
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

    document.getElementById("audit-form")?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      this.runReadinessAudit({ draftPitchText: document.getElementById("audit-pitch")?.value || "" });
    });

    const handleSeal = () => {
      const state = this.readState();
      const label = `Manual snapshot (${state.today})`;
      const res = this.sealSubmissionPack({ label, expectedVersion: state.version });
      this.showBoardFeedback(res.ok ? `Sealed "${res.pack.label}" (${res.pack.digest}).` : res.reason);
      this.switchTab("board");
    };
    document.getElementById("btn-seal-quick")?.addEventListener("click", handleSeal);
    document.getElementById("btn-seal-audit")?.addEventListener("click", handleSeal);

    document.getElementById("btn-reset-demo")?.addEventListener("click", () => {
      const state = this.readState();
      if (typeof window !== "undefined" && !window.confirm("Reset workspace back to initial Sample / Demo Data?")) {
        return;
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

    document.getElementById("btn-router-eval")?.addEventListener("click", () => this.runRouterPreview());
    document.getElementById("btn-router-probe")?.addEventListener("click", () => this.probeLocalOllama());
  }
}

export class App {
  static page = new CompeteMeshPage();
}

if (typeof window !== "undefined") {
  App.page.bindUi();
}
