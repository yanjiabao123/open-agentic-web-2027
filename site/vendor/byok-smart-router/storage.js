// Origin-scoped browser storage helpers for BYOK Smart Model Router.
// Safely no-ops in Node.js or environments where localStorage is blocked.

export const DEFAULT_STORAGE_KEY = "byok-smart-router.config.v1";

export function emptyByokConfig() {
  return {
    keys: {
      otari: "",
      openrouter: "",
      deepseek: "",
      gemini: "",
      openai: "",
      openai_compat: "",
    },
    ollamaBaseUrl: "http://127.0.0.1:11434",
    ollamaModels: [],
    customEndpoint: {
      baseUrl: "",
      model: "",
    },
    preference: "free_first",
  };
}

function getStorage() {
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadByokConfig(storageKey = DEFAULT_STORAGE_KEY) {
  const base = emptyByokConfig();
  const storage = getStorage();
  if (!storage) return base;
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return base;
    return {
      ...base,
      ...parsed,
      keys: { ...base.keys, ...(parsed.keys || {}) },
      customEndpoint: { ...base.customEndpoint, ...(parsed.customEndpoint || {}) },
      ollamaModels: Array.isArray(parsed.ollamaModels) ? parsed.ollamaModels.filter(Boolean) : [],
    };
  } catch {
    return base;
  }
}

export function saveByokConfig(config, storageKey = DEFAULT_STORAGE_KEY) {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(storageKey, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

export function clearByokConfig(storageKey = DEFAULT_STORAGE_KEY) {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

export function maskKey(key) {
  const clean = String(key || "").trim();
  if (!clean) return "Not set";
  if (clean.length <= 8) return "••••";
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}
