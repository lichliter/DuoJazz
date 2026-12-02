import { workbookApplicationDefinitions } from "./workbook-applications.js";

const pc = (n) => ((n % 12) + 12) % 12;
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const near = (a, b) => Math.abs(a - b) < 1e-6;

export function chordFamily(quality) {
  if (typeof quality !== "string" || !quality) return null;
  if (quality === "halfdim7" || quality === "minor7b5") return "halfdim";
  if (quality.startsWith("diminished")) return "dim";
  if (quality.startsWith("major")) return "major";
  if (quality.startsWith("minor")) return "minor";
  if (quality.startsWith("dominant") && quality !== "dominant7sus") return "dominant";
  return quality;
}

const timelineCache = new WeakMap();
const soundEndCache = new WeakMap();

export function formTimeline(form) {
  const cached = timelineCache.get(form);
  if (cached) return cached;
  let beat = 0;
  const timeline = form.bars.flatMap((bar) => (bar.chords ?? bar).map((chord) => {
    const event = { ...chord, beat, end: beat + (chord.durationBeats ?? 4) };
    beat = event.end;
    return event;
  }));
  timelineCache.set(form, timeline);
  return timeline;
}

export function variantSoundEnd(variant) {
  const cached = soundEndCache.get(variant);
  if (cached !== undefined) return cached;
  let beat = -(variant.pickupBeats ?? 0);
  let end = 0;
  for (const element of variant.elements) {
    if (element.type === "note") end = beat + element.beats;
    beat += element.beats;
  }
  soundEndCache.set(variant, end);
  return end;
}

/** Every sounding beat must fit the stated harmony, including sustained notes. */
export function matchesAt(timeline, variant, start, anchor, needed = variantSoundEnd(variant), startIndex = 0) {
  let position = 0;
  let ti = startIndex;
  for (const expected of variant.pattern) {
    const end = Math.min(position + expected.beats, needed);
    for (let cursor = position; cursor < end - 1e-6;) {
      const pos = start + cursor;
      while (ti < timeline.length && timeline[ti].end <= pos + 1e-6) ti += 1;
      const actual = ti < timeline.length && timeline[ti].beat <= pos + 1e-6 ? timeline[ti] : null;
      if (!actual) return false;
      const qualityOk = expected.qualities
        ? expected.qualities.includes(actual.quality)
        : chordFamily(actual.quality) === expected.family;
      if (!qualityOk || pc(actual.intervalFromTonic) !== pc(anchor + expected.root)) return false;
      const next = Math.min(end, actual.end - start);
      if (!(next > cursor + 1e-6)) return false;
      cursor = next;
    }
    position += expected.beats;
    if (position >= needed - 1e-6) return true;
  }
  return false;
}

export function matchApplication(form, variant) {
  const timeline = formTimeline(form);
  const needed = variantSoundEnd(variant);
  const spots = [];
  let lastEnd = -Infinity;
  for (const [index, event] of timeline.entries()) {
    const previous = timeline[index - 1];
    // A chord held over another bar is one opportunity, not a new entrance.
    const firstChord = variant.pattern[0];
    const sameAsPrevious = previous
      && pc(previous.intervalFromTonic) === pc(event.intervalFromTonic)
      && (firstChord.qualities
        ? firstChord.qualities.includes(previous.quality) && firstChord.qualities.includes(event.quality)
        : chordFamily(previous.quality) === chordFamily(event.quality));
    if (variant.pattern.length === 1 && sameAsPrevious) continue;
    const pickupBeats = variant.pickupBeats ?? 0;
    if (event.beat - pickupBeats < lastEnd - 1e-6) continue;
    const anchor = event.intervalFromTonic - variant.pattern[0].root;
    if (!matchesAt(timeline, variant, event.beat, anchor, needed, index)) continue;
    spots.push({
      bar: Math.floor(event.beat / 4) + 1, beatOffset: event.beat % 4,
      anchorInterval: anchor, fragment: "full", elements: variant.elements,
      pickup: pickupBeats > 0, pickupBeats,
      variantId: variant.id,
    });
    lastEnd = event.beat + needed;
  }
  return spots;
}

const QUALITY = { major: "major7", minor: "minor7", dominant: "dominant7", halfdim: "minor7b5", dim: "diminished7" };

function exampleQuality(definition, variant, event) {
  if (event.quality) return event.quality;
  if (event.family === "major" && definition.id.includes("lydian")) return "major7b5";
  if (event.family !== "dominant") return QUALITY[event.family];
  if (["jcdp", "tdp", "dss"].includes(definition.lickId)) return "dominant7s9";
  if (definition.lickId === "gts") return variant.id.includes("natural") ? "dominant9" : "dominant7b9";
  if (definition.lickId === "hsr" && definition.id === "altered-dominant" && variant.id === "original") return "dominant7b9";
  if (definition.lickId === "emr" || definition.id.includes("altered")
    || definition.id === "minor-resolution" || variant.id.includes("minor-resolution") || variant.id.includes("flat-nine")) return "dominant7alt";
  if (definition.id.includes("flat-nine")) return definition.lickId === "tisc" || definition.lickId === "lg" ? "dominant7b9" : "dominant7alt";
  if (definition.lickId === "dlr") return "dominant7b9";
  if (definition.id.includes("lydian") || variant.id.includes("lydian")) return "dominant7s11";
  return QUALITY.dominant;
}

function exampleForm(id, definition, variant, keyQuality) {
  const events = variant.pattern.map((item) => ({ ...item }));
  const total = events.reduce((sum, event) => sum + event.beats, 0);
  if (total < 32) events.push({ ...events.at(-1), beats: 32 - total });
  const bars = [];
  let beat = 0;
  for (const event of events) {
    let remaining = event.beats;
    while (remaining > 1e-6) {
      if (near(beat % 4, 0)) bars.push({ chords: [] });
      const duration = Math.min(4 - (beat % 4), remaining);
      bars.at(-1).chords.push({ intervalFromTonic: event.root, quality: exampleQuality(definition, variant, event), durationBeats: duration });
      beat += duration;
      remaining -= duration;
    }
  }
  const title = definition.exampleTitle ?? "Workbook example";
  return { id, title, shortTitle: title, source: definition.source ?? `Essential Jazz Vocabulary Workbook, p. ${variant.page ?? definition.page}. ${definition.note}`.trim(), keyQuality, bars };
}

export function buildPracticeCatalog({ modules, tunes, licks, fragments, applicationById, formById, additionalDefinitions = [] }) {
  const definitions = [...workbookApplicationDefinitions(licks, fragments), ...additionalDefinitions];
  const charts = tunes.map((tune) => ({ id: tune.id, title: tune.title }));
  const chartsById = new Map(charts.map((chart) => [chart.id, chart]));
  const chartsBySlug = new Map();
  for (const chart of charts) {
    const key = slug(chart.title);
    if (!chartsBySlug.has(key)) chartsBySlug.set(key, chart);
  }
  const sources = [];
  const seenFormIds = new Set();
  for (const module of modules) {
    for (const lesson of module.lessons) {
      if (lesson.kind !== "integrate" || lesson.group === "your-tunes") continue;
      const app = applicationById(lesson.applicationId);
      const form = formById(app.formId);
      const title = ["minor-home", "altered-dominant"].includes(app.id) ? "Autumn Leaves" : lesson.coverTitle;
      const titleSlug = slug(title);
      let chart = chartsById.get(lesson.tuneId ?? app.tuneId ?? form.tuneId) ?? chartsBySlug.get(titleSlug);
      if (!chart && title === "Billie's Bounce") chart = chartsById.get("nows-time");
      if (!chart) {
        chart = { id: titleSlug, title };
        charts.push(chart);
        chartsById.set(chart.id, chart);
        if (!chartsBySlug.has(titleSlug)) chartsBySlug.set(titleSlug, chart);
      }
      if (!seenFormIds.has(form.id)) {
        seenFormIds.add(form.id);
        sources.push({ chart, form, key: lesson.defaultKeyId, moduleId: module.id });
      }
    }
  }
  for (const tune of tunes) {
    sources.push({ chart: chartsById.get(tune.id), form: formById(`tune-${tune.id}`), key: tune.key });
  }

  const modulesById = new Map(modules.map((module) => [module.id, module]));
  const licksById = new Map(licks.map((lick) => [lick.id, lick]));
  const sourcesByModule = new Map();
  for (const source of sources) {
    if (!source.moduleId) continue;
    let list = sourcesByModule.get(source.moduleId);
    if (!list) {
      list = [];
      sourcesByModule.set(source.moduleId, list);
    }
    list.push(source);
  }
  const moduleGroupCounts = new Map();

  const forms = {};
  const groups = [];
  const applications = [];
  const lessons = [];
  for (const definition of definitions) {
    const module = modulesById.get(definition.lickId);
    const lick = licksById.get(definition.lickId);
    const group = { ...definition, id: `${module.id}:${definition.id}`, moduleId: module.id, choices: [], variants: [] };
    const prefix = `practice-${module.id}-${definition.id}`;
    const groupCount = moduleGroupCounts.get(module.id) ?? 0;
    moduleGroupCounts.set(module.id, groupCount + 1);
    const sleeve = ["oxblood", "amber", "teal"][groupCount % 3];
    const seenChoiceKeys = new Set();
    const learnedPitches = lick.elements.filter((element) => element.type === "note").map((note) => note.interval);
    const register = (id, form, spots, key, chart, variant, showLickReference) => {
      applications.push({
        id, lickId: module.id, formId: form.id, label: definition.label,
        cellTonicInterval: spots[0].anchorInterval, phraseStartBar: spots[0].bar,
        spots, leadIn: [], resolve: [], copyKind: "place",
        showLickReference,
        workbookApplicationId: group.id, workbookVariantId: variant.id,
      });
      const offset = form.excerptStartBar ?? 1;
      const locations = spots.map((spot) => `${spot.bar + offset - 1}${spot.beatOffset ? ` beat ${spot.beatOffset + 1}` : ""}`);
      const title = chart?.title ?? definition.exampleTitle ?? "Workbook example";
      const context = chart ? `${title} · ${locations.length === 1 ? "bar" : "bars"} ${locations.join(", ")}` : definition.source ?? `Workbook · page ${variant.page ?? definition.page}`;
      lessons.push({
        id, kind: "integrate", applicationId: id, group: "application-practice",
        title: `${definition.label} · ${title}`, coverTitle: definition.label,
        context, summary: definition.description, defaultKeyId: key,
        tuneId: chart?.id ?? null, moduleId: module.id, moduleName: module.name,
        moduleNumber: module.number, practiceApplicationId: group.id, sleeve,
      });
      return { chartId: chart?.id, lessonId: id, title, context, variantId: variant.id };
    };
    const moduleSources = sourcesByModule.get(module.id) ?? [];
    for (const [index, variant] of definition.variants.entries()) {
      const pitches = variant.elements.filter((element) => element.type === "note").map((note) => note.interval);
      const showLickReference = pitches.length > 0 && pitches.every((pitch, i) => pitch === learnedPitches[i]);
      const exampleId = `${prefix}-example-${variant.id}`;
      const form = exampleForm(`${exampleId}-form`, definition, variant, lick.keyQuality);
      forms[form.id] = form;
      register(exampleId, form, [{ bar: 1, beatOffset: 0, anchorInterval: 0, fragment: "full", elements: variant.elements, pickupBeats: variant.pickupBeats, pickup: variant.pickupBeats > 0, variantId: variant.id }], lick.defaultKeyId, null, variant, showLickReference);
      group.variants.push({ id: variant.id, label: variant.label, page: variant.page ?? definition.page, exampleLessonId: exampleId });
      // Prefer the lick's existing excerpt where it satisfies the complete rule.
      const visitSource = (source) => {
        const choiceKey = `${variant.id}\0${source.chart.id}`;
        if (seenChoiceKeys.has(choiceKey)) return;
        const spots = matchApplication(source.form, variant);
        if (!spots.length) return;
        seenChoiceKeys.add(choiceKey);
        const id = `${prefix}-${source.chart.id}${index ? `--${variant.id}` : ""}`;
        group.choices.push(register(id, source.form, spots, source.key, source.chart, variant, showLickReference));
      };
      for (const source of moduleSources) visitSource(source);
      for (const source of sources) {
        if (source.moduleId !== module.id) visitSource(source);
      }
    }
    group.exampleLessonId = group.variants[0].exampleLessonId;
    groups.push(group);
  }
  return { charts: charts.sort((a, b) => a.title.localeCompare(b.title)), groups, applications, lessons, forms, definitions };
}

export function chartChoices(group, selectedIds, variantId = group.variants?.[0]?.id) {
  const selected = new Set(selectedIds);
  const choices = group.choices.filter((choice) => !variantId || choice.variantId === variantId);
  const yours = choices.filter((choice) => selected.has(choice.chartId));
  return { yours, suggested: choices.filter((choice) => !selected.has(choice.chartId)) };
}

export const MY_CHARTS_KEY = "duojazz.myCharts.v1";
export const MY_LICKS_KEY = "duojazz.myLicks.v1";

export function normalizeMyCharts(value, charts) {
  const available = new Set(charts.map((chart) => chart.id));
  return Array.isArray(value) ? [...new Set(value.filter((id) => available.has(id)))] : [];
}

export function loadMyCharts(charts, storage) {
  try { return normalizeMyCharts(JSON.parse((storage ?? globalThis.localStorage).getItem(MY_CHARTS_KEY)), charts); }
  catch { return []; }
}

export function normalizeMyLicks(value, modules) {
  const available = new Set(modules.map((module) => module.id));
  return Array.isArray(value) ? [...new Set(value.filter((id) => available.has(id)))] : [];
}

export function loadMyLicks(modules, storage) {
  try { return normalizeMyLicks(JSON.parse((storage ?? globalThis.localStorage).getItem(MY_LICKS_KEY)), modules); }
  catch { return []; }
}
