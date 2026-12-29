// Public Sample / Demo Data and deterministic rubric/audit templates for CompeteMesh.
// Every sample project, team member, task, and score below is explicitly synthetic demo data.

export const PHASES = Object.freeze(["Topic", "Design", "Build", "Integrate", "Package", "Pitch"]);

export const PHASE_WEIGHTS = Object.freeze([
  { name: "Topic", ratio: 0.1, output: "Problem statement and rubric breakdown" },
  { name: "Design", ratio: 0.15, output: "Architecture, schema, and UX wireframes" },
  { name: "Build", ratio: 0.35, output: "Working browser app and agent actions" },
  { name: "Integrate", ratio: 0.1, output: "Conformance checks and end-to-end tests" },
  { name: "Package", ratio: 0.2, output: "README, screenshots, demo video, and manifest" },
  { name: "Pitch", ratio: 0.1, output: "2-minute script and Q&A defense notes" },
]);

export const REQUIRED_ROLES = Object.freeze([
  { role: "Product Lead", need: 1 },
  { role: "Frontend Engineer", need: 1 },
  { role: "Agent / Systems Engineer", need: 1 },
  { role: "Designer / Docs", need: 1 },
]);

export const CLAIM_AUDIT_RULES = Object.freeze([
  {
    id: "fake_users",
    label: "Unverified user/growth claim",
    pattern: /\b(\d[\d,]*\+?\s*(?:active\s+)?(?:users|customers|teams|downloads)|(?:a\s+)?million\s+users|100k\b|1m\b)\b/i,
    suggestion: "Replace with verified numbers, or explicitly label illustrative figures as Sample / Demo Data.",
  },
  {
    id: "absolute_guarantee",
    label: "Overstated accuracy or guarantee",
    pattern: /\b(100%\s*accurate|guaranteed\s+(?:to\s+)?win|zero\s+(?:bugs|errors|hallucinations)|never\s+fails|completely\s+flawless)\b/i,
    suggestion: "State concrete tested behavior and known boundaries instead of absolute guarantees.",
  },
  {
    id: "revenue_claim",
    label: "Unverified revenue or funding claim",
    pattern: /(\$\s*\d[\d,]*(?:\.\d+)?\s*(?:k|m|b)?\s*(?:mrr|arr|revenue|raised)\b|\bprofitable\s+startup\b)/i,
    suggestion: "Remove unverified commercial metrics; focus on the working demo and cost model.",
  },
  {
    id: "award_claim",
    label: "Premature award claim",
    pattern: /\b(award[- ]winning|1st\s+place\s+winner|champion\s+app)\b/i,
    suggestion: "If a prior submission is still under review, state 'submitted / under review' instead.",
  },
]);

export const SITE_FACTS = Object.freeze({
  productName: "CompeteMesh",
  isDemoSite: true,
  dataNotice: "All preloaded projects, teams, milestones, and readiness audits are synthetic Sample / Demo Data stored only in your browser tab or localStorage.",
  limitations: [
    "No server-side backend, login, cloud sync, or real payment processing.",
    "No real judging submissions are sent to Devpost or external platforms from this page.",
    "No automated background polling or push reminders after the browser tab closes.",
    "BYOK API keys stay in browser memory/storage and are sent only to the provider you choose.",
  ],
  originHistoryNote: "Upgraded from a single-file Chinese rule-engine prototype (Saiyou, submitted to the 9th Chuanzhi Cup, under review with no awards, zero real users or revenue) into an English Open Agentic Website.",
  linkedPeers: [
    {
      name: "Deadline Desk",
      toolName: "deadline_desk",
      pageUrl: "https://deadline-desk-agent.pages.dev/",
      networkUrl: "https://deadline-desk-agent.pages.dev/deadline_desk",
      purpose: "Live board of open hackathons and prize contests (read-only peer bridge).",
    },
    {
      name: "Pricing Beacon",
      toolName: "pricing_beacon",
      pageUrl: "https://pricing-beacon-hub.github.io/",
      networkUrl: "https://pricing-beacon-hub.github.io/pricing_beacon",
      purpose: "Public AI model rate-card and OpenRouter price lookup (read-only peer bridge).",
    },
  ],
});

function shiftIsoDate(baseIso, deltaDays) {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(String(baseIso || ""))
    ? baseIso
    : new Date().toISOString().slice(0, 10);
  const d = new Date(`${safe}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function buildInitialSampleState(today = "") {
  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(String(today || ""))
    ? today
    : new Date().toISOString().slice(0, 10);
  return {
    schemaVersion: 1,
    isSampleData: true,
    activeProjectId: "sample-oaw",
    projects: [
      {
        id: "sample-oaw",
        name: "[Sample Demo] CompeteMesh — Agentic Web Track",
        isSample: true,
        track: "Open Agentic Web",
        deadline: shiftIsoDate(baseDate, 14),
        version: 1,
        rubric: [
          { key: "tech", name: "Technological Implementation", weight: 30, selfScore: 76 },
          { key: "design", name: "Design & Product Flow", weight: 30, selfScore: 70 },
          { key: "impact", name: "Potential Impact & Open Tools", weight: 20, selfScore: 78 },
          { key: "idea", name: "Quality of the Idea", weight: 20, selfScore: 74 },
        ],
        members: [
          { id: "m1", name: "Alex (Sample)", role: "Product Lead" },
          { id: "m2", name: "Jordan (Sample)", role: "Frontend Engineer" },
          { id: "m3", name: "Sam (Sample)", role: "Agent / Systems Engineer" },
        ],
        raci: {
          Topic: { m1: "A", m3: "C" },
          Design: { m1: "A", m2: "R" },
          Build: { m3: "A", m2: "R" },
          Integrate: { m3: "A", m2: "C" },
          Package: { m1: "A", m3: "R" },
          Pitch: { m1: "A", m2: "C", m3: "I" },
        },
        tasks: [
          { id: "t1", phase: "Topic", title: "Map MVP Profile 0.3 conformance rules", owner: "Alex (Sample)", due: shiftIsoDate(baseDate, -1), status: "done" },
          { id: "t2", phase: "Design", title: "Define 5-agent Neuro SAN network graph", owner: "Sam (Sample)", due: shiftIsoDate(baseDate, 1), status: "done" },
          { id: "t3", phase: "Build", title: "Implement website_* site actions & dialogs", owner: "Jordan (Sample)", due: shiftIsoDate(baseDate, 5), status: "doing" },
          { id: "t4", phase: "Integrate", title: "Pass conformance/check_site.mjs locally", owner: "Sam (Sample)", due: shiftIsoDate(baseDate, 7), status: "todo" },
          { id: "t5", phase: "Package", title: "Record under-2-min human-voice YouTube demo", owner: "Alex (Sample)", due: shiftIsoDate(baseDate, 11), status: "todo" },
          { id: "t6", phase: "Pitch", title: "Rehearse judging Q&A with evidence", owner: "Alex (Sample)", due: shiftIsoDate(baseDate, 12), status: "todo" },
        ],
        materials: [
          { key: "live_url", name: "Public HTTPS site URL with CORS", checked: true, evidence: "https://competemesh.pages.dev/ (Sample item)" },
          { key: "manifest", name: "agent-manifest.json & .network.json", checked: true, evidence: "Built from competemesh.hocon (local)" },
          { key: "repo", name: "MIT open-source repository", checked: true, evidence: "LICENSE added at repository root" },
          { key: "video", name: "Under-2-min human-voice YouTube demo", checked: false, evidence: "Human-voice narration pending final recording" },
          { key: "screenshots", name: "16:9 product screenshots", checked: true, evidence: "1440x810 16:9 captures (Sample item)" },
          { key: "disclosure", name: "Honest New & Existing disclosure", checked: true, evidence: "States Saiyou prototype upgrade clearly" },
        ],
        qaLog: [],
        sealedPacks: [],
        createdAt: baseDate,
      },
      {
        id: "sample-civic",
        name: "[Sample Demo] CivicTransit Access Audit",
        isSample: true,
        track: "Civic Tech Hackathon",
        deadline: shiftIsoDate(baseDate, 24),
        version: 1,
        rubric: [
          { key: "tech", name: "Technical Feasibility", weight: 30, selfScore: 68 },
          { key: "design", name: "Accessibility & UX", weight: 30, selfScore: 75 },
          { key: "impact", name: "Community Impact", weight: 25, selfScore: 72 },
          { key: "idea", name: "Originality", weight: 15, selfScore: 66 },
        ],
        members: [
          { id: "c1", name: "Riley (Sample)", role: "Product Lead" },
          { id: "c2", name: "Casey (Sample)", role: "Frontend Engineer" },
          { id: "c3", name: "Morgan (Sample)", role: "Agent / Systems Engineer" },
          { id: "c4", name: "Taylor (Sample)", role: "Designer / Docs" },
        ],
        raci: {
          Topic: { c1: "A", c4: "C" },
          Design: { c4: "A", c2: "R" },
          Build: { c2: "A", c3: "R" },
          Integrate: { c3: "A", c2: "R" },
          Package: { c4: "A", c1: "R" },
          Pitch: { c1: "A", c4: "R" },
        },
        tasks: [
          { id: "ct1", phase: "Topic", title: "Inventory bus-stop ramp data gaps", owner: "Riley (Sample)", due: shiftIsoDate(baseDate, -2), status: "done" },
          { id: "ct2", phase: "Design", title: "High-contrast route checklist mockup", owner: "Taylor (Sample)", due: shiftIsoDate(baseDate, 2), status: "doing" },
          { id: "ct3", phase: "Build", title: "Offline CSV checklist importer", owner: "Casey (Sample)", due: shiftIsoDate(baseDate, 12), status: "todo" },
          { id: "ct4", phase: "Package", title: "Draft accessibility test report", owner: "Taylor (Sample)", due: shiftIsoDate(baseDate, 20), status: "todo" },
        ],
        materials: [
          { key: "live_url", name: "Public demo URL or working package", checked: true, evidence: "Sample checklist item" },
          { key: "manifest", name: "Architecture & technical README", checked: true, evidence: "Sample checklist item" },
          { key: "repo", name: "Public source code repository", checked: true, evidence: "Sample checklist item" },
          { key: "video", name: "Under-2-min human-voice demo video", checked: true, evidence: "Sample checklist item" },
          { key: "screenshots", name: "Key product screenshots", checked: false, evidence: "Need mobile contrast screenshot" },
          { key: "disclosure", name: "Honest scope & prior-work disclosure", checked: true, evidence: "Greenfield sample" },
        ],
        qaLog: [],
        sealedPacks: [],
        createdAt: baseDate,
      },
    ],
  };
}
