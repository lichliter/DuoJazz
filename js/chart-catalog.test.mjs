import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import vm from "node:vm";
import { chordToneIntervals } from "./chord-tones.js";
import {
  ROTATION_CHARTS_CACHE_KEY,
  compactChartForCache,
  rotationChartsCacheKey,
  hydrateCachedRotationCharts,
  loadBrowseCharts,
  loadCachedRotationCharts,
  pruneOfflineChartCache,
  resolveChartById,
  saveChartToOfflineCache,
} from "./chart-catalog.js";
import { expectedNotesFor } from "./grade.js";
import { phraseMEI } from "./mei.js";
import {
  compactMastery,
  emptyMastery,
  normalizeMastery,
  reconcileMastery,
  recordLearnPass,
  recordQuizPass,
} from "./medals.js";
import { getKey, learnChords } from "./music.js";
import { normalizeMyCharts } from "./practice-catalog.js";
import {
  CHART_LIBRARY,
  LESSONS,
  PRACTICE_CATALOG,
  applicationById,
  chartById,
  formById,
  isBuiltInChart,
  lessonById,
  moduleForLesson,
  registerDynamicChart,
  unregisterDynamicChart,
} from "./registry.js";
import { createSession, defaultLessonPref } from "./session.js";

const execFileAsync = promisify(execFile);
const root = new URL("..", import.meta.url);
let registryGate = Promise.resolve();
function serial(name, fn) {
  test(name, async () => {
    const previous = registryGate;
    let release;
    registryGate = new Promise((resolve) => { release = resolve; });
    await previous;
    try { await fn(); }
    finally { release(); }
  });
}
const TAUGHT = new Set([
  "major", "major6", "major7", "major7b5", "major7s5",
  "minor", "minor6", "minor7", "minor7b5", "minor11", "minorb6", "minormaj7", "minors5", "halfdim7",
  "dominant7", "dominant7b9", "dominant7b13", "dominant7s5", "dominant7s9", "dominant7s11",
  "dominant7alt", "dominant7sus", "dominant9", "diminished7", "diminishedmaj7",
]);

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
  };
}

test("normalizeMyCharts keeps unknown rotation ids only when asked", () => {
  const charts = [{ id: "autumn-leaves" }];
  assert.deepEqual(normalizeMyCharts(["autumn-leaves", "missing", "autumn-leaves"], charts), ["autumn-leaves"]);
  assert.deepEqual(
    normalizeMyCharts(["all-blues", "missing", "all-blues", 4], charts, { allowUnknown: true }),
    ["all-blues", "missing"],
  );
  assert.deepEqual(normalizeMyCharts("nope", charts, { allowUnknown: true }), []);
});

test("mastery keeps dynamic chart progress before that chart is registered", () => {
  const ghost = "tones-chart-not-registered-yet-0-learn";
  const practice = "practice-cmar-minor-home-not-registered-yet";
  const raw = {
    schema: 2,
    lessons: {
      [ghost]: { passedKeys: ["C", "C", "nope"], learnedKeys: ["G"] },
      [practice]: { passedKeys: [], learnedKeys: ["Bb"] },
      "tones-chart-empty-0-learn": { passedKeys: [], learnedKeys: [] },
      "not-a-chart-lesson": { passedKeys: ["C"], learnedKeys: [] },
    },
    modules: {},
  };
  const normalized = normalizeMastery(raw);
  assert.deepEqual(normalized.lessons[ghost], { passedKeys: ["C"], learnedKeys: ["G"] });
  assert.deepEqual(normalized.lessons[practice], { passedKeys: [], learnedKeys: ["Bb"] });
  assert.equal(normalized.lessons["tones-chart-empty-0-learn"], undefined);
  assert.equal(normalized.lessons["not-a-chart-lesson"], undefined);
  assert.equal(Object.hasOwn(emptyMastery().lessons, ghost), false);
  const reconciled = reconcileMastery(normalized);
  assert.deepEqual(reconciled.lessons[ghost].passedKeys, ["C"]);
  assert.deepEqual(reconciled.lessons[practice].learnedKeys, ["Bb"]);
  const learned = recordLearnPass(raw, ghost, "F");
  assert.ok(learned.lessons[ghost].learnedKeys.includes("F"));
  assert.ok(learned.lessons[ghost].passedKeys.includes("C"));
});

serial("offline rotation cache round-trips, prunes, and survives bad storage", async () => {
  const storage = memoryStorage();
  const chart = {
    id: "cache-blues",
    title: "Cache Blues",
    composer: "Tester",
    style: "blues",
    key: "F",
    keyQuality: "major",
    tonicLetter: "F",
    keyLabel: "F",
    keyName: "F major",
    source: "should not be cached",
    bpm: 120,
    sections: [{ bars: [{ chords: [{ intervalFromTonic: 0, suffix: "7", quality: "dominant7", durationBeats: 4 }] }] }],
  };
  const compact = compactChartForCache(chart);
  assert.equal(compact.source, undefined);
  assert.equal(compact.bpm, undefined);
  assert.equal(compact.sections[0].bars[0].chords[0].quality, "dominant7");
  assert.equal(saveChartToOfflineCache(chart, storage), true);
  assert.equal(saveChartToOfflineCache({ title: "no id" }, storage), false);
  assert.deepEqual(loadCachedRotationCharts(storage).map((item) => item.id), ["cache-blues"]);
  let passed;
  let lesson;
  try {
    const hydrated = await hydrateCachedRotationCharts(storage);
    assert.equal(hydrated.length, 1);
    assert.equal(chartById("cache-blues")?.title, "Cache Blues");
    assert.equal(isBuiltInChart("cache-blues"), false);
    lesson = lessonById("tones-chart-cache-blues-0-learn");
    assert.equal(lesson.chartId, "cache-blues");
    passed = recordQuizPass(emptyMastery(), lesson.id, "C");
    assert.ok(passed.lessons[lesson.id].passedKeys.includes("C"));
  } finally {
    unregisterDynamicChart("cache-blues");
  }
  assert.equal(chartById("cache-blues"), null);
  const restored = normalizeMastery(compactMastery(passed));
  assert.deepEqual(restored.lessons[lesson.id].passedKeys, ["C"]);

  assert.equal(pruneOfflineChartCache(["other"], storage), true);
  assert.deepEqual(loadCachedRotationCharts(storage), []);
  assert.equal(saveChartToOfflineCache(chart, storage), true);
  assert.equal(pruneOfflineChartCache([chart.id], storage), true);
  assert.equal(loadCachedRotationCharts(storage).length, 1);

  assert.deepEqual(loadCachedRotationCharts({ getItem() { throw new Error("blocked"); } }), []);
  assert.deepEqual(loadCachedRotationCharts({ getItem: () => "{" }), []);
  assert.deepEqual(loadCachedRotationCharts({ getItem: () => "[]" }), []);
  assert.equal(saveChartToOfflineCache(chart, { getItem: () => null, setItem() { throw new Error("full"); } }), false);
  assert.equal(storage.getItem(rotationChartsCacheKey("guest"))?.includes("cache-blues"), true);
  assert.equal(storage.getItem(ROTATION_CHARTS_CACHE_KEY), null);
  pruneOfflineChartCache([], storage);
});

test("offline rotation caches stay isolated per viewer and migrate the legacy key for guest", () => {
  const storage = memoryStorage();
  storage.setItem(ROTATION_CHARTS_CACHE_KEY, JSON.stringify({
    charts: { legacy: { id: "legacy-blues", title: "Legacy Blues", sections: [] } },
  }));
  assert.deepEqual(loadCachedRotationCharts({ storage, viewerId: "account-a" }), []);
  assert.equal(storage.getItem(ROTATION_CHARTS_CACHE_KEY)?.includes("legacy-blues"), true);
  assert.deepEqual(loadCachedRotationCharts({ storage, viewerId: "guest" }).map((chart) => chart.id), ["legacy-blues"]);
  assert.equal(storage.getItem(ROTATION_CHARTS_CACHE_KEY), null);
  assert.equal(storage.getItem(rotationChartsCacheKey("guest"))?.includes("legacy-blues"), true);

  const accountA = { id: "account-a-chart", title: "Account A", sections: [] };
  const accountB = { id: "account-b-chart", title: "Account B", sections: [] };
  assert.equal(saveChartToOfflineCache(accountA, { storage, viewerId: "account-a" }), true);
  assert.equal(saveChartToOfflineCache(accountB, { storage, viewerId: "account-b" }), true);
  assert.equal(pruneOfflineChartCache([], { storage, viewerId: "guest" }), true);
  assert.equal(pruneOfflineChartCache([], { storage, viewerId: "account-b" }), true);
  assert.deepEqual(loadCachedRotationCharts({ storage, viewerId: "guest" }), []);
  assert.deepEqual(loadCachedRotationCharts({ storage, viewerId: "account-b" }), []);
  assert.deepEqual(loadCachedRotationCharts({ storage, viewerId: "account-a" }).map((chart) => chart.id), ["account-a-chart"]);
});

test("hydrateCachedRotationCharts succeeds when localStorage throws SecurityError", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  });
  let pending;
  try {
    assert.throws(() => globalThis.localStorage, { name: "SecurityError" });
    pending = hydrateCachedRotationCharts({ viewerId: "guest" });
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
  assert.deepEqual(await pending, []);
});

test("browse list dedupes the live charts and registry startup does not load the corpus", async () => {
  const registrySource = await readFile(new URL("./registry.js", import.meta.url), "utf8");
  assert.doesNotMatch(registrySource, /ireal-tunes|COMPILED_TUNES|catalog-match/);
  const { stdout, stderr } = await execFileAsync(process.execPath, ["--input-type=module", "-e", `
    import { registerHooks } from "node:module";
    const seen = [];
    registerHooks({
      load(url, context, nextLoad) {
        const href = String(url);
        if (href.includes("ireal-tunes") || href.includes("catalog-match")) seen.push(href);
        return nextLoad(url, context);
      },
    });
    await import("./js/registry.js");
    console.log(JSON.stringify(seen));
  `], { cwd: root, maxBuffer: 1024 * 1024 });
  assert.equal(stderr, "");
  assert.deepEqual(JSON.parse(stdout), []);

  const first = await loadBrowseCharts();
  const second = await loadBrowseCharts();
  assert.equal(second, first);
  assert.equal(first.charts.length, 1461);
  assert.equal(first.byId.size, 1461);
  const titles = first.charts.map((chart) => chart.title);
  assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b) || 0));
  const titleKeys = new Set(first.charts.map((chart) => chart.title.toLowerCase().replace(/[^a-z0-9]+/g, "")));
  assert.equal(titleKeys.size, first.charts.length);
  assert.equal(first.byId.has("attya"), true);
  assert.equal(first.byId.has("all-the-things-you-are"), false);
  assert.equal(first.byId.has("another-you"), true);
  assert.equal(first.byId.has("there-will-never-be-another-you"), false);
  assert.equal(first.byId.get("all-blues").haystack.includes("all blues"), true);
  const blossom = first.charts.find((chart) => chart.title === "A Blossom Fell");
  assert.ok(blossom.haystack.includes("bb"));
  assert.ok(blossom.haystack.includes("b♭"));
  assert.ok(blossom.haystack.includes("major"));
  const miles = first.charts.find((chart) => chart.title === "500 Miles High");
  const blues = first.charts.find((chart) => chart.title === "502 Blues");
  assert.ok(miles.haystack.includes("e minor"));
  assert.ok(miles.haystack.includes("em"));
  assert.equal(miles.haystack.includes("em minor"), false);
  assert.ok(blues.haystack.includes("a minor"));
  assert.ok(blues.haystack.includes("am"));
  assert.equal(blues.haystack.includes("am minor"), false);
  assert.equal(isBuiltInChart("four"), true);
  assert.equal(chartById("four")?.title, "Four");
});

serial("dynamic charts register chord tones and lick applications", async () => {
  const beforeLessons = LESSONS.length;
  const beforeCharts = CHART_LIBRARY.length;
  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  const titles = ["All Blues", "Mr. Day", "Everybody's Song But My Own", "502 Blues"];
  try {
    for (const title of titles) {
      const chart = COMPILED_TUNES.find((tune) => tune.title === title);
      const module = await registerDynamicChart(chart);
      const again = await registerDynamicChart(chart);
      assert.equal(again, module);
      assert.equal(chartById(chart.id)?.title, title);
      assert.equal(isBuiltInChart(chart.id), false);
      assert.ok(module.lessons.some((lesson) => lesson.kind === "learn" && lesson.chordTones));
      assert.ok(module.lessons.some((lesson) => lesson.chartTimed));
      const choices = PRACTICE_CATALOG.groups.flatMap((group) => group.choices.filter((choice) => choice.chartId === chart.id));
      const expectChoices = title !== "Mr. Day";
      if (expectChoices) assert.ok(choices.length > 0, title);
      else assert.equal(choices.length, 0, title);
      const practice = choices.length ? lessonById(choices[0].lessonId) : null;
      if (practice) {
        const choice = choices[0];
        assert.equal(practice.id, choice.lessonId);
        assert.equal(practice.group, "application-practice");
        assert.equal(moduleForLesson(practice.id).id, practice.moduleId);
        const practiceApp = applicationById(practice.applicationId);
        const practiceForm = formById(practiceApp.formId);
        assert.equal(practiceForm.id, practiceApp.formId);
        assert.ok(practiceApp.spots.every((spot) => spot.bar > 0 && spot.bar <= practiceForm.bars.length));
        assert.equal(practiceApp.spots[0].fragment, "full");
      }
      const tone = module.lessons.find((lesson) => lesson.kind === "learn");
      assert.equal(lessonById(tone.id).id, tone.id);
      assert.equal(moduleForLesson(tone.id).id, module.id);
      assert.equal(formById(applicationById(tone.applicationId).formId).id, tone.applicationId);
      const prefs = defaultLessonPref(tone.id);
      assert.equal(prefs.startKeyId, tone.defaultKeyId);
      for (const lesson of [tone, module.lessons.at(-1), ...(practice ? [practice] : [])]) {
        assert.ok(lesson.id.length <= 100, lesson.id);
        const session = createSession({ lessonId: lesson.id, ...defaultLessonPref(lesson.id) });
        const notes = expectedNotesFor(session);
        const chords = learnChords(getKey(session.startKeyId), session.displayMode, lesson.applicationId);
        assert.ok(notes.length, lesson.id);
        assert.ok(chords.length, lesson.id);
        const mei = phraseMEI(getKey(session.startKeyId), session.displayMode, lesson.applicationId, session.clef);
        assert.match(mei, /<note/);
        if (lesson.chordTones && !lesson.chartTimed) {
          assert.deepEqual(
            notes.map((note) => (note.midi - getKey(session.startKeyId).pc + 120) % 12),
            chordToneIntervals(lesson.chordQuality).map((interval) => interval % 12),
          );
        }
      }
      const passed = recordQuizPass(emptyMastery(), tone.id, tone.defaultKeyId);
      assert.ok(passed.lessons[tone.id].passedKeys.includes(tone.defaultKeyId));
    }
    const resolved = await resolveChartById("all-blues");
    assert.equal(resolved?.title, "All Blues");
    assert.equal(await resolveChartById("no-such-chart"), null);
    const storage = memoryStorage();
    const previewed = await resolveChartById("mr-day", { storage });
    assert.equal(previewed?.title, "Mr. Day");
    assert.equal(loadCachedRotationCharts(storage).length, 0);
    const cached = await resolveChartById("mr-day", { storage, cache: true, viewerId: "account-a" });
    assert.equal(cached?.title, "Mr. Day");
    assert.equal(loadCachedRotationCharts({ storage, viewerId: "account-a" })[0]?.id, "mr-day");
    assert.equal(loadCachedRotationCharts({ storage, viewerId: "account-b" }).length, 0);
  } finally {
    for (const title of titles) {
      const chart = COMPILED_TUNES.find((tune) => tune.title === title);
      unregisterDynamicChart(chart.id);
    }
    assert.equal(LESSONS.length, beforeLessons);
    assert.equal(CHART_LIBRARY.length, beforeCharts);
  }
});

serial("previewing unenrolled charts does not write the offline rotation cache", async () => {
  const { charts } = await loadBrowseCharts();
  const picks = ["All Blues", "Mr. Day", "502 Blues"].map((title) => charts.find((chart) => chart.title === title));
  assert.equal(picks.every(Boolean), true);
  const storage = memoryStorage();
  try {
    for (const chart of picks) {
      const resolved = await resolveChartById(chart.id, { storage, viewerId: "guest" });
      assert.equal(resolved?.title, chart.title);
    }
    assert.deepEqual(loadCachedRotationCharts({ storage, viewerId: "guest" }), []);
    assert.equal(storage.getItem(ROTATION_CHARTS_CACHE_KEY), null);
    assert.equal(storage.getItem(rotationChartsCacheKey("guest")), null);
    const enrolled = await resolveChartById(picks[0].id, { storage, cache: true, viewerId: "guest" });
    assert.equal(loadCachedRotationCharts({ storage, viewerId: "guest" })[0]?.id, enrolled.id);
  } finally {
    for (const chart of picks) if (chart) unregisterDynamicChart(chart.id);
  }
});

test("every compiled chart builds playable 4-note chord-tone lessons", async () => {
  const { stdout, stderr } = await execFileAsync(process.execPath, ["--input-type=module", "-e", `
    import { COMPILED_TUNES } from "./catalog/ireal-tunes.js";
    import { buildChartChordToneModule, chordToneIntervals } from "./js/chord-tones.js";
    import { registerDynamicChart, unregisterDynamicChart } from "./js/registry.js";
    import { createSession } from "./js/session.js";
    import { expectedNotesFor } from "./js/grade.js";
    import { learnChords, getKey } from "./js/music.js";
    const taught = new Set(${JSON.stringify([...TAUGHT])});
    if (COMPILED_TUNES.length !== 1460) throw new Error("tune count " + COMPILED_TUNES.length);
    let played = 0;
    for (const chart of COMPILED_TUNES) {
      let built;
      try { built = buildChartChordToneModule(chart); }
      catch (error) { throw new Error(chart.title + ": " + error.message); }
      for (const lesson of built.lessons) {
        const app = built.applications.find((item) => item.id === lesson.applicationId);
        if (!app) throw new Error("missing app " + lesson.id);
        const form = built.forms[app.formId];
        if (!form) throw new Error("missing form " + lesson.id);
        for (const bar of form.bars) for (const chord of bar.chords ?? []) {
          if (chord?.nc || chord?.quality === "nc") continue;
          if (!chord?.quality || !taught.has(chord.quality)) throw new Error(chart.id + " " + chord?.quality);
          if (chordToneIntervals(chord.quality).length !== 4) throw new Error("intervals " + chord.quality);
        }
      }
      const module = await registerDynamicChart(chart);
      try {
        for (const lesson of module.lessons) {
          const session = createSession({ lessonId: lesson.id });
          const notes = expectedNotesFor(session);
          const chords = learnChords(getKey(session.startKeyId), "concert", lesson.applicationId);
          if (!notes.length || !chords.length) throw new Error("silent " + lesson.id);
          played += 1;
        }
      } catch (error) {
        throw new Error(chart.title + ": " + error.message);
      } finally {
        unregisterDynamicChart(chart.id);
      }
    }
    console.log(JSON.stringify({ tunes: COMPILED_TUNES.length, played }));
  `], { cwd: root, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(stderr, "");
  const result = JSON.parse(stdout);
  assert.equal(result.tunes, 1460);
  assert.ok(result.played > 100000);
});

test("service worker runtime-caches the catalog and leaves precache unchanged", async () => {
  const sw = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  const precache = await readFile(new URL("../precache.js", import.meta.url), "utf8");
  assert.match(sw, /const CATALOG_CACHE = `duojazz-catalog:\$\{self\.registration\.scope\}`;/);
  assert.match(sw, /catalog\/ireal-tunes\.js/);
  assert.doesNotMatch(precache, /ireal-tunes/);
  const events = {};
  const scope = "https://example.test/DuoJazz/";
  const stored = new Map();
  let online = true;
  const context = {
    URL, Request, Response, importScripts() {},
    PRECACHE_VERSION: "test",
    PRECACHE_URLS: ["./index.html", "./js/app.js"],
    fetch: async (request) => {
      if (!online) throw new Error("offline");
      return new Response(`network:${request.url}`, { status: 200 });
    },
    caches: {
      open: async () => ({
        match: async (url) => stored.get(url),
        put: async (url, response) => { stored.set(url, response); },
      }),
    },
    self: {
      registration: { scope },
      location: { origin: "https://example.test" },
      addEventListener: (name, handler) => { events[name] = handler; },
    },
  };
  vm.runInNewContext(sw, context);
  async function request(url) {
    let response;
    const called = events.fetch({
      request: { url, method: "GET", mode: "cors" },
      respondWith(value) { response = value; },
    });
    assert.equal(called, undefined);
    return response ? await response : null;
  }
  const catalogUrl = `${scope}catalog/ireal-tunes.js?v=9`;
  const cachedKey = `${scope}catalog/ireal-tunes.js`;
  const first = await request(catalogUrl);
  assert.equal(await first.text(), `network:${catalogUrl}`);
  assert.equal(stored.has(cachedKey), true);
  online = false;
  const second = await request(catalogUrl);
  assert.equal(await second.text(), `network:${catalogUrl}`);
  online = true;
  const app = await request(`${scope}js/app.js?v=150`);
  assert.equal(await app.text(), `network:${scope}js/app.js?v=150`);
  assert.equal(await request(`${scope}js/not-precached.js`), null);
  assert.equal(await request("https://auth.example.test/catalog/ireal-tunes.js"), null);
});
