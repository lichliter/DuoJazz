/**
 * On-demand iReal catalog. Startup never loads it.
 * My Rotation keeps the charts it needs in localStorage so they open offline.
 */
import {
  CHART_LIBRARY,
  chartById,
  isBuiltInChart,
  registerDynamicChart,
} from "./registry.js";

export const ROTATION_CHARTS_CACHE_KEY = "duojazz.rotationCharts.v1";

const CACHE_FIELDS = ["id", "title", "composer", "style", "key", "keyQuality", "tonicLetter", "keyLabel", "keyName", "sections"];

/** Offline rotation charts are stored per viewer so one account cannot prune another's cache. */
export function rotationChartsCacheKey(viewerId = "guest") {
  return `${ROTATION_CHARTS_CACHE_KEY}:${viewerId || "guest"}`;
}

function storageOf(storage) {
  try {
    return storage ?? globalThis.localStorage;
  } catch {
    return null;
  }
}

function titleKey(title) {
  return String(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function compactChartForCache(chart) {
  if (!chart || typeof chart !== "object" || !chart.id) return null;
  const compact = {};
  for (const field of CACHE_FIELDS) {
    if (chart[field] == null) continue;
    compact[field] = field === "sections" ? JSON.parse(JSON.stringify(chart.sections)) : chart[field];
  }
  compact.sections ??= [];
  return compact;
}

function resolveCacheArgs(storageOrOptions, viewerId) {
  if (
    storageOrOptions
    && typeof storageOrOptions === "object"
    && !("getItem" in storageOrOptions)
    && ("storage" in storageOrOptions || "viewerId" in storageOrOptions)
  ) {
    return {
      storage: storageOrOptions.storage,
      viewerId: storageOrOptions.viewerId || "guest",
    };
  }
  return { storage: storageOrOptions, viewerId: viewerId || "guest" };
}

function readRotationCache(storage, viewerId = "guest") {
  try {
    const target = storageOf(storage);
    if (!target) return {};
    const viewer = viewerId || "guest";
    const key = rotationChartsCacheKey(viewer);
    let raw = target.getItem(key);
    if (!raw && viewer === "guest") {
      const legacy = target.getItem(ROTATION_CHARTS_CACHE_KEY);
      if (legacy) {
        raw = legacy;
        try {
          target.setItem(key, legacy);
          target.removeItem(ROTATION_CHARTS_CACHE_KEY);
        } catch {
          // Keep using the legacy payload when the scoped write is unavailable.
        }
      }
    }
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const charts = parsed?.charts;
    if (!charts || typeof charts !== "object" || Array.isArray(charts)) return {};
    return charts;
  } catch {
    return {};
  }
}

function writeRotationCache(storage, charts, viewerId = "guest") {
  try {
    const target = storageOf(storage);
    if (!target) return false;
    target.setItem(rotationChartsCacheKey(viewerId), JSON.stringify({ charts }));
    return true;
  } catch {
    return false;
  }
}

export function loadCachedRotationCharts(storageOrOptions, viewerId) {
  const args = resolveCacheArgs(storageOrOptions, viewerId);
  return Object.values(readRotationCache(args.storage, args.viewerId)).filter((chart) => chart && typeof chart === "object" && chart.id && Array.isArray(chart.sections));
}

export function saveChartToOfflineCache(chart, storageOrOptions, viewerId) {
  const compact = compactChartForCache(chart);
  if (!compact) return false;
  const args = resolveCacheArgs(storageOrOptions, viewerId);
  const charts = readRotationCache(args.storage, args.viewerId);
  charts[compact.id] = compact;
  return writeRotationCache(args.storage, charts, args.viewerId);
}

export function pruneOfflineChartCache(enrolledIds, storageOrOptions, viewerId) {
  const args = resolveCacheArgs(storageOrOptions, viewerId);
  const keep = new Set(enrolledIds ?? []);
  const charts = readRotationCache(args.storage, args.viewerId);
  let changed = false;
  for (const id of Object.keys(charts)) {
    if (keep.has(id)) continue;
    delete charts[id];
    changed = true;
  }
  if (!changed) return true;
  return writeRotationCache(args.storage, charts, args.viewerId);
}

export async function hydrateCachedRotationCharts(storageOrOptions, viewerId) {
  const charts = loadCachedRotationCharts(storageOrOptions, viewerId);
  for (const chart of charts) {
    if (isBuiltInChart(chart.id)) continue;
    await registerDynamicChart(chart);
  }
  return charts;
}

function keySpellings(key) {
  const text = String(key ?? "").trim();
  if (!text) return [];
  const unicode = text.replaceAll("b", "♭").replaceAll("#", "♯");
  return unicode === text ? [text] : [text, unicode];
}

function withHaystack(chart) {
  const quality = chart.keyQuality === "major" || chart.keyQuality === "minor" ? chart.keyQuality : "";
  const labels = [];
  for (const spell of keySpellings(chart.key)) {
    labels.push(spell);
    if (!quality) continue;
    labels.push(`${spell} ${quality}`);
    if (quality === "minor") labels.push(`${spell}m`);
  }
  const haystack = [
    chart.title, chart.composer, chart.style, chart.key, chart.keyQuality,
    chart.keyLabel, chart.keyName, ...labels,
  ]
    .filter((part) => part != null && part !== "")
    .join(" ")
    .toLowerCase();
  return { ...chart, haystack };
}

let browsePromise = null;

export function loadBrowseCharts() {
  if (!browsePromise) {
    browsePromise = buildBrowseCharts().catch((error) => {
      browsePromise = null;
      throw error;
    });
  }
  return browsePromise;
}

async function buildBrowseCharts() {
  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  const builtIn = CHART_LIBRARY.filter((chart) => isBuiltInChart(chart.id));
  const builtIds = new Set(builtIn.map((chart) => chart.id));
  const builtTitles = new Set(builtIn.map((chart) => titleKey(chart.title)));
  const seen = new Set();
  const corpus = [];
  for (const tune of COMPILED_TUNES ?? []) {
    if (!tune?.id || seen.has(tune.id) || builtIds.has(tune.id) || builtTitles.has(titleKey(tune.title))) continue;
    seen.add(tune.id);
    corpus.push(tune);
  }
  const charts = [...builtIn, ...corpus].map(withHaystack).sort((a, b) => (
    String(a.title).localeCompare(String(b.title)) || String(a.id).localeCompare(String(b.id))
  ));
  return { charts, byId: new Map(charts.map((chart) => [chart.id, chart])) };
}

export async function resolveChartById(id, { storage, cache = false, viewerId = "guest" } = {}) {
  let chart = chartById(id);
  if (!chart) {
    const { byId } = await loadBrowseCharts();
    const found = byId.get(id);
    if (!found) return null;
    await registerDynamicChart(found);
    chart = chartById(id);
  }
  if (chart && cache && !isBuiltInChart(id)) saveChartToOfflineCache(chart, { storage, viewerId });
  return chart ?? null;
}
