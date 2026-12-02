/**
 * Scale benchmark for catalog/ireal-tunes.js.
 * Zero dependencies. Does not import itself from the app, and does not write
 * precache.js, version.js, or any production module.
 *
 *   node --expose-gc tools/bench-ireal-scale.mjs
 *   node --expose-gc tools/bench-ireal-scale.mjs --refresh-licks
 *
 * Writes docs/ireal-1460-scale-results.json and docs/ireal-1460-scale-report.md.
 * Child phases print one RESULT line. The opt-in scan keeps counters only.
 * --refresh-licks remeasures js/licks/classic-vocabulary.js and rewrites the
 * report without scanning the corpus again.
 */

import { spawn } from "node:child_process";
import { gzipSync, brotliCompressSync, constants as zlibConstants } from "node:zlib";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { cpus, totalmem, freemem, platform, release, arch } from "node:os";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { releaseAssets } from "./generate-precache.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const scriptPath = fileURLToPath(import.meta.url);
const RESULTS_PATH = path.join(root, "docs", "ireal-1460-scale-results.json");
const REPORT_PATH = path.join(root, "docs", "ireal-1460-scale-report.md");
const CATALOG_FILE = "catalog/ireal-tunes.js";
const LICKS_FILE = "js/licks/classic-vocabulary.js";
const PRECACHE_FILE = "precache.js";
const COLD_RUNS = 5;
const KEYS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const QUARTER_BEATS = {
  "2/4": 2, "3/4": 3, "4/4": 4, "5/4": 5, "6/4": 6, "7/4": 7,
  "2/2": 4, "3/2": 6, "3/8": 1.5, "5/8": 2.5, "6/8": 3, "7/8": 3.5, "9/8": 4.5, "12/8": 6,
};
const HEAP_GATE = 900 * 1024 * 1024;
const TIME_GATE_MS = 90_000;

function emit(value) {
  process.stdout.write(`RESULT ${JSON.stringify(value)}\n`);
}

function note(message) {
  process.stderr.write(`${message}\n`);
}

function heap() {
  globalThis.gc?.();
  const usage = process.memoryUsage();
  return {
    heapUsed: usage.heapUsed,
    heapTotal: usage.heapTotal,
    rss: usage.rss,
    external: usage.external,
  };
}

function delta(after, before) {
  return {
    heapUsed: after.heapUsed - before.heapUsed,
    heapTotal: after.heapTotal - before.heapTotal,
    rss: after.rss - before.rss,
    external: after.external - before.external,
  };
}

function summarize(numbers) {
  const sorted = numbers.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const sum = sorted.reduce((total, value) => total + value, 0);
  const quantile = (p) => {
    const index = (sorted.length - 1) * p;
    const lo = Math.floor(index);
    const hi = Math.ceil(index);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
  };
  return { n: sorted.length, min: sorted[0], median: quantile(0.5), max: sorted.at(-1), mean: sum / sorted.length };
}

function bytesOf(text) {
  return Buffer.byteLength(text);
}

function compressed(buffer) {
  const raw = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const gzip = gzipSync(raw, { level: 6 });
  const brotli = brotliCompressSync(raw, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 },
  });
  return { raw: raw.length, gzip: gzip.length, brotli: brotli.length };
}

async function fileStats(rel) {
  const absolute = path.join(root, rel);
  const info = await stat(absolute);
  const data = await readFile(absolute);
  return { path: rel, bytes: info.size, mtimeMs: info.mtimeMs, ...compressed(data) };
}

function optionalFile(rel) {
  const absolute = path.join(root, rel);
  if (!existsSync(absolute)) return Promise.resolve({ path: rel, present: false });
  return fileStats(rel).then((stats) => ({ ...stats, present: true }));
}

function bucket(rel) {
  if (rel.startsWith("js/vendor/")) return "js/vendor";
  if (rel.startsWith("js/")) return "js (app)";
  if (rel.startsWith("sound/samples/")) return "sound/samples";
  if (rel.startsWith("sound/")) return "sound (other)";
  if (rel.startsWith("fonts/")) return "fonts";
  if (rel.startsWith("css/")) return "css";
  return rel.split("/")[0];
}

function catalogVariants(catalog) {
  const variants = [];
  let skipped = 0;
  for (const definition of catalog.definitions ?? []) {
    for (const variant of definition.variants ?? []) {
      if (!variant.pattern || !variant.elements) {
        skipped += 1;
        continue;
      }
      variants.push(variant);
    }
  }
  return { variants, skipped };
}

function barList(bar) {
  return Array.isArray(bar) ? bar : (bar?.chords ?? []);
}

function walkTune(tune) {
  let meter = "4/4";
  const seen = new Set();
  let bars = 0;
  let chords = 0;
  let inlineAlts = 0;
  let barAlts = 0;
  let missingQuality = 0;
  const meters = {};
  for (const section of tune.sections ?? []) {
    for (const bar of section.bars ?? []) {
      if (!Array.isArray(bar) && bar?.timeSignature) meter = bar.timeSignature;
      seen.add(meter);
      meters[meter] = (meters[meter] ?? 0) + 1;
      bars += 1;
      for (const chord of barList(bar)) {
        chords += 1;
        if (!chord?.quality) missingQuality += 1;
        if (chord?.alt) inlineAlts += 1;
      }
      if (!Array.isArray(bar)) barAlts += bar?.alternates?.length ?? 0;
    }
  }
  const entirelyFourQuarter = seen.size > 0 && [...seen].every((name) => QUARTER_BEATS[name] === 4);
  return {
    bars,
    chords,
    inlineAlts,
    barAlts,
    missingQuality,
    meters,
    seen: [...seen],
    mixed: seen.size > 1,
    entirelyFourQuarter,
  };
}

function takeStride(list, count) {
  if (list.length <= count) return list.slice();
  const out = [];
  for (let index = 0; index < count; index += 1) {
    out.push(list[Math.floor(index * list.length / count)]);
  }
  return out;
}

function fitLine(points) {
  const n = points.length;
  if (n < 2) return null;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;
  for (const point of points) {
    sumX += point.x;
    sumY += point.y;
    sumXX += point.x * point.x;
    sumXY += point.x * point.y;
  }
  const denom = n * sumXX - sumX * sumX;
  if (!denom) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

function project(fit, x) {
  if (!fit) return null;
  return fit.intercept + fit.slope * x;
}

function gridElements(grid, compactChordSymbol) {
  let elements = 0;
  let suffixSpans = 0;
  let chords = 0;
  let alts = 0;
  for (const row of grid.rows) {
    elements += 1;
    for (const bar of row.bars) {
      elements += 2;
      if (bar.sectionLabel) elements += 1;
      if (bar.repeatStart) elements += 1;
      if (bar.repeatEnd) elements += 1;
      for (const chord of bar.chords) {
        chords += 1;
        elements += 1;
        if (chord.alt) alts += 1;
        const label = compactChordSymbol(chord.name);
        if (/^([A-G])(.+)$/u.test(label)) {
          elements += 1;
          suffixSpans += 1;
        }
      }
    }
  }
  return { elements, rows: grid.rows.length, bars: grid.barCount, chords, suffixSpans, alts };
}

function browseElements(charts) {
  return charts * 6;
}

function rotationElements(charts) {
  return charts * 6;
}

async function timeImport(specifier) {
  const before = heap();
  const started = performance.now();
  const module = await import(specifier);
  const ms = performance.now() - started;
  const after = heap();
  return { ms, before, after, retained: delta(after, before), module };
}

async function loadClassicEntries() {
  try {
    const mod = await import("../js/licks/classic-vocabulary.js");
    if (!Array.isArray(mod.CLASSIC_LICKS)) throw new Error("CLASSIC_LICKS is not an array");
    return { entries: mod.CLASSIC_LICKS, error: null };
  } catch (error) {
    return { entries: [], error: error?.message ?? String(error) };
  }
}

function describeStudies(entries) {
  return entries.map((entry) => {
    const produced = entry.practiceDefinitions?.(entry.lick) ?? [];
    const variants = produced.reduce((sum, definition) => {
      if (definition.variants?.length) return sum + definition.variants.length;
      return sum + (definition.pattern ? 1 : 0);
    }, 0);
    return { id: entry.lick?.id ?? null, name: entry.lick?.name ?? null, variants };
  });
}

async function phaseBaseline() {
  const timed = await timeImport("./../js/registry.js");
  const registry = timed.module;
  const { variants, skipped } = catalogVariants(registry.PRACTICE_CATALOG);
  const choiceCount = registry.PRACTICE_CATALOG.groups.reduce((sum, group) => sum + group.choices.length, 0);
  const rebuildStarted = performance.now();
  const { buildPracticeCatalog } = await import("../js/practice-catalog.js");
  const { extendedApplicationDefinitions } = await import("../js/extended-applications.js");
  const { CUSTOM_LICKS } = await import("../js/licks/custom-licks.js");
  const rebuilt = buildPracticeCatalog({
    modules: registry.MODULES,
    tunes: registry.TUNES,
    licks: registry.LICKS,
    fragments: registry.FRAGMENTS,
    applicationById: registry.applicationById,
    formById: registry.formById,
    additionalDefinitions: [
      ...extendedApplicationDefinitions(registry.LICKS, registry.FRAGMENTS),
      ...CUSTOM_LICKS.flatMap((entry) => entry.practiceDefinitions(entry.lick)),
    ],
  });
  const rebuildMs = performance.now() - rebuildStarted;
  const { buildChordToneExercises } = await import("../js/chord-tones.js");
  const toneStarted = performance.now();
  const tones = buildChordToneExercises(registry.CHART_LIBRARY);
  const toneMs = performance.now() - toneStarted;
  const shapes = registry.TUNES.map(walkTune);
  emit({
    coldImportMs: timed.ms,
    retained: timed.retained,
    counts: {
      tunes: registry.TUNES.length,
      licks: registry.LICKS.length,
      modules: registry.MODULES.length,
      lessons: registry.LESSONS.length,
      chartLibrary: registry.CHART_LIBRARY.length,
      chartModules: registry.CHART_MODULES.length,
      practiceGroups: registry.PRACTICE_CATALOG.groups.length,
      practiceLessons: registry.PRACTICE_CATALOG.lessons.length,
      practiceApplications: registry.PRACTICE_CATALOG.applications.length,
      practiceChoices: choiceCount,
      practiceDefinitions: registry.PRACTICE_CATALOG.definitions.length,
      variants: variants.length,
      variantsSkipped: skipped,
      chordToneLessons: tones.lessons.length,
      chordToneLicks: tones.licks.length,
    },
    tuneShape: {
      tunes: shapes.length,
      bars: summarize(shapes.map((shape) => shape.bars)),
      chords: summarize(shapes.map((shape) => shape.chords)),
    },
    warmPracticeCatalogMs: rebuildMs,
    warmRebuiltLessons: rebuilt.lessons.length,
    warmChordToneMs: toneMs,
  });
}

async function phaseCharts() {
  const timed = await timeImport("../js/charts.js");
  const charts = timed.module;
  const { compactChordSymbol } = await import("../js/engrave.js");
  const { INSTRUMENTS } = await import("../js/instruments.js");
  const { TUNES } = await import("../js/tunes.js");
  const listStarted = performance.now();
  const list = charts.chartTuneList();
  const listMs = performance.now() - listStarted;
  const piano = [];
  const pianoStarted = performance.now();
  for (const tune of TUNES) piano.push(gridElements(charts.chartGrid(tune), compactChordSymbol));
  const pianoMs = performance.now() - pianoStarted;
  let matrix = 0;
  const matrixStarted = performance.now();
  for (const tune of TUNES) {
    for (const instrument of INSTRUMENTS) {
      for (const key of KEYS) {
        charts.chartGrid(tune, { instrumentId: instrument.id, concertKeyId: key });
        matrix += 1;
      }
    }
  }
  const matrixMs = performance.now() - matrixStarted;
  emit({
    coldImportMs: timed.ms,
    retained: timed.retained,
    chartTuneListMs: listMs,
    chartTuneListCount: list.length,
    pianoGridMs: pianoMs,
    pianoGrid: {
      elements: piano.reduce((sum, item) => sum + item.elements, 0),
      perTune: summarize(piano.map((item) => item.elements)),
      bars: summarize(piano.map((item) => item.bars)),
    },
    matrixGrids: matrix,
    matrixMs,
    msPerGrid: matrix ? matrixMs / matrix : null,
    instruments: INSTRUMENTS.length,
    keys: KEYS.length,
  });
}

async function phasePersistence() {
  const { LESSONS } = await import("../js/session.js");
  const {
    emptyMastery,
    compactMastery,
    normalizeMastery,
    storedProgressLessonId,
    MASTERY_KEY,
  } = await import("../js/medals.js");
  const { progressRows } = await import("../js/cloud-progress.js");
  const { CHART_LIBRARY } = await import("../js/registry.js");
  const userId = "00000000-0000-0000-0000-000000000000";
  const emptyStarted = performance.now();
  let empty;
  for (let i = 0; i < 50; i += 1) empty = emptyMastery();
  const emptyMs = (performance.now() - emptyStarted) / 50;
  const normalizeStarted = performance.now();
  for (let i = 0; i < 20; i += 1) normalizeMastery({ schema: 2, lessons: {}, modules: {} });
  const normalizeMs = (performance.now() - normalizeStarted) / 20;
  const filledLessons = {};
  for (const lesson of LESSONS) {
    filledLessons[lesson.id] = { passedKeys: [...KEYS], learnedKeys: [...KEYS] };
  }
  const filled = normalizeMastery({ schema: 2, lessons: filledLessons, modules: {} });
  const compactEmpty = JSON.stringify(compactMastery(empty));
  const compactFilled = JSON.stringify(compactMastery(filled));
  const oneId = LESSONS[0]?.id ?? "learn-lick";
  const one = normalizeMastery({
    schema: 2,
    lessons: { [oneId]: { passedKeys: ["C"], learnedKeys: [] } },
    modules: {},
  });
  const compactOne = JSON.stringify(compactMastery(one));
  const rows = progressRows(filled, userId);
  const oneRows = progressRows(one, userId);
  const rowBytes = rows.map((row) => bytesOf(JSON.stringify(row)));
  let journalChars = 0;
  let journalKeys = 0;
  for (const [id, lesson] of Object.entries(filled.lessons)) {
    if (!lesson.passedKeys.length && !lesson.learnedKeys.length) continue;
    for (const kind of ["passedKeys", "learnedKeys"]) {
      for (const pitch of lesson[kind]) {
        const serialized = JSON.stringify([storedProgressLessonId(id), kind, pitch]);
        const key = `${MASTERY_KEY}:earned:${encodeURIComponent(serialized)}`;
        journalChars += key.length + serialized.length;
        journalKeys += 1;
      }
    }
  }
  const liveIds = CHART_LIBRARY.map((chart) => chart.id);
  emit({
    lessonCount: LESSONS.length,
    emptyMasteryMs: emptyMs,
    normalizeMasteryMs: normalizeMs,
    emptyLessonSlots: Object.keys(empty.lessons).length,
    compactEmptyBytes: bytesOf(compactEmpty),
    compactOneLessonBytes: bytesOf(compactOne),
    compactAllLessonsTwelveKeysBytes: bytesOf(compactFilled),
    supabaseRowsAllLessonsTwelveKeys: rows.length,
    supabasePayloadBytes: bytesOf(JSON.stringify(rows)),
    supabaseRowBytes: summarize(rowBytes),
    supabaseOnePassRows: oneRows.length,
    supabaseChunkSize: 500,
    supabaseRequests: Math.ceil(rows.length / 500),
    journalKeys,
    journalChars,
    myChartsLiveBytes: bytesOf(JSON.stringify(liveIds)),
    myChartsLiveCount: liveIds.length,
  });
}

function collectVariants(definitions) {
  const variants = [];
  const bySource = {};
  for (const definition of definitions) {
    for (const variant of definition.variants ?? []) {
      const source = definition.sourceKind ?? "provided";
      bySource[source] = (bySource[source] ?? 0) + 1;
      variants.push({
        source,
        lickId: definition.lickId,
        definitionId: definition.id,
        variantId: variant.id ?? "original",
        legacyRunnable: Boolean(variant?.pattern && variant?.elements),
        variant,
      });
    }
  }
  return { variants, bySource };
}

async function phaseCorpus(specifier) {
  const catalog = await import(specifier);
  const tunes = catalog.COMPILED_TUNES;
  if (!Array.isArray(tunes)) throw new Error("COMPILED_TUNES is not an array");
  const { normalizeCompiledTune, auditVariant, collectPracticeDefinitions, createCoverageReport } = await import("../tools/catalog-match.mjs");
  const { matchApplication } = await import("../js/practice-catalog.js");
  const { tuneFormBars } = await import("../js/tunes.js");
  const { LICKS, FRAGMENTS } = await import("../js/registry.js");
  const { CUSTOM_LICKS } = await import("../js/licks/custom-licks.js");
  const { chartGrid } = await import("../js/charts.js");
  const { compactChordSymbol } = await import("../js/engrave.js");
  const { INSTRUMENTS } = await import("../js/instruments.js");
  const classic = await loadClassicEntries();
  const studies = describeStudies(classic.entries);
  const collected = collectPracticeDefinitions({
    licks: LICKS,
    fragments: FRAGMENTS,
    customEntries: CUSTOM_LICKS,
    classicEntries: classic.entries,
  });
  const { variants, bySource } = collectVariants(collected.definitions);
  const matcherExportsBoundedMode = createCoverageReport.toString().slice(0, 900).includes("exampleLimit");

  const barsByMeter = {};
  const suffixCounts = new Map();
  const barCounts = [];
  const chordCounts = [];
  let writtenBars = 0;
  let primaryChords = 0;
  let inlineAlts = 0;
  let barAlts = 0;
  let missingQuality = 0;
  let entirelyFourQuarter = 0;
  let mixedMeter = 0;
  let otherMeter = 0;
  for (const tune of tunes) {
    const shape = walkTune(tune);
    writtenBars += shape.bars;
    primaryChords += shape.chords;
    inlineAlts += shape.inlineAlts;
    barAlts += shape.barAlts;
    missingQuality += shape.missingQuality;
    barCounts.push(shape.bars);
    chordCounts.push(shape.chords);
    if (shape.mixed) mixedMeter += 1;
    if (shape.entirelyFourQuarter) entirelyFourQuarter += 1;
    else otherMeter += 1;
    for (const [meter, count] of Object.entries(shape.meters)) {
      barsByMeter[meter] = (barsByMeter[meter] ?? 0) + count;
    }
    for (const section of tune.sections ?? []) {
      for (const bar of section.bars ?? []) {
        for (const chord of barList(bar)) {
          if (!chord?.quality) suffixCounts.set(chord?.suffix ?? "", (suffixCounts.get(chord?.suffix ?? "") ?? 0) + 1);
        }
      }
    }
  }
  let tuneFormProbe = { threw: false, bars: 0, chordLists: false };
  const consumerProbe = { name: "matchApplication", called: false, threw: false };
  try {
    const bars = tuneFormBars(tunes[0]);
    tuneFormProbe = {
      threw: false,
      bars: bars.length,
      chordLists: bars.every((bar) => Array.isArray(bar?.chords)),
    };
    const variant = variants.find((item) => item.legacyRunnable)?.variant;
    if (variant) {
      consumerProbe.called = true;
      try {
        matchApplication({ bars }, variant);
      } catch (error) {
        consumerProbe.threw = true;
        consumerProbe.message = error?.message ?? String(error);
      }
    }
  } catch (error) {
    tuneFormProbe = { threw: true, message: error?.message ?? String(error) };
  }
  const naiveWrap = { tuneFormBars: tuneFormProbe, consumer: consumerProbe };

  note(`opt-in coverage exampleLimit 0, ${tunes.length} tunes, ${variants.length} variants`);
  const optStarted = performance.now();
  let coverage = createCoverageReport({
    tunes,
    definitions: collected.definitions,
    licks: collected.licks,
    describeHarmony: null,
    exampleLimit: 0,
  });
  const optMs = performance.now() - optStarted;
  const skipReasons = {};
  for (const skipped of coverage.skippedTunes) skipReasons[skipped.reason] = (skipReasons[skipped.reason] ?? 0) + 1;
  const rejections = {};
  const optSpots = new Map();
  let optHits = 0;
  let placementsStored = 0;
  let rejectionExamples = 0;
  let auditedVariants = 0;
  const notAudited = new Set(["missing-pattern", "invalid-pattern", "empty-phrase", "missing-variant"]);
  for (const lick of coverage.licks) {
    for (const variant of lick.variants) {
      placementsStored += variant.matches?.length ?? 0;
      rejectionExamples += variant.rejectionExamples?.length ?? 0;
      optHits += variant.tuneCount ?? 0;
      optSpots.set(`${lick.lickId}:${variant.definitionId}:${variant.variantId ?? "original"}`, variant.spotCount ?? 0);
      if (!notAudited.has(variant.reason)) auditedVariants += 1;
      for (const [reason, count] of Object.entries(variant.rejectionCounts ?? {})) {
        rejections[reason] = (rejections[reason] ?? 0) + count;
      }
    }
  }
  const optComparisons = coverage.scannableTuneCount * auditedVariants;
  const optIn = {
    matcher: "createCoverageReport",
    exampleLimit: 0,
    placementsStored,
    rejectionExamples,
    forms: coverage.scannableTuneCount,
    skipped: coverage.skippedTuneCount,
    otherMeterBars: coverage.otherMeterBars ?? null,
    comparisons: optComparisons,
    hits: optHits,
    spots: coverage.spotCount,
    errors: 0,
    ms: optMs,
    normalizeMs: null,
    msPerForm: coverage.scannableTuneCount ? optMs / coverage.scannableTuneCount : null,
    hitRate: optComparisons ? optHits / optComparisons : null,
    matchedVariants: coverage.matchedVariantCount,
    rejections,
  };
  coverage = null;
  const oneChart = [];
  for (const tune of takeStride(tunes, 36)) {
    const record = normalizeCompiledTune(tune);
    if (!record.ok) continue;
    const started = performance.now();
    for (const item of variants) auditVariant(record.form, item.variant);
    oneChart.push(performance.now() - started);
  }
  optIn.oneChartMs = summarize(oneChart);

  note("legacy scan");
  const forms = [];
  for (const tune of tunes) {
    const record = normalizeCompiledTune(tune);
    if (record.ok) forms.push(record.form);
  }
  const legacySpots = new Map();
  let legacyHits = 0;
  let legacySpotTotal = 0;
  let legacyErrors = 0;
  let legacyComparisons = 0;
  let legacyMatched = 0;
  const seenLegacy = new Uint8Array(variants.length);
  const legacyOne = [];
  const legacyStarted = performance.now();
  for (let formIndex = 0; formIndex < forms.length; formIndex += 1) {
    const form = forms[formIndex];
    const tuneStarted = performance.now();
    for (let variantIndex = 0; variantIndex < variants.length; variantIndex += 1) {
      const item = variants[variantIndex];
      if (!item.legacyRunnable) continue;
      legacyComparisons += 1;
      const key = `${item.lickId}:${item.definitionId}:${item.variantId}`;
      try {
        const found = matchApplication(form, item.variant);
        const count = found.length;
        legacySpots.set(key, (legacySpots.get(key) ?? 0) + count);
        if (count) {
          legacyHits += 1;
          legacySpotTotal += count;
          if (!seenLegacy[variantIndex]) {
            seenLegacy[variantIndex] = 1;
            legacyMatched += 1;
          }
        }
      } catch {
        legacyErrors += 1;
      }
    }
    if ((formIndex + 1) % 40 === 0) legacyOne.push(performance.now() - tuneStarted);
    if ((formIndex + 1) % 400 === 0) note(`legacy ${formIndex + 1} forms`);
  }
  const legacyMs = performance.now() - legacyStarted;
  forms.length = 0;
  let fewer = 0;
  let more = 0;
  let equal = 0;
  for (const [key, spots] of legacySpots) {
    const opt = optSpots.get(key) ?? 0;
    if (opt < spots) fewer += 1;
    else if (opt > spots) more += 1;
    else equal += 1;
  }
  const legacy = {
    matcher: "matchApplication",
    placementsStored: 0,
    forms: optIn.forms,
    comparisons: legacyComparisons,
    hits: legacyHits,
    spots: legacySpotTotal,
    errors: legacyErrors,
    ms: legacyMs,
    msPerForm: optIn.forms ? legacyMs / optIn.forms : null,
    hitRate: legacyComparisons ? legacyHits / legacyComparisons : null,
    matchedVariants: legacyMatched,
    oneChartMs: summarize(legacyOne),
  };

  const rows = tunes.map((tune) => ({ title: tune.title ?? "", composer: tune.composer ?? "" }));
  function filterCount(query) {
    const q = query.toLocaleLowerCase();
    let matches = 0;
    for (const item of rows) {
      if (item.title.toLocaleLowerCase().includes(q) || item.composer.toLocaleLowerCase().includes(q)) matches += 1;
    }
    return matches;
  }
  function timeFilter(query, iterations) {
    const started = performance.now();
    let matches = 0;
    for (let i = 0; i < iterations; i += 1) matches = filterCount(query);
    const ms = performance.now() - started;
    return { query, matches, iterations, msPerQuery: ms / iterations };
  }
  const titles = rows.map((item) => item.title.toLocaleLowerCase());
  let selective = titles.find((title) => title.length > 12) ?? "blue";
  for (const title of titles) {
    if (title.length < 8) continue;
    let count = 0;
    for (const other of titles) if (other.includes(title)) count += 1;
    if (count === 1) {
      selective = title;
      break;
    }
  }
  const hay = rows.map((item) => `${item.title}\n${item.composer}`.toLocaleLowerCase());
  function timeIndexed(query, iterations) {
    const q = query.toLocaleLowerCase();
    const started = performance.now();
    let matches = 0;
    for (let i = 0; i < iterations; i += 1) {
      matches = 0;
      for (const text of hay) if (text.includes(q)) matches += 1;
    }
    const ms = performance.now() - started;
    return { query, matches, iterations, msPerQuery: ms / iterations };
  }
  const sortStarted = performance.now();
  const sorted = [...rows].sort((a, b) => a.title.localeCompare(b.title));
  const sortMs = performance.now() - sortStarted;
  const index = tunes.map((tune) => ({
    id: tune.id,
    title: tune.title,
    composer: tune.composer ?? "",
    style: tune.style ?? "",
    key: tune.key,
    keyQuality: tune.keyQuality,
  }));

  heap();
  const piano = [];
  let pianoFailures = 0;
  const pianoStarted = performance.now();
  for (const tune of tunes) {
    try {
      piano.push(gridElements(chartGrid(tune), compactChordSymbol));
    } catch {
      pianoFailures += 1;
    }
  }
  const pianoMs = performance.now() - pianoStarted;
  const sampleTunes = takeStride(tunes, 8);
  let sampleGrids = 0;
  const matrixStarted = performance.now();
  for (const tune of sampleTunes) {
    for (const instrument of INSTRUMENTS) {
      for (const key of KEYS) {
        chartGrid(tune, { instrumentId: instrument.id, concertKeyId: key });
        sampleGrids += 1;
      }
    }
  }
  const matrixMs = performance.now() - matrixStarted;
  const perGrid = sampleGrids ? matrixMs / sampleGrids : null;

  const publicOpt = { ...optIn };
  const publicLegacy = { ...legacy };
  delete publicOpt.variantSpots;
  delete publicLegacy.variantSpots;
  emit({
    corpus: catalog.CORPUS ?? null,
    count: tunes.length,
    shape: {
      writtenBars,
      primaryChords,
      inlineAlts,
      barAlts,
      symbols: primaryChords + inlineAlts + barAlts,
      missingQuality,
      bars: summarize(barCounts),
      chords: summarize(chordCounts),
      barsByMeter,
      tunesEntirelyFourQuarter: entirelyFourQuarter,
      tunesWithOtherMeter: otherMeter,
      tunesMixedMeter: mixedMeter,
      missingQualitySuffixes: [...suffixCounts.entries()]
        .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
        .slice(0, 12)
        .map(([suffix, count]) => ({ suffix, count })),
    },
    normalize: {
      scannable: optIn.forms,
      skipped: optIn.skipped,
      byReason: skipReasons,
      otherMeterBars: optIn.otherMeterBars,
    },
    variants: {
      total: variants.length,
      bySource,
      legacyRunnable: variants.filter((item) => item.legacyRunnable).length,
      classicStudies: studies.length,
      classicVariants: studies.reduce((sum, study) => sum + study.variants, 0),
      classicError: classic.error,
      matcherExportsBoundedMode,
    },
    naiveWrap,
    optIn: publicOpt,
    legacy: publicLegacy,
    disagreement: {
      legacyRunnable: variants.filter((item) => item.legacyRunnable).length,
      fewerOptSpots: fewer,
      moreOptSpots: more,
      equalSpots: equal,
    },
    search: {
      naiveEmpty: timeFilter("", 50),
      naiveLetter: timeFilter("a", 50),
      naiveSelective: timeFilter(selective, 50),
      indexedEmpty: timeIndexed("", 50),
      indexedLetter: timeIndexed("a", 50),
      indexedSelective: timeIndexed(selective, 50),
      sortMs,
      sortedCount: sorted.length,
    },
    indexBytes: compressed(JSON.stringify(index)),
    idListBytes: bytesOf(JSON.stringify(tunes.map((tune) => tune.id))),
    dom: {
      pianoFailures,
      pianoMs,
      elements: piano.reduce((sum, item) => sum + item.elements, 0),
      perChart: summarize(piano.map((item) => item.elements)),
      bars: summarize(piano.map((item) => item.bars)),
      chords: piano.reduce((sum, item) => sum + item.chords, 0),
      suffixSpans: piano.reduce((sum, item) => sum + item.suffixSpans, 0),
      nestedAlts: piano.reduce((sum, item) => sum + item.alts, 0),
      matrixSample: {
        tunes: sampleTunes.length,
        instruments: INSTRUMENTS.length,
        keys: KEYS.length,
        grids: sampleGrids,
        ms: matrixMs,
        msPerGrid: perGrid,
      },
      matrixModeled: perGrid == null ? null : {
        tunes: tunes.length,
        grids: tunes.length * INSTRUMENTS.length * KEYS.length,
        ms: perGrid * tunes.length * INSTRUMENTS.length * KEYS.length,
      },
      browseAll: browseElements(tunes.length),
      browseWindow40: browseElements(40),
      rotation10: rotationElements(10),
    },
  });
}

async function phaseEagerCatalog(specifier) {
  const { COMPILED_TUNES } = await import(specifier);
  const registry = await import("../js/registry.js");
  const { normalizeCompiledTune } = await import("../tools/catalog-match.mjs");
  const { buildPracticeCatalog } = await import("../js/practice-catalog.js");
  const { extendedApplicationDefinitions } = await import("../js/extended-applications.js");
  const { CUSTOM_LICKS } = await import("../js/licks/custom-licks.js");
  const additionalDefinitions = [
    ...extendedApplicationDefinitions(registry.LICKS, registry.FRAGMENTS),
    ...CUSTOM_LICKS.flatMap((entry) => entry.practiceDefinitions(entry.lick)),
  ];
  const playable = [];
  const forms = {};
  let skipped = 0;
  for (const tune of COMPILED_TUNES) {
    const record = normalizeCompiledTune(tune);
    if (!record.ok) {
      skipped += 1;
      continue;
    }
    forms[`tune-${tune.id}`] = {
      id: `tune-${tune.id}`,
      title: tune.title,
      keyQuality: tune.keyQuality,
      bars: record.form.bars,
    };
    playable.push(tune);
  }
  function measure(subset) {
    const before = heap();
    const started = performance.now();
    const built = buildPracticeCatalog({
      modules: registry.MODULES,
      tunes: subset,
      licks: registry.LICKS,
      fragments: registry.FRAGMENTS,
      applicationById: registry.applicationById,
      formById: (id) => forms[id] ?? registry.formById(id),
      additionalDefinitions,
    });
    const ms = performance.now() - started;
    const after = heap();
    return {
      tunes: subset.length,
      ms,
      lessons: built.lessons.length,
      applications: built.applications.length,
      charts: built.charts.length,
      choices: built.groups.reduce((sum, group) => sum + group.choices.length, 0),
      retained: delta(after, before),
    };
  }
  note("eager catalog samples");
  const samples = [measure(takeStride(playable, 16)), measure(takeStride(playable, 40))];
  const timeFit = fitLine(samples.map((sample) => ({ x: sample.tunes, y: sample.ms })));
  const heapFit = fitLine(samples.map((sample) => ({ x: sample.tunes, y: sample.retained.heapUsed })));
  const lessonFit = fitLine(samples.map((sample) => ({ x: sample.tunes, y: sample.lessons })));
  const projectedMs = project(timeFit, playable.length);
  const projectedHeap = project(heapFit, playable.length);
  const free = freemem();
  let full = null;
  let skipReason = null;
  if (free < 2 * 1024 * 1024 * 1024) skipReason = "freemem";
  else if (projectedMs == null || projectedMs > TIME_GATE_MS) skipReason = "time";
  else if (projectedHeap == null || projectedHeap > HEAP_GATE) skipReason = "heap";
  else {
    note(`eager catalog full ${playable.length}`);
    heap();
    try {
      full = measure(playable);
    } catch (error) {
      skipReason = "error";
      full = { error: error?.message ?? String(error) };
    }
  }
  emit({
    builder: "buildPracticeCatalog",
    includesClassic: false,
    additionalDefinitions: additionalDefinitions.length,
    scannable: playable.length,
    skipped,
    samples,
    gate: {
      projectedMs,
      projectedHeap,
      projectedLessons: project(lessonFit, playable.length),
      freemem: free,
      ranFull: Boolean(full && !full.error),
      skipReason,
    },
    full,
  });
}

async function phaseEagerTones(specifier) {
  const { COMPILED_TUNES } = await import(specifier);
  const { buildChordToneExercises, chordToneIntervals } = await import("../js/chord-tones.js");
  let naive = null;
  try {
    buildChordToneExercises([COMPILED_TUNES[0]]);
    naive = { threw: false };
  } catch (error) {
    naive = { threw: true, message: error?.message ?? String(error) };
  }
  const supported = [];
  let excluded = 0;
  let excludedChords = 0;
  for (const tune of COMPILED_TUNES) {
    let bad = 0;
    for (const bar of tune.sections.flatMap((section) => section.bars)) {
      for (const chord of barList(bar)) {
        try {
          chordToneIntervals(chord.quality);
        } catch {
          bad += 1;
        }
      }
    }
    if (bad) {
      excluded += 1;
      excludedChords += bad;
    } else {
      supported.push({
        ...tune,
        sections: tune.sections.map((section) => ({
          ...section,
          bars: section.bars.map((bar) => barList(bar)),
        })),
      });
    }
  }
  function measure(subset) {
    const before = heap();
    const started = performance.now();
    const built = buildChordToneExercises(subset);
    const ms = performance.now() - started;
    const after = heap();
    return {
      charts: subset.length,
      ms,
      lessons: built.lessons.length,
      licks: built.licks.length,
      retained: delta(after, before),
    };
  }
  note("chord-tone samples");
  const samples = [measure(takeStride(supported, 16)), measure(takeStride(supported, 48))];
  const timeFit = fitLine(samples.map((sample) => ({ x: sample.charts, y: sample.ms })));
  const heapFit = fitLine(samples.map((sample) => ({ x: sample.charts, y: sample.retained.heapUsed })));
  const projectedMs = project(timeFit, supported.length);
  const projectedHeap = project(heapFit, supported.length);
  const free = freemem();
  let full = null;
  let skipReason = null;
  if (free < 2 * 1024 * 1024 * 1024) skipReason = "freemem";
  else if (projectedMs == null || projectedMs > TIME_GATE_MS) skipReason = "time";
  else if (projectedHeap == null || projectedHeap > HEAP_GATE) skipReason = "heap";
  else {
    note(`chord-tone full ${supported.length}`);
    heap();
    try {
      full = measure(supported);
    } catch (error) {
      skipReason = "error";
      full = { error: error?.message ?? String(error) };
    }
  }
  emit({
    builder: "buildChordToneExercises",
    naive,
    supportedCharts: supported.length,
    excludedCharts: excluded,
    excludedChords,
    samples,
    gate: { projectedMs, projectedHeap, freemem: free, ranFull: Boolean(full && !full.error), skipReason },
    full,
    adaptation: "object bars rewritten as chord arrays; charts with a quality chordToneIntervals rejects are excluded; alt chords are not separate exercises",
  });
}

async function phaseStartup(specifier) {
  const before = heap();
  const registryStarted = performance.now();
  await import("../js/registry.js");
  const registryMs = performance.now() - registryStarted;
  const afterRegistry = heap();
  const catalogStarted = performance.now();
  const catalog = await import(specifier);
  const catalogMs = performance.now() - catalogStarted;
  const afterCatalog = heap();
  emit({
    registryMs,
    registryRetained: delta(afterRegistry, before),
    catalogCount: catalog.COMPILED_TUNES?.length ?? null,
    catalogMs,
    catalogRetained: delta(afterCatalog, afterRegistry),
    combinedRetained: delta(afterCatalog, before),
  });
}

async function phaseLicks(specifier) {
  const timed = await timeImport(specifier);
  const entries = timed.module.CLASSIC_LICKS;
  if (!Array.isArray(entries)) throw new Error("CLASSIC_LICKS is not an array");
  const studies = describeStudies(entries);
  emit({
    coldImportMs: timed.ms,
    retained: timed.retained,
    studies: studies.length,
    variants: studies.reduce((sum, study) => sum + study.variants, 0),
    names: studies,
  });
}

async function phaseImportOnly(specifier, exportName) {
  const timed = await timeImport(specifier);
  const value = timed.module[exportName];
  emit({
    specifier,
    exportName,
    count: Array.isArray(value) ? value.length : null,
    coldImportMs: timed.ms,
    retained: timed.retained,
  });
}

function runChild(phase, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--expose-gc", scriptPath, "--phase", phase, ...args], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.stderr.on("data", (chunk) => { process.stderr.write(chunk); });
    child.on("error", reject);
    child.on("close", (code) => {
      const line = stdout.trim().split("\n").find((item) => item.startsWith("RESULT "));
      if (code !== 0 || !line) {
        reject(new Error(`phase ${phase} exited ${code}\n${stderr}\n${stdout.slice(0, 500)}`));
        return;
      }
      resolve(JSON.parse(line.slice("RESULT ".length)));
    });
  });
}

async function repeat(phase, runs, args = []) {
  const samples = [];
  for (let index = 0; index < runs; index += 1) {
    note(`${phase} ${index + 1}/${runs}`);
    samples.push(await runChild(phase, args));
  }
  return {
    runs,
    coldImportMs: summarize(samples.map((sample) => sample.coldImportMs)),
    retainedHeap: summarize(samples.map((sample) => sample.retained?.heapUsed).filter((value) => value != null)),
    samples,
  };
}

async function collectSizes() {
  const assets = await releaseAssets();
  const files = await Promise.all(assets.paths.map(async (rel) => {
    const data = await readFile(path.join(root, rel));
    return { path: rel, bucket: bucket(rel), raw: data.length };
  }));
  const groups = new Map();
  let raw = 0;
  for (const file of files) {
    raw += file.raw;
    const group = groups.get(file.bucket) ?? { files: 0, raw: 0 };
    group.files += 1;
    group.raw += file.raw;
    groups.set(file.bucket, group);
  }
  const textPaths = files.filter((file) => /\.(js|css|html|json|svg|webmanifest)$/.test(file.path)).map((file) => file.path);
  let textRaw = 0;
  let textGzip = 0;
  let textBrotli = 0;
  for (const rel of textPaths) {
    const packed = compressed(await readFile(path.join(root, rel)));
    textRaw += packed.raw;
    textGzip += packed.gzip;
    textBrotli += packed.brotli;
  }
  const pwa = await readPwaFacts(assets);
  return {
    precacheFiles: files.length,
    precacheRawBytes: raw,
    precacheIncludesCatalog: assets.paths.some((rel) => rel.startsWith("catalog/")),
    precacheIncludesClassicLicks: assets.paths.includes(LICKS_FILE),
    diskPrecacheListsCatalog: pwa.precache.listsCatalog,
    diskPrecacheListsClassicLicks: pwa.precache.listsClassicLicks,
    pwa,
    buckets: Object.fromEntries([...groups.entries()].sort((a, b) => b[1].raw - a[1].raw)),
    textAssets: { files: textPaths.length, raw: textRaw, gzip: textGzip, brotli: textBrotli },
    catalogFile: await optionalFile(CATALOG_FILE),
    classicLicksFile: await optionalFile(LICKS_FILE),
  };
}

function gitFact(args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

function gitBlob(spec) {
  try {
    return execFileSync("git", ["show", spec], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

async function readText(rel) {
  const absolute = path.join(root, rel);
  if (!existsSync(absolute)) return null;
  return readFile(absolute, "utf8");
}

async function readPwaFacts(assets) {
  const precache = await readText(PRECACHE_FILE);
  const version = await readText("js/version.js");
  const sw = await readText("sw.js");
  const headPrecache = gitBlob("HEAD:precache.js");
  const headVersion = gitBlob("HEAD:js/version.js");
  return {
    precache: {
      exists: precache != null,
      matchesHead: precache != null && headPrecache != null && precache === headPrecache,
      matchesWalker: precache != null && assets?.precache != null && precache === assets.precache,
      listsCatalog: Boolean(precache?.includes("catalog/")),
      listsClassicLicks: Boolean(precache?.includes("classic-vocabulary.js")),
    },
    version: {
      exists: version != null,
      matchesHead: version != null && headVersion != null && version === headVersion,
      matchesWalker: version != null && assets?.version != null && version === assets.version,
    },
    sw: {
      exists: sw != null,
      importsPrecache: Boolean(sw?.includes("./precache.js") || sw?.includes("precache.js")),
      usesPrecacheUrls: Boolean(sw?.includes("PRECACHE_URLS")),
      cacheAddAll: Boolean(sw && /cache\.addAll/.test(sw)),
    },
  };
}

function hostInfo() {
  return {
    platform: platform(),
    release: release(),
    arch: arch(),
    cpu: cpus()[0]?.model ?? null,
    cpuCount: cpus().length,
    totalMem: totalmem(),
    freeMem: freemem(),
  };
}

const phaseFlag = process.argv.indexOf("--phase");
if (phaseFlag !== -1) {
  const phase = process.argv[phaseFlag + 1];
  if (phase === "baseline") await phaseBaseline();
  else if (phase === "charts") await phaseCharts();
  else if (phase === "persistence") await phasePersistence();
  else if (phase === "corpus") await phaseCorpus(process.argv[phaseFlag + 2]);
  else if (phase === "eager-catalog") await phaseEagerCatalog(process.argv[phaseFlag + 2]);
  else if (phase === "eager-tones") await phaseEagerTones(process.argv[phaseFlag + 2]);
  else if (phase === "startup") await phaseStartup(process.argv[phaseFlag + 2]);
  else if (phase === "licks") await phaseLicks(process.argv[phaseFlag + 2]);
  else if (phase === "import-only") await phaseImportOnly(process.argv[phaseFlag + 2], process.argv[phaseFlag + 3]);
  else throw new Error(`Unknown phase ${phase}`);
} else if (process.argv.includes("--refresh-licks")) {
  await refreshLicks();
} else {
  await orchestrate();
}

function md(value) {
  return String(value ?? "").replace(/[`|]/g, "").replace(/\s+/g, " ");
}

function int(value) {
  return Number.isFinite(value) ? Math.round(value).toLocaleString("en-US") : "n/a";
}

function ms(value) {
  if (!Number.isFinite(value)) return "n/a";
  if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
  if (value >= 100) return `${Math.round(value)} ms`;
  if (value >= 10) return `${value.toFixed(1)} ms`;
  return `${value.toFixed(2)} ms`;
}

function mib(bytes) {
  if (!Number.isFinite(bytes)) return "n/a";
  const value = bytes / 1048576;
  if (value >= 100) return `${value.toFixed(0)} MiB`;
  if (value >= 10) return `${value.toFixed(1)} MiB`;
  return `${value.toFixed(2)} MiB`;
}

function pct(value) {
  return Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "n/a";
}

function range(summary, format) {
  if (!summary) return "n/a";
  return `${format(summary.median)} (${format(summary.min)}–${format(summary.max)})`;
}

function modelStorage(lessonCount, persistence) {
  if (!lessonCount || !persistence?.lessonCount) return null;
  const perLesson = persistence.compactAllLessonsTwelveKeysBytes / persistence.lessonCount;
  const perRow = persistence.supabaseRowBytes?.mean ?? null;
  const rows = lessonCount * 12 * 2;
  return {
    lessons: lessonCount,
    compactBytes: perLesson * lessonCount,
    rows,
    requests: Math.ceil(rows / persistence.supabaseChunkSize),
    normalizeMs: persistence.normalizeMasteryMs * (lessonCount / persistence.lessonCount),
    rowBytes: perRow == null ? null : perRow * rows,
  };
}

function fileDiskSentence(label, info) {
  if (!info) return `\`${label}\` was not compared to disk.`;
  if (!info.exists) return `\`${label}\` is not on disk.`;
  const head = info.matchesHead ? "matches HEAD" : "differs from HEAD";
  const walker = info.matchesWalker ? "matches the walker" : "differs from the walker";
  return `\`${label}\` on disk ${head} and ${walker}.`;
}

function releaseDiskSentence(pwa) {
  if (!pwa) return "`precache.js` and `js/version.js` were not compared to HEAD or the walker.";
  return `${fileDiskSentence("precache.js", pwa.precache)} ${fileDiskSentence("js/version.js", pwa.version)}`;
}

function swSentence(sw) {
  if (!sw) return "`sw.js` was not read.";
  if (!sw.exists) return "`sw.js` is not on disk.";
  if (sw.importsPrecache && sw.usesPrecacheUrls && sw.cacheAddAll) {
    return "`sw.js` on disk imports `precache.js` and installs `PRECACHE_URLS` with `cache.addAll`.";
  }
  const parts = [
    sw.importsPrecache ? "imports `precache.js`" : "does not import `precache.js`",
    sw.usesPrecacheUrls ? "names `PRECACHE_URLS`" : "does not name `PRECACHE_URLS`",
    sw.cacheAddAll ? "calls `cache.addAll`" : "does not call `cache.addAll`",
  ];
  return `\`sw.js\` on disk ${parts.join(", ")}.`;
}

function chordInventorySentence(shape) {
  if (shape?.inlineAlts == null || shape?.barAlts == null) {
    return `${int(shape.primaryChords)} primary chords and ${int(shape.altChords)} alt chords (${int(shape.symbols)} symbols).`;
  }
  const symbols = shape.primaryChords + shape.inlineAlts + shape.barAlts;
  return `${int(shape.primaryChords)} primary chords, ${int(shape.inlineAlts)} inline alternates, and ${int(shape.barAlts)} bar-level alternates (${int(symbols)} symbols).`;
}

function alternateStorageSentence(shape) {
  if (shape?.inlineAlts == null || shape?.barAlts == null) {
    return "They are not aliased. Alt chords are stored and are not scanned.";
  }
  return `They are not aliased. ${int(shape.inlineAlts)} inline alternates (\`chord.alt\`) and ${int(shape.barAlts)} bar-level alternates (\`bar.alternates\`) are stored apart from that primary list.`;
}

function formProbeSentence(feature) {
  const probe = feature.naiveWrap ?? {};
  if (probe.tuneFormBars) {
    const form = probe.tuneFormBars;
    const formText = form.threw
      ? `\`tuneFormBars\` throws (\`${md(form.message)}\`)`
      : `\`tuneFormBars\` returned ${int(form.bars)} bars${form.chordLists === false ? " whose \`chords\` values are not lists" : ""}`;
    const consumer = probe.consumer;
    let consumerText = "No consumer was called.";
    if (consumer?.called) {
      consumerText = consumer.threw
        ? `\`${consumer.name}\` on that form throws (\`${md(consumer.message)}\`)`
        : `\`${consumer.name}\` on that form did not throw`;
    }
    return `${formText}. ${consumerText}. The legacy column calls \`matchApplication\` on normalized forms and does not call \`tuneFormBars\`.`;
  }
  if (probe.threw != null) {
    const outcome = probe.threw ? `throws (\`${md(probe.message)}\`)` : "did not throw";
    return `An older probe called \`matchApplication\` on the \`tuneFormBars\` result and ${outcome}. That result does not say which of the two calls threw.`;
  }
  return "`tuneFormBars` was not probed.";
}

function renderReport(results) {
  const feature = results.feature;
  const baseSample = results.baseline.samples[0];
  const counts = baseSample.counts;
  const catalog = results.sizes.catalogFile;
  const licks = results.licks;
  const opt = feature.optIn;
  const legacy = feature.legacy;
  const shape = feature.shape;
  const eager = feature.eagerCatalog;
  const tones = feature.eagerTones;
  const startup = feature.startup;
  const dom = feature.dom;
  const diskListsClassic = results.sizes.diskPrecacheListsClassicLicks;
  const walkerListsClassic = results.sizes.precacheIncludesClassicLicks;
  const eagerFull = eager.full && !eager.full.error ? eager.full : null;
  const toneFull = tones.full && !tones.full.error ? tones.full : null;
  const practiceModel = modelStorage(eagerFull?.lessons ?? eager.gate?.projectedLessons, results.persistence);
  const toneModel = modelStorage(toneFull?.lessons, results.persistence);
  const extraCharts = eagerFull ? eagerFull.charts - feature.count : 0;
  const host = results.host;
  const ram = host.totalMem / 1073741824;
  const dirty = results.git.dirtyFiles
    ? `Working tree has ${results.git.dirtyFiles} uncommitted paths, so these figures include files that are not in that commit.`
    : "Working tree was clean.";
  const lickWhen = licks?.measuredAt && Math.abs(Date.parse(licks.measuredAt) - Date.parse(results.measuredAt)) > 60_000
    ? ` Classic-study file figures were refreshed ${licks.measuredAt}.`
    : "";
  const meterRows = Object.entries(shape.barsByMeter)
    .sort((a, b) => b[1] - a[1])
    .map(([meter, bars]) => `| ${meter} | ${int(bars)} |`)
    .join("\n");
  const suffixRows = shape.missingQualitySuffixes
    .map((item) => `\`${item.suffix || "(none)"}\` ${int(item.count)}`)
    .join(", ");
  const rejectionRows = Object.entries(opt.rejections ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([reason, count]) => `| ${reason} | ${int(count)} |`)
    .join("\n");
  const startupRegistry = range(startup.registryMs, ms);
  const startupCatalog = range(startup.catalogMs, ms);
  const startupHeap = range(startup.combinedHeap, mib);
  const lazyCatalog = range(feature.catalogImport.coldImportMs, ms);
  const lazyHeap = range(feature.catalogImport.retainedHeap, mib);
  const baseImport = range(results.baseline.coldImportMs, ms);
  const baseHeap = range(results.baseline.retainedHeap, mib);
  const lickLine = !licks?.present
    ? "`js/licks/classic-vocabulary.js` was not imported."
    : licks.error
      ? `Import of \`js/licks/classic-vocabulary.js\` failed (${licks.error}).`
      : `${int(licks.studies)} studies, ${int(licks.variants)} practice variants, ${int(licks.file.raw)} bytes raw, ${int(licks.file.gzip)} gzip, ${int(licks.file.brotli)} brotli. Cold import ${range(licks.coldImportMs, ms)}, retained heap ${range(licks.retainedHeap, mib)}.`;
  const stale = licks?.coverageStale
    ? `The coverage scan ran with ${int(feature.variants.classicStudies)} classic studies. The file now has ${int(licks.studies)}. Coverage figures stay from the full run until the benchmark is run again.`
    : `The coverage scan and the file measurement both saw ${int(licks?.studies ?? feature.variants.classicStudies)} classic studies.`;
  const eagerSentence = eagerFull
    ? `Measured on ${int(eager.scannable)} normalized tunes: ${ms(eagerFull.ms)}, ${mib(eagerFull.retained.heapUsed)} retained, ${int(eagerFull.lessons)} lessons, ${int(eagerFull.charts)} charts.`
    : `Full build skipped (${eager.gate?.skipReason ?? "not run"}). Sample projection at ${int(eager.scannable)} tunes: ${ms(eager.gate?.projectedMs)}, ${mib(eager.gate?.projectedHeap)}, ${int(eager.gate?.projectedLessons)} lessons. Projection is modeled.`;
  const toneSentence = toneFull
    ? `Measured on ${int(tones.supportedCharts)} adapted charts: ${ms(toneFull.ms)}, ${mib(toneFull.retained.heapUsed)} retained, ${int(toneFull.lessons)} lessons, ${int(toneFull.licks)} lick objects.`
    : `Full filtered build skipped (${tones.gate?.skipReason ?? "not run"}).`;
  const lines = [];
  lines.push("# iReal 1460 scale report");
  lines.push("");
  lines.push(`Measured ${results.measuredAt} on Node \`${results.node}\`, ${host.platform} ${host.release}, ${host.cpu} (${host.cpuCount} vCPU), ${ram.toFixed(1)} GiB RAM. Branch \`${results.git.branch}\` at \`${results.git.head}\`. ${dirty}${lickWhen}`);
  lines.push("");
  lines.push("Figures: [ireal-1460-scale-results.json](ireal-1460-scale-results.json). Benchmark: [../tools/bench-ireal-scale.mjs](../tools/bench-ireal-scale.mjs). Corpus: [../catalog/ireal-tunes.js](../catalog/ireal-tunes.js). Matcher: [../tools/catalog-match.mjs](../tools/catalog-match.mjs).");
  lines.push("");
  lines.push(`**Baseline** is a cold import of \`js/registry.js\`: the live tune list, practice catalog, and chord-tone lessons. **Feature** is \`COMPILED_TUNES\`, imported on its own. Registry does not import it. ${releaseDiskSentence(results.sizes.pwa)}`);
  lines.push("");
  lines.push("## Reproduce");
  lines.push("");
  lines.push("```bash");
  lines.push("node --expose-gc tools/bench-ireal-scale.mjs");
  lines.push("node --expose-gc tools/bench-ireal-scale.mjs --refresh-licks");
  lines.push("```");
  lines.push("");
  lines.push("Zero npm dependencies. Each cold import is a fresh `node --expose-gc` process. Retained heap is `process.memoryUsage().heapUsed` after `global.gc()`. Gzip is zlib level 6. Brotli is quality 5. `--refresh-licks` remeasures [../js/licks/classic-vocabulary.js](../js/licks/classic-vocabulary.js) and rewrites this report. It does not rescan the corpus.");
  lines.push("");
  lines.push("## Measured and modeled");
  lines.push("");
  lines.push("**Measured.** Live module sizes and the precache walker. Cold imports of the registry, of `catalog/ireal-tunes.js`, and of both in one process. Written bars, chord symbols, and meters from each bar's `timeSignature`. Opt-in `createCoverageReport({ exampleLimit: 0 })` and legacy `matchApplication` on the same normalized forms. `buildPracticeCatalog` on those forms. `buildChordToneExercises` on charts rewritten as chord arrays. `chartGrid` for every corpus chart at concert piano, and a transposition sample. Title search. Live mastery JSON and `practice_progress` rows.");
  lines.push("");
  lines.push("**Modeled or calculated, and labeled again below.** DOM element counts, from measured grids and the `createElement` calls in `renderChartGrid` and `library-ui.js`. The all-keys transposition time, scaled from the sample. Storage if every eager lesson were passed in 12 keys, scaled from the live filled snapshot. The usual ~5 MiB `localStorage` cap. No browser was opened.");
  lines.push("");
  lines.push("Separate processes measured the registry, the catalog import, the practice build, and the chord-tone build. Adding those heaps is not a measured joint graph. The one-process registry-plus-catalog figure is the joint import.");
  lines.push("");
  lines.push("## Corpus");
  lines.push("");
  lines.push(`\`CORPUS\` is ${feature.corpus?.playlist ?? "Jazz 1460"}, ${int(feature.count)} tunes, content \`${feature.corpus?.contentSha256 ?? ""}\`. ${int(shape.writtenBars)} written bars (median ${shape.bars.median.toFixed(0)}, mean ${shape.bars.mean.toFixed(1)}, ${int(shape.bars.min)}–${int(shape.bars.max)}). ${chordInventorySentence(shape)} Repeats are not expanded.`);
  lines.push("");
  lines.push("| Meter | Written bars |");
  lines.push("| --- | ---: |");
  lines.push(meterRows);
  lines.push("");
  const skipText = Object.keys(feature.normalize.byReason).length
    ? ` Skipped ${int(feature.normalize.skipped)} (${Object.entries(feature.normalize.byReason).map(([reason, count]) => `${reason} ${int(count)}`).join(", ")}).`
    : ` Skipped ${int(feature.normalize.skipped)}.`;
  lines.push(`${int(shape.tunesEntirelyFourQuarter)} tunes are 4/4 throughout. ${int(shape.tunesWithOtherMeter)} contain another meter, ${int(shape.tunesMixedMeter)} of them changing meter mid-chart. The opt-in normalizer keeps each bar's quarter length, so one odd bar does not drop the tune. It counted ${int(feature.normalize.otherMeterBars)} bars that are not four quarters and scanned ${int(feature.normalize.scannable)} tunes.${skipText}`);
  lines.push("");
  lines.push(`${int(shape.missingQuality)} primary chords have a suffix and no canonical quality (${suffixRows}). ${alternateStorageSentence(shape)}`);
  lines.push("");
  lines.push(`| Payload | Raw | Gzip | Brotli |`);
  lines.push(`| --- | ---: | ---: | ---: |`);
  lines.push(`| \`catalog/ireal-tunes.js\` | ${int(catalog.raw)} | ${int(catalog.gzip)} | ${int(catalog.brotli)} |`);
  lines.push(`| Search index \`{id,title,composer,style,key,keyQuality}\` | ${int(feature.indexBytes.raw)} | ${int(feature.indexBytes.gzip)} | ${int(feature.indexBytes.brotli)} |`);
  lines.push(`| Id list for ${int(feature.count)} charts | ${int(feature.idListBytes)} | | |`);
  lines.push("");
  lines.push(`Cold import of the catalog module, ${feature.catalogImport.runs} runs: ${lazyCatalog}, retained ${lazyHeap}.`);
  lines.push("");
  lines.push("## Startup");
  lines.push("");
  lines.push("| Path | Time | Retained heap | What it holds |");
  lines.push("| --- | ---: | ---: | --- |");
  lines.push(`| Baseline \`js/registry.js\`, ${results.baseline.runs} runs | ${baseImport} | ${baseHeap} | ${int(counts.tunes)} tunes, ${int(counts.lessons)} lessons |`);
  lines.push(`| Feature, catalog module alone | ${lazyCatalog} | ${lazyHeap} | ${int(feature.catalogImport.samples[0].count)} tunes, no practice build |`);
  lines.push(`| Registry then catalog, one process | registry ${startupRegistry}, then catalog ${startupCatalog} | ${startupHeap} after both | Joint import, still no corpus practice build |`);
  lines.push(`| Baseline warm \`buildPracticeCatalog\` | ${ms(baseSample.warmPracticeCatalogMs)} | | ${int(baseSample.warmRebuiltLessons)} lessons on the live tunes |`);
  lines.push(`| Baseline warm chord tones | ${ms(baseSample.warmChordToneMs)} | | ${int(counts.chordToneLessons)} lessons on ${int(counts.chartLibrary)} charts |`);
  lines.push("");
  lines.push(`Live graph after registry init: ${int(counts.licks)} licks, ${int(counts.modules)} modules, ${int(counts.practiceLessons)} practice lessons, ${int(counts.variants)} practice variants, ${int(counts.practiceChoices)} choices. A cold \`js/charts.js\` import matches registry (${range(results.charts.coldImportMs, ms)}) because it pulls the same graph.`);
  lines.push("");
  lines.push(`Eager \`buildPracticeCatalog\` on normalized corpus forms, classic studies excluded. Inside that builder, placement is \`matchApplication\`, not \`auditVariant\`. ${eagerSentence}${extraCharts > 0 ? ` ${int(extraCharts)} of those chart rows ${extraCharts === 1 ? "is an excerpt title" : "are excerpt titles"} the builder did not match to a corpus tune.` : ""}`);
  lines.push("");
  lines.push(`Eager chord tones on the raw corpus ${tones.naive.threw ? `throw (\`${md(tones.naive.message)}\`)` : "return"} because bars are objects. ${toneSentence} ${int(tones.excludedCharts)} charts (${int(tones.excludedChords)} chords) stay out because \`chordToneIntervals\` rejects the quality.`);
  lines.push("");
  lines.push("## Matching");
  lines.push("");
  lines.push(feature.variants.matcherExportsBoundedMode
    ? `Opt-in numbers come from \`createCoverageReport\` with \`exampleLimit: ${int(opt.exampleLimit)}\`. That counts every spot and keeps ${int(opt.placementsStored)} placement objects and ${int(opt.rejectionExamples)} rejection examples.`
    : "The opt-in report stores placements. This run kept counters only.");
  lines.push("");
  lines.push(`The opt-in set is ${int(feature.variants.total)} variants (${Object.entries(feature.variants.bySource).map(([kind, count]) => `${kind} ${int(count)}`).join(", ")}), including ${int(feature.variants.classicStudies)} classic studies. Legacy \`matchApplication\` ran on the ${int(feature.variants.legacyRunnable)} variants that have a pattern and elements. Both saw the same ${int(opt.forms)} normalized forms.`);
  lines.push("");
  lines.push("| Matcher | Comparisons | Hits | Spots | Hit rate | Time | Per form |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  lines.push(`| Opt-in \`createCoverageReport\` | ${int(opt.comparisons)} | ${int(opt.hits)} | ${int(opt.spots)} | ${pct(opt.hitRate)} | ${ms(opt.ms)} | ${ms(opt.msPerForm)} |`);
  lines.push(`| Legacy \`matchApplication\` | ${int(legacy.comparisons)} | ${int(legacy.hits)} | ${int(legacy.spots)} | ${pct(legacy.hitRate)} | ${ms(legacy.ms)} | ${ms(legacy.msPerForm)} |`);
  lines.push("");
  lines.push(`A sampled open chart, ${int(opt.oneChartMs?.n)} tunes spread through the corpus, is ${range(opt.oneChartMs, ms)} for \`auditVariant\` against every variant. The same kind of sample inside the legacy pass is ${range(legacy.oneChartMs, ms)}. The full opt-in pass averages ${ms(opt.msPerForm)} per scanned tune, normalize included.`);
  lines.push("");
  lines.push(`Of ${int(feature.disagreement.legacyRunnable)} variants run both ways, ${int(feature.disagreement.fewerOptSpots)} have fewer opt-in spots, ${int(feature.disagreement.moreOptSpots)} have more, and ${int(feature.disagreement.equalSpots)} tie. Opt-in rejection tallies (not stored examples):`);
  lines.push("");
  lines.push("| Reason | Count |");
  lines.push("| --- | ---: |");
  lines.push(rejectionRows);
  lines.push("");
  lines.push(`Both matchers saw the normalized forms. \`matchApplication\` does not read meter blocks, endings, or suffix spelling, and its spot bar is \`floor(beat / 4) + 1\`. ${formProbeSentence(feature)} ${int(opt.matchedVariants)} opt-in variants and ${int(legacy.matchedVariants)} legacy variants place at least once. Opt-in errors ${int(opt.errors)}, legacy errors ${int(legacy.errors)}.`);
  lines.push("");
  lines.push("## DOM and search");
  lines.push("");
  lines.push(`Concert-piano \`chartGrid\` on ${int(feature.count)} tunes took ${ms(dom.pianoMs)} and describes ${int(dom.elements)} elements (${range(dom.perChart, (value) => int(value))} per chart). ${int(dom.nestedAlts)} nested alts are on the chord object. \`renderChartGrid\` does not make them elements. A transposition sample of ${int(dom.matrixSample.tunes)} tunes × ${int(dom.matrixSample.instruments)} instruments × ${int(dom.matrixSample.keys)} keys was ${ms(dom.matrixSample.msPerGrid)} per grid. Scaling that rate to every corpus chart is ${ms(dom.matrixModeled.ms)} for ${int(dom.matrixModeled.grids)} grids. That scale is modeled. The charts screen builds one grid.`);
  lines.push("");
  lines.push("| List | Elements | Kind |");
  lines.push("| --- | ---: | --- |");
  lines.push(`| Browse ${int(feature.count)} chart rows | ${int(dom.browseAll)} | Calculated, 6 per row |`);
  lines.push(`| Browse window of 40 rows | ${int(dom.browseWindow40)} | Chosen window |`);
  lines.push(`| Rotation of 10 charts | ${int(dom.rotation10)} | Calculated |`);
  lines.push(`| One open chart | ${int(dom.perChart.median)} | Measured grid, median |`);
  lines.push("");
  lines.push(`Title search, 50 iterations, same \`toLocaleLowerCase().includes\` test as Browse Charts:`);
  lines.push("");
  lines.push("| Query | Matches | Per query |");
  lines.push("| --- | ---: | ---: |");
  lines.push(`| Empty | ${int(feature.search.naiveEmpty.matches)} | ${ms(feature.search.naiveEmpty.msPerQuery)} |`);
  lines.push(`| \`a\` | ${int(feature.search.naiveLetter.matches)} | ${ms(feature.search.naiveLetter.msPerQuery)} |`);
  lines.push(`| \`${md(feature.search.naiveSelective.query)}\` | ${int(feature.search.naiveSelective.matches)} | ${ms(feature.search.naiveSelective.msPerQuery)} |`);
  lines.push(`| Pre-lowercased empty / \`a\` / selective | ${int(feature.search.indexedEmpty.matches)} / ${int(feature.search.indexedLetter.matches)} / ${int(feature.search.indexedSelective.matches)} | ${ms(feature.search.indexedEmpty.msPerQuery)} / ${ms(feature.search.indexedLetter.msPerQuery)} / ${ms(feature.search.indexedSelective.msPerQuery)} |`);
  lines.push("");
  lines.push(`Sorting ${int(feature.search.sortedCount)} titles took ${ms(feature.search.sortMs)}.`);
  lines.push("");
  lines.push("## Precache and offline");
  lines.push("");
  lines.push(`The walker behind \`tools/generate-precache.mjs\` currently lists ${int(results.sizes.precacheFiles)} files, ${int(results.sizes.precacheRawBytes)} bytes. It ${results.sizes.precacheIncludesCatalog ? "includes" : "does not include"} \`catalog/\`. It ${walkerListsClassic ? "includes" : "does not include"} \`${LICKS_FILE}\`. \`precache.js\` on disk ${results.sizes.diskPrecacheListsCatalog ? "lists" : "does not list"} the catalog and ${diskListsClassic ? "lists" : "does not list"} the classic-study file. ${fileDiskSentence("precache.js", results.sizes.pwa?.precache)} ${swSentence(results.sizes.pwa?.sw)}`);
  lines.push("");
  lines.push("| Bucket | Files | Raw bytes |");
  lines.push("| --- | ---: | ---: |");
  for (const [name, group] of Object.entries(results.sizes.buckets)) {
    lines.push(`| \`${name}\` | ${int(group.files)} | ${int(group.raw)} |`);
  }
  lines.push("");
  const catalogInWalker = results.sizes.precacheIncludesCatalog;
  const catalogPhrase = catalogInWalker ? "catalog included" : "catalog not included";
  const catalogInstall = catalogInWalker
    ? "The catalog file is already in the walker totals."
    : `Adding the catalog file to that install is arithmetic on the measured sizes: raw ${int(results.sizes.precacheRawBytes + (catalog?.raw ?? 0))}, plus ${int(catalog?.gzip)} gzip for the catalog alone.`;
  lines.push(`Text assets in the walker (${int(results.sizes.textAssets.files)} files, ${catalogPhrase}): ${int(results.sizes.textAssets.raw)} raw, ${int(results.sizes.textAssets.gzip)} gzip, ${int(results.sizes.textAssets.brotli)} brotli. ${catalogInstall} A host that gzips would transfer the gzip size. Cache Storage of decoded bodies was not measured.`);
  lines.push("");
  lines.push("## localStorage and Supabase");
  lines.push("");
  lines.push("Live progress, measured on the current lesson list:");
  lines.push("");
  lines.push("| Snapshot | localStorage JSON | Supabase rows |");
  lines.push("| --- | ---: | ---: |");
  lines.push(`| Empty compact snapshot | ${int(results.persistence.compactEmptyBytes)} bytes | 0 |`);
  lines.push(`| One lesson, one passed key | ${int(results.persistence.compactOneLessonBytes)} bytes | ${int(results.persistence.supabaseOnePassRows)} |`);
  lines.push(`| Every live lesson, 12 keys, pass and learn | ${mib(results.persistence.compactAllLessonsTwelveKeysBytes)} | ${int(results.persistence.supabaseRowsAllLessonsTwelveKeys)} |`);
  lines.push("");
  lines.push(`Empty \`emptyMastery\` is ${ms(results.persistence.emptyMasteryMs)}. \`normalizeMastery\` is ${ms(results.persistence.normalizeMasteryMs)} at ${int(results.persistence.lessonCount)} lessons. The filled snapshot's journal is ${int(results.persistence.journalKeys)} keys and ${int(results.persistence.journalChars)} characters. Mean row ${results.persistence.supabaseRowBytes.mean.toFixed(0)} bytes. Upserts are chunks of ${int(results.persistence.supabaseChunkSize)} (${int(results.persistence.supabaseRequests)} requests for the filled list). \`MY_CHARTS\` for the live ${int(results.persistence.myChartsLiveCount)} ids is ${int(results.persistence.myChartsLiveBytes)} bytes. The corpus id list is ${int(feature.idListBytes)} bytes.`);
  lines.push("");
  if (practiceModel) {
    lines.push(`If the eager practice lessons all existed and were passed in 12 keys, both kinds: ${int(practiceModel.lessons)} lessons, compact JSON ${mib(practiceModel.compactBytes)}, ${int(practiceModel.rows)} rows, ${int(practiceModel.requests)} upserts, \`normalizeMastery\` ~${ms(practiceModel.normalizeMs)}. The lesson count is ${eagerFull ? "measured" : "projected"}. Bytes, rows, and the walk time are modeled from the live filled snapshot. The walk scale ignores the fixed module loop, so it is a ceiling. Chord-tone lessons, same scaling${toneModel ? `: ${int(toneModel.lessons)} lessons, ${mib(toneModel.compactBytes)}, ${int(toneModel.rows)} rows` : ""}. These ceilings were not written to a browser or to Supabase.`);
    lines.push("");
  }
  lines.push("The common 5 MiB origin cap was not probed. The filled live journal is already larger than that cap. Sparsity is what keeps today's storage small.");
  lines.push("");
  lines.push("## Classic studies");
  lines.push("");
  lines.push(lickLine);
  lines.push("");
  lines.push(stale);
  lines.push("");
  lines.push("Names from this file measurement:");
  lines.push("");
  if (licks?.names?.length) {
    for (const study of licks.names) lines.push(`- \`${study.id}\` — ${study.name} (${int(study.variants)} variants)`);
  } else {
    lines.push("- none");
  }
  lines.push("");
  lines.push("Run `--refresh-licks` after the study list changes. Run the full benchmark to refresh coverage, eager builds, and startup.");
  lines.push("");
  lines.push("## Recommendations");
  lines.push("");
  lines.push(`1. Import \`COMPILED_TUNES\` when Browse Charts opens. A cold import is ${lazyCatalog} and ${lazyHeap}. Baseline startup is already ${baseImport} and ${baseHeap}. Loading both in one process retains ${startupHeap}.`);
  lines.push(`2. Do not pass the corpus to \`buildPracticeCatalog\` at startup. ${eagerSentence}`);
  lines.push(`3. Do not call \`buildChordToneExercises\` on the raw corpus. ${tones.naive.threw ? `It throws (\`${md(tones.naive.message)}\`).` : ""} The adapted, filtered build is the number above, and it still covers only ${int(tones.supportedCharts)} of ${int(feature.count)} charts.`);
  lines.push(`4. Match the chart that was opened. One form is ${range(opt.oneChartMs, ms)} in the opt-in matcher. Do not keep the spot list: the opt-in pass saw ${int(opt.spots)} spots and stored none.`);
  lines.push(`5. Window the browse list. Filtering ${int(feature.count)} titles is ${ms(feature.search.naiveEmpty.msPerQuery)} for an empty query. Mounting every row is ${int(dom.browseAll)} elements. A 40-row window is ${int(dom.browseWindow40)}.`);
  const walkerCatalogText = results.sizes.precacheIncludesCatalog ? "includes `catalog/`" : "omits `catalog/`";
  const diskClassicText = diskListsClassic ? "lists the classic-study file" : "does not list the classic-study file";
  const precacheHeadText = results.sizes.pwa?.precache
    ? (results.sizes.pwa.precache.matchesHead ? "`precache.js` on disk matches HEAD." : "`precache.js` on disk differs from HEAD.")
    : "";
  lines.push(`6. Leave the catalog module out of \`PRECACHE_URLS\`. The walker ${walkerCatalogText}. The classic-study file is ${int(licks?.file?.raw)} bytes under \`js/\` and ${walkerListsClassic ? "is" : "is not"} in the walker list. \`precache.js\` on disk ${diskClassicText}. ${precacheHeadText}`);
  lines.push("7. Register a corpus lesson when the player earns it. Compact progress for one pass is " + `${int(results.persistence.compactOneLessonBytes)} bytes and one row. \`emptyMastery\` walks every registered lesson.`);
  return `${lines.join("\n")}\n`;
}

function assertReport(results, markdown) {
  const problems = [];
  if (results.feature.count !== 1460) problems.push(`tune count ${results.feature.count}`);
  if (results.feature.shape.writtenBars < 1000) problems.push("written bars");
  if (results.feature.optIn.placementsStored !== 0) problems.push("placements stored");
  if (results.feature.legacy.placementsStored !== 0) problems.push("legacy placements stored");
  if (markdown.includes("/home/")) problems.push("absolute path");
  if (/handoff/i.test(markdown)) problems.push("handoff");
  if (markdown.includes("structuredClone")) problems.push("tiled clone");
  if (!markdown.includes("**Measured.**")) problems.push("measured section");
  if (!results.feature.variants || results.feature.optIn.forms < 800) problems.push("opt-in forms");
  if (problems.length) throw new Error(`Benchmark checks failed: ${problems.join(", ")}`);
}

async function writeOutputs(results) {
  const markdown = renderReport(results);
  assertReport(results, markdown);
  await mkdir(path.dirname(RESULTS_PATH), { recursive: true });
  await writeFile(RESULTS_PATH, `${JSON.stringify(results, null, 2)}\n`);
  await writeFile(REPORT_PATH, markdown);
  process.stdout.write(`Wrote ${path.relative(root, RESULTS_PATH)} and ${path.relative(root, REPORT_PATH)}\n`);
}

async function orchestrate() {
  const catalogUrl = pathToFileURL(path.join(root, CATALOG_FILE)).href;
  const lickUrl = pathToFileURL(path.join(root, LICKS_FILE)).href;
  note("sizes");
  const sizes = await collectSizes();
  if (!sizes.catalogFile.present) throw new Error("catalog/ireal-tunes.js is missing");
  note("baseline");
  const baseline = await repeat("baseline", COLD_RUNS);
  note("charts");
  const charts = await repeat("charts", 3);
  note("module imports");
  const practiceOnly = await repeat("import-only", 3, ["../js/practice-catalog.js", "buildPracticeCatalog"]);
  const tunesOnly = await repeat("import-only", 3, ["../js/tunes.js", "TUNES"]);
  note("persistence");
  const persistence = await runChild("persistence");
  note("catalog import");
  const catalogImport = await repeat("import-only", 3, [catalogUrl, "COMPILED_TUNES"]);
  note("corpus");
  const corpus = await runChild("corpus", [catalogUrl]);
  note("eager catalog");
  const eagerCatalog = await runChild("eager-catalog", [catalogUrl]);
  note("eager tones");
  const eagerTones = await runChild("eager-tones", [catalogUrl]);
  note("startup");
  const startupSamples = [];
  for (let index = 0; index < 3; index += 1) startupSamples.push(await runChild("startup", [catalogUrl]));
  const startup = {
    runs: startupSamples.length,
    registryMs: summarize(startupSamples.map((sample) => sample.registryMs)),
    catalogMs: summarize(startupSamples.map((sample) => sample.catalogMs)),
    combinedHeap: summarize(startupSamples.map((sample) => sample.combinedRetained.heapUsed)),
    catalogHeap: summarize(startupSamples.map((sample) => sample.catalogRetained.heapUsed)),
    samples: startupSamples,
  };
  let licks = { present: false, measuredAt: new Date().toISOString() };
  if (sizes.classicLicksFile.present) {
    try {
      const measured = await repeat("licks", 3, [lickUrl]);
      licks = {
        present: true,
        measuredAt: new Date().toISOString(),
        studies: measured.samples[0].studies,
        variants: measured.samples[0].variants,
        names: measured.samples[0].names,
        coldImportMs: measured.coldImportMs,
        retainedHeap: measured.retainedHeap,
        file: sizes.classicLicksFile,
        coverageStudies: corpus.variants.classicStudies,
        coverageStale: measured.samples[0].studies !== corpus.variants.classicStudies,
      };
    } catch (error) {
      licks = {
        present: true,
        measuredAt: new Date().toISOString(),
        error: error.message,
        file: sizes.classicLicksFile,
        coverageStudies: corpus.variants.classicStudies,
        coverageStale: true,
      };
    }
  }
  const dirty = gitFact(["status", "--porcelain"]);
  const results = {
    measuredAt: new Date().toISOString(),
    node: process.version,
    host: hostInfo(),
    git: {
      branch: gitFact(["rev-parse", "--abbrev-ref", "HEAD"]),
      head: gitFact(["rev-parse", "HEAD"]),
      dirtyFiles: dirty ? dirty.split("\n").filter(Boolean).length : 0,
    },
    method: {
      coldRuns: "separate node --expose-gc processes; heap after global.gc()",
      gzip: "zlib gzip level 6",
      brotli: "zlib brotli quality 5",
      bars: "written section.bars; meter is each bar's timeSignature, carried forward; 4/4 and 2/2 are four quarters",
      optIn: "createCoverageReport exampleLimit 0; counts every spot; stores no placement or rejection example",
      legacy: "matchApplication on the same normalized forms; buildPracticeCatalog does not include classic studies",
      chordTones: "raw corpus throws on object bars; filtered run rewrites bars to arrays and drops charts whose qualities chordToneIntervals rejects",
      dom: "element counts follow renderChartGrid and library-ui createElement plans; no browser layout",
      bounded: "no placement lists; per-variant spot totals discarded after the disagreement count",
    },
    sizes,
    baseline,
    charts,
    practiceModuleOnly: practiceOnly,
    tunesModuleOnly: tunesOnly,
    persistence,
    feature: {
      corpus: corpus.corpus,
      count: corpus.count,
      shape: corpus.shape,
      normalize: corpus.normalize,
      variants: corpus.variants,
      naiveWrap: corpus.naiveWrap,
      optIn: corpus.optIn,
      legacy: corpus.legacy,
      disagreement: corpus.disagreement,
      search: corpus.search,
      indexBytes: corpus.indexBytes,
      idListBytes: corpus.idListBytes,
      dom: corpus.dom,
      catalogImport,
      eagerCatalog,
      eagerTones,
      startup,
    },
    licks,
  };
  await writeOutputs(results);
}

async function refreshLicks() {
  if (!existsSync(RESULTS_PATH)) throw new Error("Run the full benchmark before --refresh-licks");
  const results = JSON.parse(await readFile(RESULTS_PATH, "utf8"));
  if (!results.feature?.optIn) throw new Error("Existing results have no corpus scan");
  const file = await optionalFile(LICKS_FILE);
  const assets = await releaseAssets();
  const pwa = await readPwaFacts(assets);
  results.sizes.classicLicksFile = file;
  results.sizes.pwa = pwa;
  results.sizes.precacheIncludesCatalog = assets.paths.some((rel) => rel.startsWith("catalog/"));
  results.sizes.precacheIncludesClassicLicks = assets.paths.includes(LICKS_FILE);
  results.sizes.diskPrecacheListsCatalog = pwa.precache.listsCatalog;
  results.sizes.diskPrecacheListsClassicLicks = pwa.precache.listsClassicLicks;
  if (!file.present) {
    results.licks = { present: false, measuredAt: new Date().toISOString(), coverageStudies: results.feature.variants.classicStudies, coverageStale: true };
  } else {
    const measured = await repeat("licks", 3, [pathToFileURL(path.join(root, LICKS_FILE)).href]);
    results.licks = {
      present: true,
      measuredAt: new Date().toISOString(),
      studies: measured.samples[0].studies,
      variants: measured.samples[0].variants,
      names: measured.samples[0].names,
      coldImportMs: measured.coldImportMs,
      retainedHeap: measured.retainedHeap,
      file,
      coverageStudies: results.feature.variants?.classicStudies ?? null,
      coverageStale: measured.samples[0].studies !== results.feature.variants?.classicStudies,
    };
  }
  await writeOutputs(results);
}
