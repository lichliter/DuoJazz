import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import * as sessions from "./session.js";
import * as medals from "./medals.js";
import * as followers from "./follow.js";
import { chartBarFailure, chartPassFeedback, expectedNotesFor, hzFromMidi, synthTrack } from "./grade.js";
import { PitchMonitor, micCopy } from "./pitch.js";
import { displayKey, getKey, phraseSpanBars } from "./music.js";
import { instrumentOrDefault } from "./instruments.js";
import { notationLayout } from "./lesson.js";
import {
  CELEBRATE_MS,
  READ_MS,
  RETRY_MS,
  afterFail,
  hearDemoGesture,
  afterPass,
  isLastRapidKey,
  passSchedule,
  rapidFireButton,
  rapidMicStep,
  shouldRecordMastery,
  skipAhead,
} from "./rapid.js";
import { parseTabState } from "./tabs.js";
import { storageWarning, writeStoredJson } from "./storage.js";
import { formatApplySessionHeader } from "./application-harmony.js";
import { applicationById, chartById, CHART_LIBRARY, CHART_MODULES, lickById, PRACTICE_CATALOG } from "./registry.js";
import { sessionVinylTier } from "./app-wrapup.js";
import { createHomeView } from "./app-home.js";
import { chartKeyChoices } from "./charts.js";
import { fillMusicLabel } from "./engrave.js";

const source = await readFile(new URL("./app.js", import.meta.url), "utf8");
const noop = () => {};

function appContext(names, overrides = {}) {
  const context = vm.createContext({
    ...sessions,
    ...medals,
    ...followers,
    chartBarFailure,
    chartPassFeedback,
    expectedNotesFor,
    instrumentOrDefault,
    rapidMicStep,
    shouldRecordMastery,
    sessionVinylTier,
    parseTabState,
    storageWarning,
    writeStoredJson,
    cloudSettings: { userId: null },
    unsavedChartKeys: new Map(),
    unsavedApplyKeys: new Map(),
    PRACTICE_CATALOG,
    enrollFromProgress: noop,
    structuredClone,
    savedPrefs: sessions.compactPrefs(sessions.defaultPrefs()),
    loadPrefs: sessions.defaultPrefs,
    SELECTED_MODULE_KEY: "duojazz.selectedModule.v1",
    deepLinkOverrides: { module: null, auto: null },
    URLSearchParams,
    prefs: sessions.defaultPrefs(),
    mastery: medals.emptyMastery(),
    masteryPreview: null,
    wrapupBanner: null,
    session: null,
    timedRunActive: false,
    chartLearnAdvance: null,
    chartLearnAdvancePeeked: false,
    chartLearnStop: null,
    notesRevealed: false,
    notesPeeked: false,
    debugOn: false,
    cue: null,
    cueSeq: 0,
    renderCue: noop,
    renderLive: noop,
    sessionKeyToken: () => "",
    els: { storageNotice: { textContent: "", hidden: true } },
    render: noop,
    halt: noop,
    rememberRotation: noop,
    writeTabUrl: noop,
    openSettings: noop,
    ...overrides,
  });
  for (const name of ["isTimedChart", "isChartLearn", "isChartPractice", "isChartStep", "isApplySession", ...names]) {
    const match = new RegExp(`^(?:async )?function ${name}\\(`, "m").exec(source);
    assert.ok(match, `Actual app function ${name} exists`);
    const end = source.indexOf("\n}", match.index) + 2;
    vm.runInContext(source.slice(match.index, end), context);
  }
  return context;
}

const progressFunctions = ["shownMastery", "clearMasteryPreview", "applyDeepLink", "recordRapidPass", "recordPassIfNeeded", "renderStorageNotice"];

test("a fresh launch restores the last opened chart or lick for the active viewer", () => {
  const stored = new Map();
  const localStorage = {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
  };
  const context = appContext(["lastRotationKey", "restoreLastRotation", "rememberRotation", "selectTab"], {
    LAST_ROTATION_KEY: "duojazz.lastRotation.v1",
    CHART_LIBRARY,
    localStorage,
    writeStoredJson: (key, value) => writeStoredJson(key, value, localStorage),
    practiceUI: { getSelected: () => CHART_LIBRARY.map(chart => chart.id) },
    nav: { tab: "licks", tune: null },
    lastChartTune: null,
    hasLaunchLink: false,
    saveTabScroll: noop, restoreTabScroll: noop,
  });
  context.selectTab("charts", { tune: "four" });
  context.nav = { tab: "licks", tune: null };
  context.restoreLastRotation();
  assert.equal(context.nav.tab, "charts");
  assert.equal(context.nav.tune, "four");

  context.cloudSettings = { userId: "account-a", set: noop };
  context.restoreLastRotation();
  assert.equal(context.nav.tab, "licks");
  context.selectTab("charts", { tune: "blue-bossa" });
  context.nav = { tab: "licks", tune: null };
  context.restoreLastRotation();
  assert.equal(context.nav.tune, "blue-bossa");

  context.hasLaunchLink = true;
  context.nav = { tab: "charts", tune: "autumn-leaves" };
  context.restoreLastRotation();
  assert.equal(context.nav.tune, "autumn-leaves");

  context.selectTab("licks");
  context.nav = { tab: "charts", tune: "autumn-leaves" };
  context.restoreLastRotation();
  assert.equal(context.nav.tab, "licks");
  assert.equal(context.nav.tune, null);

  context.cloudSettings = { userId: null };
  context.restoreLastRotation();
  assert.equal(context.nav.tune, "four");
});

test('saving a chart switch cannot render the previous chart or carry its key into Four', () => {
  const rendered = [], saved = [];
  const context = appContext(['selectTab', 'rotationChart', 'currentChart', 'chartKeyStorageKey', 'chartConcertKey', 'saveChartConcertKey'], {
    CHART_LIBRARY,
    practiceUI: { getSelected: () => CHART_LIBRARY.map(chart => chart.id) },
    nav: { tab: 'charts', tune: 'blue-bossa' }, lastChartTune: 'blue-bossa',
    localStorage: { getItem: key => key.endsWith(':blue-bossa') ? '"D"' : null },
    saveTabScroll: noop, restoreTabScroll: noop,
    cloudSettings: { userId: 'account-a', set(value) { saved.push(value.selectedChartId); context.render(); } },
    render() { rendered.push([context.currentChart().id, context.chartConcertKey()]); },
  });
  context.selectTab('charts', { tune: 'four' });
  assert.deepEqual(rendered, [['four', 'Eb'], ['four', 'Eb']]);
  assert.deepEqual(saved, ['four']);

  for (const chart of CHART_LIBRARY.filter(chart => chart.id !== 'four')) {
    rendered.length = 0;
    context.selectTab('charts', { tune: chart.id });
    const key = chart.id === 'blue-bossa' ? 'D' : chart.key;
    assert.deepEqual(rendered, [[chart.id, key], [chart.id, key]]);
  }
});

test('chart key overrides survive reload, stay scoped to the viewer and chart, and can be reset', () => {
  const stored = new Map();
  const localStorage = {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
  };
  const overrides = {
    getKey, localStorage,
    writeStoredJson: (key, value) => writeStoredJson(key, value, localStorage),
    CHART_LIBRARY,
    practiceUI: { getSelected: () => CHART_LIBRARY.map(chart => chart.id) },
    nav: { tab: 'charts', tune: 'four' }, lastChartTune: 'four',
    saveTabScroll: noop, restoreTabScroll: noop,
    cloudSettings: { userId: 'account-a', set: noop },
  };
  const functions = ['selectTab', 'rotationChart', 'currentChart', 'chartKeyStorageKey', 'chartConcertKey', 'saveChartConcertKey'];
  const first = appContext(functions, overrides);
  first.saveChartConcertKey(first.currentChart(), 'D');
  const context = appContext(functions, overrides);
  assert.equal(context.chartConcertKey(), 'D');
  assert.equal(context.chartConcertKey(CHART_LIBRARY.find(chart => chart.id === 'blue-bossa')), 'C');
  context.cloudSettings = { userId: null };
  assert.equal(context.chartConcertKey(), 'Eb');
  context.cloudSettings = overrides.cloudSettings;
  context.saveChartConcertKey(context.currentChart(), 'Eb');
  assert.equal(appContext(functions, overrides).chartConcertKey(), 'Eb');
  // A saved chart selection can also change while the Licks page is open.
  context.nav = { tab: 'licks', tune: null };
  context.lastChartTune = 'autumn-leaves';
  context.selectTab('charts');
  assert.equal(context.chartConcertKey(), 'G');
});

for (const demo of ["path", "grades", "medal"]) {
  test(`${demo} demo previews cannot overwrite real progress or preferences`, () => {
    let original = medals.emptyMastery();
    for (const key of sessions.TWELVE_KEY_IDS) original = medals.recordQuizPass(original, "master-lick", key);
    const saved = [];
    const context = appContext(progressFunctions, {
      mastery: original,
      location: { search: `?screen=home&demo=${demo}` },
      saveMastery(value) { saved.push(value); },
    });
    const originalPrefs = JSON.stringify(context.prefs);
    context.applyDeepLink();
    assert.equal(medals.moduleMastery(context.shownMastery(), "cmar").masteredKeys.length, demo === "path" ? 4 : 1);
    assert.equal(context.mastery, original);
    assert.equal(JSON.stringify(context.prefs), originalPrefs);
    assert.equal(saved.length, 0);
    context.session = sessions.createSession({ lessonId: "learn-lick", startKeyId: "G" });
    context.recordRapidPass();
    assert.equal(context.masteryPreview, null);
    assert.equal(saved.length, 1);
    assert.equal(medals.moduleMastery(saved[0], "cmar").masteredKeys.length, 12);
    assert.ok(medals.lessonPassedKeys(saved[0], "learn-lick").includes("G"));
  });
}

test("the first graded lick pass enrolls a guest after migration, and removal survives later passes", () => {
  const savedRotations = [];
  const context = appContext(["clearMasteryPreview", "recordPassIfNeeded", "enrollFromProgress"], {
    MODULES: sessions.MODULES,
    LESSONS: sessions.LESSONS,
    lickRotation: [],
    guestRotationImported: true,
    MY_LICKS_KEY: "licks",
    practiceUI: { getSelected: () => [], setSelected: noop },
    saveMastery: noop,
    renderStorageNotice: noop,
    writeStoredJson(key, value) { savedRotations.push([key, [...value]]); return true; },
  });

  context.session = sessions.createSession({ lessonId: "master-lick", startKeyId: "C" });
  context.notesPeeked = true;
  context.recordPassIfNeeded({ passed: true });
  assert.deepEqual([...context.lickRotation], []);

  context.notesPeeked = false;
  context.recordPassIfNeeded({ passed: true });
  assert.deepEqual([...context.lickRotation], ["cmar"]);
  assert.deepEqual(savedRotations, [["licks", ["cmar"]]]);

  context.lickRotation = [];
  context.session = sessions.createSession({ lessonId: "master-lick", startKeyId: "G" });
  context.recordPassIfNeeded({ passed: true });
  assert.deepEqual([...context.lickRotation], []);
  assert.equal(savedRotations.length, 1);
});

test("failed preference writes do not prevent starting lessons", () => {
  const context = appContext(["persist", "rememberModule", "renderStorageNotice", "clearMasteryPreview", "startLesson", "melodyRegisterOwnerId"], {
    selectedModuleId: "cmar",
    screenName: () => "home",
    saveTabScroll: noop,
    writeStoredJson() { return false; },
    storageWarning() { return "Changes aren't being saved."; },
    applySession(next) { context.session = next; },
  });
  assert.doesNotThrow(() => context.startLesson("learn-lick"));
  assert.equal(context.session.screen, "session");
  assert.equal(context.els.storageNotice.hidden, false);
});

test("the last selected lick survives reopening the app", () => {
  const stored = new Map();
  const context = appContext(["loadSelectedModule", "rememberModule", "selectModule", "renderStorageNotice"], {
    localStorage: { getItem: key => stored.get(key) ?? null },
    writeStoredJson(key, value) { stored.set(key, JSON.stringify(value)); return true; },
    renderHome: noop,
    requestAnimationFrame: noop,
  });
  assert.equal(context.loadSelectedModule(), sessions.MODULES[0].id);
  const id = sessions.MODULES[4].id;
  context.selectModule(id);
  assert.equal(context.loadSelectedModule(), id);
  context.selectedModuleId = null;
  assert.equal(context.loadSelectedModule(), id);
});

test("invalid or inaccessible saved licks fall back to the first lick", () => {
  for (const raw of ['"removed-lick"', '{broken', 'null']) {
    const context = appContext(["loadSelectedModule"], { localStorage: { getItem: () => raw } });
    assert.equal(context.loadSelectedModule(), sessions.MODULES[0].id);
  }
  const context = appContext(["loadSelectedModule"], {
    localStorage: { getItem() { throw new Error("Storage blocked"); } },
  });
  assert.equal(context.loadSelectedModule(), sessions.MODULES[0].id);
});

function listeningContext(overrides = {}) {
  let now = 0;
  let timer = null;
  let ended = null;
  let stops = 0;
  const context = appContext(["clearMasteryPreview", "followerForSession", "beginListening"], {
    session: sessions.createSession({ lessonId: "learn-lick", startKeyId: "G" }),
    startGen: 0,
    debugOn: false,
    attempt: null,
    performance: { now: () => now },
    window: { setInterval(callback) { timer = callback; return 1; } },
    clearRapidTimers: noop,
    renderCelebrate: noop,
    renderCue: noop,
    renderPrimary: noop,
    renderDebug: noop,
    renderMic: noop,
    renderMeter: noop,
    finishRapid(generation, result) { ended = result; },
    transport: {
      ensure: async () => {},
      prepareBacking: async () => { now += 9000; return { status: "ready" }; },
      start: async () => {},
      stop: noop,
    },
    monitor: {
      state: "listening",
      isLive: () => false,
      start: async () => {
        now += 9000;
        context.monitor.onFrame({ at: now, hz: null, rms: 0, confidence: 0 });
      },
      stop() { stops += 1; },
    },
    ...overrides,
  });
  return {
    context,
    tick(after) { now += after; timer?.(); },
    ended: () => ended,
    stops: () => stops,
    hasTimer: () => timer !== null,
  };
}

test("sample loading and mic permission delays do not consume the first timeout", async () => {
  const harness = listeningContext();
  await harness.context.beginListening();
  assert.ok(harness.context.attempt);
  harness.tick(50);
  assert.equal(harness.ended(), null);
  harness.tick(followers.NO_SOUND_MS - 51);
  assert.equal(harness.ended(), null);
  harness.tick(2);
  assert.equal(harness.ended()?.reason, "timeout");
});

test("timed Master waits for microphone readiness and cancellation prevents a delayed start", async () => {
  let releaseMic, startingMic;
  const requested = new Promise(resolve => { startingMic = resolve; });
  const permission = new Promise(resolve => { releaseMic = resolve; });
  const starts = [];
  const context = appContext(['beginTimedChart'], {
    session: sessions.createSession({ lessonId: 'tones-chart-cry-me-a-river-timed-master' }),
    startGen: 0,
    render: noop, resetPitchTake: noop,
    halt() { context.startGen++; context.timedRunActive = false; },
    transport: { ensure: async () => {}, prepareBacking: async () => {}, start: async config => starts.push(config) },
    monitor: { start: async () => { startingMic(); await permission; }, isLive: () => true, reset: noop },
  });
  const pending = context.beginTimedChart();
  await requested;
  assert.equal(starts.length, 0);
  context.halt();
  releaseMic();
  await pending;
  assert.equal(starts.length, 0);
  await context.beginTimedChart();
  assert.equal(starts.length, 1);
  assert.equal(starts[0].looping, false);
  assert.equal(starts[0].includeModel, false);
});

test("cancelled mic startup does not create an attempt or timer", async () => {
  const harness = listeningContext();
  harness.context.monitor.start = async () => { harness.context.startGen += 1; };
  await harness.context.beginListening();
  assert.equal(harness.context.attempt, null);
  assert.equal(harness.hasTimer(), false);
});

test("chart Learn hears a held note across a loop boundary as a single attack", async () => {
  const session = sessions.createSession({ lessonId: "tones-chart-blue-bossa-0-learn", tempo: 96 });
  const monitor = new PitchMonitor();
  monitor.start = noop;
  monitor.isLive = () => true;
  let nextSegment, dings = 0;
  const transport = {
    playing: true, chorusLengthBeats: 4, ensure: noop, prepareBacking: noop,
    start(config, options) { nextSegment = options.nextSegment; },
    playSuccessDing() { dings++; },
  };
  const context = appContext(["beginTimedChart"], { session, transport, monitor, startGen: 0, resetPitchTake: noop });
  await context.beginTimedChart();
  const notes = expectedNotesFor(session);
  function hear(frame) {
    monitor.observations.push(frame);
    monitor.onFrame(frame);
  }
  const held = beat => hear({ beat, hz: hzFromMidi(notes[0].midi), amp: 0.2 });
  for (let i = -18; i < 0; i++) held(4 + i / 32);
  nextSegment().onStart();
  for (let i = 0; i < 28; i++) held(i / 32);
  synthTrack(notes.slice(1)).forEach(hear);
  assert.equal(dings, 0);
  nextSegment().onStart();
  synthTrack(notes).forEach(hear);
  assert.equal(dings, 1);
});

test("beginTimedChart holds signal across count-in/backing and discards pre-start frames", async () => {
  for (const lessonId of ["tones-chart-blue-bossa-0-learn", "tones-chart-blue-bossa-timed-master"]) {
    const monitor = new PitchMonitor();
    monitor.isLive = () => true;
    monitor.start = async () => {
      monitor.state = "listening";
      monitor.handleFrame({ hz: 220, amp: 0.2, confidence: 0.95 });
      assert.equal(monitor.observations.length, 1);
    };
    const transport = {
      playing: false,
      chorusLengthBeats: 4,
      ensure: noop,
      prepareBacking: noop,
      async start() { transport.playing = true; },
      playSuccessDing: noop,
    };
    const context = appContext(["beginTimedChart"], {
      session: sessions.createSession({ lessonId, tempo: 96 }),
      transport,
      monitor,
      startGen: 0,
      resetPitchTake: noop,
    });
    await context.beginTimedChart();
    assert.equal(monitor.holdSignal, true, lessonId);
    assert.equal(monitor.observations.length, 0, `${lessonId} clears pre-start frames`);
    for (let i = 0; i < 30; i += 1) {
      monitor.handleFrame({ hz: 0, amp: 0, confidence: 0.1 });
      monitor.handleFrame({ hz: 196, amp: 0.05, confidence: 0.4 });
    }
    assert.equal(monitor.state, "listening", lessonId);
  }
});

function chartPracticeSequence(count) {
  const lessons = CHART_MODULES.find((module) => module.id === "chart-blue-bossa")
    .lessons.filter((lesson) => lesson.chartPractice);
  assert.ok(lessons.length >= count);
  const sequence = lessons.slice(0, count).map((lesson) => ({
    lessonId: lesson.id,
    keyId: lesson.defaultKeyId,
  }));
  assert.equal(sequence[0].lessonId, "tones-chart-blue-bossa-0-master");
  return {
    sequence,
    session: {
      ...sessions.createSession({
        lessonId: sequence[0].lessonId,
        startKeyId: sequence[0].keyId,
        tempo: 96,
        swing: false,
      }),
      sequence,
      sequenceIndex: 0,
      sequenceMarks: [],
    },
  };
}

function chartCredit(mastery, lessonId) {
  const row = mastery.lessons[lessonId] ?? { passedKeys: [], learnedKeys: [] };
  return { passed: [...row.passedKeys], learned: [...row.learnedKeys] };
}

function chartStepHarness(session, { auto = true } = {}) {
  let nextSegment = null;
  let dings = 0;
  let started = 0;
  const timeouts = [];
  const transport = {
    playing: false,
    chorusLengthBeats: 4,
    ensure: async () => {},
    prepareBacking: async () => ({ status: "ready" }),
    async start(_config, options) {
      nextSegment = options.nextSegment;
      transport.playing = true;
    },
    stop() { transport.playing = false; },
    playSuccessDing() { dings += 1; },
  };
  const monitor = {
    observations: [],
    holdSignal: false,
    recordObservations: true,
    isLive: () => true,
    start: async () => {},
    stop() {},
    reset(frames = []) { this.observations = Array.isArray(frames) ? frames.map((frame) => ({ ...frame })) : []; },
    onFrame() {},
  };
  const context = appContext([
    "clearMasteryPreview",
    "sessionKeyToken",
    "recordPassIfNeeded",
    "recordRapidPass",
    "halt",
    "applySession",
    "beginTimedChart",
    "handleTransportEnded",
  ], {
    session,
    prefs: { ...sessions.defaultPrefs(), auto },
    startGen: 0,
    timedRunActive: false,
    chartLearnAdvance: null,
    chartLearnAdvancePeeked: false,
    chartLearnStop: null,
    notesRevealed: false,
    notesPeeked: false,
    mastery: medals.emptyMastery(),
    masteryPreview: null,
    wrapupBanner: null,
    lastSessionSlot: "",
    cue: null,
    lastRenderedCueSeq: 0,
    hearDemo: false,
    recordBacking: false,
    finishing: false,
    samplesLoading: false,
    rapidPhase: "idle",
    attempt: null,
    applySpotter: null,
    debugOn: false,
    takeLog: null,
    audioError: "",
    playback: { playing: false, paused: false, ended: false },
    transport,
    monitor,
    resetPitchTake: noop,
    persist: noop,
    render: noop,
    renderPrimary: noop,
    renderHearIt: noop,
    renderStorageNotice: noop,
    closeTakeRecorder: noop,
    clearRapidTimers: noop,
    saveMastery: noop,
    afterPass,
    start() { started += 1; },
    window: {
      setTimeout(_fn, ms) { timeouts.push(ms); return 1; },
      setInterval() { timeouts.push("interval"); return 1; },
      clearTimeout: noop,
      clearInterval: noop,
      scrollTo: noop,
    },
    els: {
      storageNotice: { textContent: "", hidden: true },
      celebrate: { hidden: true },
      primary: { disabled: false },
      wrapup: { scrollTop: 0 },
    },
  });
  return {
    context,
    timeouts,
    get dings() { return dings; },
    get started() { return started; },
    segment() { return nextSegment; },
    async begin() { await context.beginTimedChart(); },
    play(octave = 0) {
      const notes = expectedNotesFor(context.session);
      for (const frame of synthTrack(notes, { octave })) {
        context.monitor.observations.push(frame);
        context.monitor.onFrame(frame);
      }
      return notes;
    },
    playUntilAccept(octave, beforeAccept) {
      const notes = expectedNotesFor(context.session);
      const open = notes.at(-1).startBeat;
      let armed = false;
      for (const frame of synthTrack(notes, { octave })) {
        if (!armed && frame.beat >= open) {
          armed = true;
          beforeAccept();
        }
        context.monitor.observations.push(frame);
        context.monitor.onFrame(frame);
      }
      return notes;
    },
  };
}

test("beginListening runs Chart Practice in time when Auto is on and follows notes when Auto is off", async () => {
  const practice = sessions.createSession({ lessonId: "tones-chart-blue-bossa-0-master", tempo: 96 });
  let timed = 0;
  const context = appContext(["beginListening"], {
    session: practice,
    prefs: { ...sessions.defaultPrefs(), auto: true },
    clearMasteryPreview: noop,
    beginTimedChart() { timed += 1; },
    beginPracticeLoop() { throw new Error("lick practice"); },
    beginApplyLoop() { throw new Error("apply"); },
  });
  assert.equal(context.isChartPractice(), true);
  assert.equal(context.isChartLearn(), false);
  assert.equal(context.isChartStep(), true);
  await context.beginListening();
  assert.equal(timed, 1);

  context.session = sessions.createSession({ lessonId: "tones-chart-blue-bossa-0-learn", tempo: 96 });
  assert.equal(context.isChartLearn(), true);
  assert.equal(context.isChartPractice(), false);
  assert.equal(context.isChartStep(), true);
  await context.beginListening();
  assert.equal(timed, 2);

  context.session = sessions.createSession({ lessonId: "tones-chart-blue-bossa-timed-master", tempo: 96 });
  assert.equal(context.isTimedChart(), true);
  assert.equal(context.isChartStep(), false);
  await context.beginListening();
  assert.equal(timed, 3);

  for (const lessonId of ["tones-chart-blue-bossa-0-master", "tones-chart-blue-bossa-0-learn"]) {
    const off = listeningContext({
      session: sessions.createSession({ lessonId, tempo: 96 }),
      prefs: { ...sessions.defaultPrefs(), auto: false },
      beginTimedChart() { throw new Error(`${lessonId} should follow notes when Auto is off`); },
    });
    await off.context.beginListening();
    assert.equal(off.context.rapidPhase, "listening", lessonId);
    assert.ok(off.context.attempt, lessonId);
    assert.equal(off.context.rapidPhase === "celebrate", false, lessonId);
  }
});

test("Chart Learn keeps the written octave and Chart Master still accepts any octave", async () => {
  const learn = chartStepHarness(sessions.createSession({
    lessonId: "tones-chart-blue-bossa-0-learn",
    tempo: 96,
    swing: false,
  }));
  await learn.begin();
  assert.equal(typeof learn.segment(), "function");
  learn.play(1);
  assert.equal(learn.dings, 0);
  const repeat = learn.segment()();
  assert.ok(repeat);
  repeat.onStart();
  assert.equal(learn.context.session.lessonId, "tones-chart-blue-bossa-0-learn");
  learn.play(0);
  assert.equal(learn.dings, 1);

  const master = chartStepHarness(sessions.createSession({
    lessonId: "tones-chart-blue-bossa-timed-master",
    tempo: 96,
    swing: false,
  }));
  await master.begin();
  assert.equal(master.segment(), null);
  const notes = master.play(1);
  const bars = new Set(notes.map((note) => note.bar)).size;
  assert.equal(master.dings, bars);
  assert.equal(master.context.rapidPhase, "listening");
});

test("Chart Practice advances on the downbeat without a celebration pause", async () => {
  const { session, sequence } = chartPracticeSequence(3);
  const harness = chartStepHarness(session);
  const { context } = harness;
  await harness.begin();
  assert.equal(typeof harness.segment(), "function");
  assert.equal(context.rapidPhase, "listening");

  const id0 = sequence[0].lessonId;
  const key0 = sessions.currentKeyId(context.session);
  harness.play(1);
  assert.equal(harness.dings, 1);
  assert.equal(chartCredit(context.mastery, id0).passed.includes(key0), false);
  context.notesRevealed = true;
  context.notesPeeked = true;
  const first = harness.segment()();
  assert.ok(first);
  first.onStart();
  assert.equal(context.session.lessonId, sequence[1].lessonId);
  assert.equal(context.session.sequenceMarks[0], "passed");
  assert.deepEqual(chartCredit(context.mastery, id0), { passed: [key0], learned: [] });
  assert.equal(context.notesRevealed, false);
  assert.equal(context.notesPeeked, false);
  assert.equal(context.rapidPhase, "listening");
  assert.equal(context.els.celebrate.hidden, true);
  assert.equal(harness.started, 0);

  const id1 = sequence[1].lessonId;
  const key1 = sessions.currentKeyId(context.session);
  harness.playUntilAccept(1, () => {
    context.notesRevealed = true;
    context.notesPeeked = true;
  });
  assert.equal(harness.dings, 1);
  assert.equal(context.session.lessonId, id1);
  const missed = harness.segment()();
  assert.ok(missed);
  missed.onStart();
  assert.equal(context.session.lessonId, id1);
  assert.equal(context.notesRevealed, true);
  assert.equal(chartCredit(context.mastery, id1).passed.length, 0);
  harness.play(0);
  assert.equal(harness.dings, 2);
  const second = harness.segment()();
  assert.ok(second);
  second.onStart();
  assert.equal(context.session.lessonId, sequence[2].lessonId);
  assert.equal(context.session.sequenceMarks[1], "peeked");
  assert.deepEqual(chartCredit(context.mastery, id1), { passed: [], learned: [key1] });
  assert.equal(context.notesRevealed, false);
  assert.equal(context.notesPeeked, false);
  assert.equal(context.rapidPhase, "listening");

  const id2 = sequence[2].lessonId;
  const key2 = sessions.currentKeyId(context.session);
  harness.play(1);
  assert.equal(harness.dings, 3);
  assert.equal(harness.segment()(), null);
  assert.equal(context.chartLearnAdvance.screen, "wrapup");
  assert.equal(context.chartLearnAdvancePeeked, false);
  assert.equal(context.session.lessonId, id2);
  context.handleTransportEnded();
  assert.equal(context.session.screen, "wrapup");
  assert.equal(context.session.sequenceMarks[2], "passed");
  assert.deepEqual(chartCredit(context.mastery, id2), { passed: [key2], learned: [] });
  assert.equal(context.rapidPhase, "idle");
  assert.equal(context.notesPeeked, false);
  assert.deepEqual(harness.timeouts, []);
  assert.equal(harness.started, 0);
});

test("Chart Practice keeps peeked credit on the final chord when Show notes was already open", async () => {
  const { session, sequence } = chartPracticeSequence(1);
  const harness = chartStepHarness(session);
  const { context } = harness;
  await harness.begin();
  const id = sequence[0].lessonId;
  const key = sessions.currentKeyId(context.session);
  context.notesRevealed = true;
  context.notesPeeked = true;
  harness.play(1);
  assert.equal(harness.dings, 0);
  const repeat = harness.segment()();
  assert.ok(repeat);
  repeat.onStart();
  assert.equal(context.session.lessonId, id);
  assert.equal(context.notesRevealed, true);
  harness.play(0);
  assert.equal(harness.dings, 1);
  context.notesPeeked = false;
  context.notesRevealed = false;
  assert.equal(harness.segment()(), null);
  assert.equal(context.chartLearnAdvancePeeked, true);
  context.handleTransportEnded();
  assert.equal(context.session.screen, "wrapup");
  assert.equal(context.session.sequenceMarks[0], "peeked");
  assert.deepEqual(chartCredit(context.mastery, id), { passed: [], learned: [key] });
  assert.equal(context.rapidPhase, "idle");
  assert.deepEqual(harness.timeouts, []);
});

function pushFrames(harness, frames) {
  for (const frame of frames) {
    harness.context.monitor.observations.push(frame);
    harness.context.monitor.onFrame(frame);
  }
}

test("Chart Learn and Practice grade a slightly early downbeat and explain a missed bar", async () => {
  const learn = chartStepHarness(sessions.createSession({
    lessonId: "tones-chart-blue-bossa-0-learn",
    tempo: 96,
    swing: false,
  }));
  const live = [];
  learn.context.debugOn = true;
  learn.context.renderLive = (frame) => live.push(frame);
  await learn.begin();
  assert.equal(learn.context.monitor.recordObservations, true);
  const lessonId = learn.context.session.lessonId;

  learn.context.cue = { kind: "check", seq: 7, keyToken: "stale" };
  learn.segment()().onStart();
  assert.equal(learn.context.cue, null, "silence clears a stale pass");
  assert.equal(learn.context.session.lessonId, lessonId);

  const notes = expectedNotesFor(learn.context.session);
  pushFrames(learn, synthTrack(notes, { octave: 1 }));
  assert.equal(learn.dings, 0);
  assert.equal(live.length, synthTrack(notes, { octave: 1 }).length);
  const sameKey = sessions.currentKeyId(learn.context.session);
  learn.segment()().onStart();
  assert.equal(sessions.currentKeyId(learn.context.session), sameKey);
  assert.equal(learn.context.session.lessonId, lessonId);
  assert.equal(learn.context.cue?.kind, "retry");
  assert.equal(learn.context.cue.failure.kind, "wrong-octave-high");
  assert.equal(learn.context.cue.failure.index, 0);
  assert.equal(learn.context.cue.failure.heardMidi, notes[0].midi + 12);

  pushFrames(learn, synthTrack(notes.map((note, index) => (
    index === 0 ? { ...note, midi: note.midi + 2 } : note
  ))));
  assert.equal(learn.dings, 0);
  learn.segment()().onStart();
  assert.equal(sessions.currentKeyId(learn.context.session), sameKey);
  assert.equal(learn.context.cue?.kind, "retry");
  assert.equal(learn.context.cue.failure.kind, "wrong-note");
  assert.equal(learn.context.cue.failure.index, 0);
  assert.deepEqual(learn.context.cue.expectedLabels, notes.map((note) => note.shownName));
  const kept = learn.context.cue;
  learn.segment()().onStart();
  assert.equal(learn.context.cue, kept, "silence does not replace a retry");
  assert.equal(sessions.currentKeyId(learn.context.session), sameKey);

  const early = [
    ...synthTrack([notes[0]]).map((frame) => ({ ...frame, beat: frame.beat - 0.05 })),
    ...synthTrack(notes.slice(1)),
  ];
  const beforeEarly = live.length;
  pushFrames(learn, early);
  assert.equal(learn.dings, 1);
  assert.equal(learn.context.cue?.kind, "check");
  assert.equal(live.length - beforeEarly, early.length);
  assert.equal(learn.segment()(), null, "the only Learn key waits for the transport to finish");
  assert.equal(sessions.currentKeyId(learn.context.session), sameKey);

  const { session, sequence } = chartPracticeSequence(2);
  const practice = chartStepHarness(session);
  await practice.begin();
  const upcoming = expectedNotesFor(afterPass(practice.context.session, { auto: true }).session);
  const first = expectedNotesFor(practice.context.session);
  pushFrames(practice, [
    ...synthTrack([first[0]]).map((frame) => ({ ...frame, beat: frame.beat - 0.05 })),
    ...synthTrack(first.slice(1)),
  ]);
  assert.equal(practice.dings, 1);
  assert.equal(practice.context.cue?.kind, "check");
  pushFrames(practice, [{ beat: 3.95, hz: hzFromMidi(upcoming[0].midi), amp: 0.2 }]);
  assert.equal(practice.dings, 1);
  practice.segment()().onStart();
  assert.equal(practice.context.session.lessonId, sequence[1].lessonId);
  assert.equal(practice.context.cue, null);
  assert.equal(expectedNotesFor(practice.context.session)[0].midi, upcoming[0].midi);
  const second = expectedNotesFor(practice.context.session);
  pushFrames(practice, synthTrack(second.slice(1)));
  assert.equal(practice.dings, 2, "the carried -0.05 attack is the only downbeat");
  assert.equal(practice.context.cue?.kind, "check");
});

test("Chart Master does not flash the grade line and reads the debug level only when debug is on", async () => {
  const master = chartStepHarness(sessions.createSession({
    lessonId: "tones-chart-blue-bossa-timed-master",
    tempo: 96,
    swing: false,
  }));
  const hidden = [];
  master.context.renderLive = (frame) => hidden.push(frame);
  await master.begin();
  assert.equal(master.segment(), null);
  assert.equal(master.context.monitor.recordObservations, true);
  const notes = master.play(1);
  assert.equal(master.dings, new Set(notes.map((note) => note.bar)).size);
  assert.equal(master.context.cue, null);
  assert.equal(hidden.length, 0);
  const shown = [];
  master.context.debugOn = true;
  master.context.renderLive = (frame) => shown.push(frame);
  master.context.monitor.onFrame({ beat: 0.2, hz: 440, amp: 0.2 });
  assert.equal(shown.length, 1);
  assert.equal(master.context.cue, null);
});

test("Chart Practice stops on the next chord when Auto turns off", async () => {
  const { session, sequence } = chartPracticeSequence(2);
  const harness = chartStepHarness(session);
  const { context } = harness;
  await harness.begin();
  const id0 = sequence[0].lessonId;
  const key0 = sessions.currentKeyId(context.session);
  harness.play(1);
  assert.equal(harness.dings, 1);
  context.prefs.auto = false;
  assert.equal(harness.segment()(), null);
  assert.equal(context.chartLearnAdvance.lessonId, sequence[1].lessonId);
  assert.equal(context.chartLearnAdvance.screen, "session");
  assert.equal(context.session.lessonId, id0);
  assert.equal(chartCredit(context.mastery, id0).passed.includes(key0), false);
  context.handleTransportEnded();
  assert.equal(context.session.lessonId, sequence[1].lessonId);
  assert.equal(context.session.screen, "session");
  assert.equal(context.session.sequenceMarks[0], "passed");
  assert.deepEqual(chartCredit(context.mastery, id0), { passed: [key0], learned: [] });
  assert.equal(context.rapidPhase, "idle");
  assert.equal(harness.started, 0);
  assert.deepEqual(harness.timeouts, []);
});

test("turning Auto off after a miss stops Chart Learn and Practice on the current chord", async () => {
  const cases = [
    ["tones-chart-blue-bossa-0-learn", "Chart Learn"],
    ["tones-chart-blue-bossa-0-master", "Chart Practice"],
  ];
  for (const [lessonId, label] of cases) {
    for (const when of ["before", "after"]) {
      const harness = chartStepHarness(sessions.createSession({
        lessonId,
        tempo: 96,
        swing: false,
      }));
      let rendered = 0;
      harness.context.renderPrimary = () => { rendered += 1; };
      await harness.begin();
      const lesson = harness.context.session.lessonId;
      const key = sessions.currentKeyId(harness.context.session);
      harness.context.notesRevealed = true;
      harness.context.notesPeeked = true;
      const notes = expectedNotesFor(harness.context.session);
      pushFrames(harness, synthTrack(notes.map((note, index) => (
        index === 0 ? { ...note, midi: note.midi + 2 } : note
      ))));
      assert.equal(harness.dings, 0, `${label} ${when}`);
      if (when === "before") {
        harness.context.prefs.auto = false;
        assert.equal(harness.segment()(), null, `${label} does not queue another loop`);
        assert.equal(typeof harness.context.chartLearnStop, "function", label);
        harness.context.handleTransportEnded();
      } else {
        const queued = harness.segment()();
        assert.equal(typeof queued?.onStart, "function", `${label} queued a repeat while Auto was on`);
        harness.context.prefs.auto = false;
        queued.onStart();
      }
      assert.equal(harness.context.session.lessonId, lesson, `${label} ${when}`);
      assert.equal(sessions.currentKeyId(harness.context.session), key, `${label} ${when}`);
      assert.equal(harness.context.session.screen, "session", `${label} ${when}`);
      assert.equal(harness.context.notesRevealed, true, `${label} ${when}`);
      assert.equal(harness.context.notesPeeked, true, `${label} ${when}`);
      assert.equal(harness.context.cue?.kind, "retry", `${label} ${when}`);
      assert.equal(harness.context.cue.failure.kind, "wrong-note", `${label} ${when}`);
      assert.equal(harness.context.timedRunActive, false, `${label} ${when}`);
      assert.equal(harness.context.rapidPhase, "idle", `${label} ${when}`);
      assert.equal(harness.context.chartLearnStop, null, `${label} ${when}`);
      assert.equal(harness.context.transport.playing, false, `${label} ${when}`);
      assert.ok(rendered >= 1, `${label} ${when}`);
      const dings = harness.dings;
      pushFrames(harness, synthTrack(notes));
      assert.equal(harness.dings, dings, `${label} ${when} does not keep looping`);
    }
  }
});

test("Chart Practice finishRapid skips the celebration and starts the timed runner when Auto is on", async () => {
  const hidden = chartPracticeSequence(2);
  const revealed = chartPracticeSequence(2);

  function finishHarness(run, { auto, notesPeeked }) {
    let dings = 0;
    let timed = 0;
    const timeouts = [];
    const context = appContext([
      "clearMasteryPreview",
      "sessionKeyToken",
      "recordPassIfNeeded",
      "recordRapidPass",
      "halt",
      "applySession",
      "start",
      "beginListening",
      "finishRapid",
    ], {
      session: run.session,
      prefs: { ...sessions.defaultPrefs(), auto },
      startGen: 1,
      finishing: false,
      rapidPhase: "listening",
      hearDemo: false,
      samplesLoading: false,
      recordBacking: true,
      attemptTimer: null,
      feedbackTimer: null,
      cue: null,
      cueSeq: 0,
      lastRenderedCueSeq: 0,
      lastSessionSlot: "",
      sessionShot: null,
      lastDebug: null,
      takeLog: null,
      debugOn: false,
      attempt: null,
      audioError: "",
      notesRevealed: notesPeeked,
      notesPeeked,
      mastery: medals.emptyMastery(),
      masteryPreview: null,
      wrapupBanner: null,
      timedRunActive: false,
      chartLearnAdvance: null,
      chartLearnAdvancePeeked: false,
      playback: { playing: false, paused: false, ended: false },
      shownKeyForSession: () => null,
      renderDebug: noop,
      renderHearIt: noop,
      renderStorageNotice: noop,
      resetPitchTake: noop,
      persist: noop,
      render: noop,
      closeTakeRecorder: noop,
      clearRapidTimers: noop,
      saveMastery: noop,
      isLastRapidKey,
      afterPass,
      beginTimedChart() { timed += 1; },
      transport: {
        stop() {},
        playSuccessDing() { dings += 1; },
        ensure() { throw new Error("the chord follower should not restart"); },
      },
      monitor: {
        isLive: () => true,
        stop() {},
        holdSignal: true,
        recordObservations: true,
        onFrame() {},
      },
      window: {
        clearInterval: noop,
        clearTimeout: noop,
        setTimeout(_fn, ms) { timeouts.push(ms); return 1; },
        scrollTo: noop,
      },
      els: {
        storageNotice: { textContent: "", hidden: true },
        celebrate: { hidden: true },
        primary: { disabled: false },
        wrapup: { scrollTop: 0 },
      },
    });
    return {
      context,
      timeouts,
      dings: () => dings,
      timed: () => timed,
    };
  }

  const off = finishHarness(revealed, { auto: false, notesPeeked: true });
  const offId = revealed.sequence[0].lessonId;
  const offKey = sessions.currentKeyId(off.context.session);
  off.context.finishRapid(off.context.startGen, { passed: true, expected: [], heard: [] });
  assert.equal(off.context.rapidPhase, "idle");
  assert.equal(off.dings(), 1);
  assert.equal(off.timed(), 0);
  assert.deepEqual(off.timeouts, []);
  assert.equal(off.context.session.lessonId, revealed.sequence[1].lessonId);
  assert.equal(off.context.session.sequenceMarks[0], "peeked");
  assert.deepEqual(chartCredit(off.context.mastery, offId), { passed: [], learned: [offKey] });
  assert.equal(off.context.notesPeeked, false);
  assert.equal(off.context.notesRevealed, false);

  const on = finishHarness(hidden, { auto: true, notesPeeked: false });
  const onId = hidden.sequence[0].lessonId;
  const onKey = sessions.currentKeyId(on.context.session);
  on.context.finishRapid(on.context.startGen, { passed: true, expected: [], heard: [] });
  assert.notEqual(on.context.rapidPhase, "celebrate");
  assert.equal(on.dings(), 1);
  assert.equal(on.timed(), 1);
  assert.deepEqual(on.timeouts, []);
  assert.equal(on.context.session.lessonId, hidden.sequence[1].lessonId);
  assert.equal(on.context.session.sequenceMarks[0], "passed");
  assert.deepEqual(chartCredit(on.context.mastery, onId), { passed: [onKey], learned: [] });
});

test("consecutive attempts reuse live capture instead of stopping the mic", async () => {
  const harness = listeningContext();
  let resets = 0;
  await harness.context.beginListening();
  harness.context.monitor.processing = false;
  harness.context.monitor.isLive = () => true;
  harness.context.monitor.reset = () => { resets += 1; };
  harness.context.monitor.start = () => { assert.fail("The existing mic should be reused"); };
  await harness.context.beginListening();
  assert.equal(resets, 1);
  assert.equal(harness.stops(), 0);
  harness.tick(50);
  assert.equal(harness.ended(), null);
});

test("unsupported mic startup releases capture and backing without starting playback first", async () => {
  const order = [];
  const harness = listeningContext({
    transport: {
      ensure: async () => {},
      prepareBacking: async () => ({ status: "ready" }),
      start: async () => { order.push("transport"); },
      stop: noop,
    },
  });
  harness.context.monitor.start = async () => {
    order.push("mic");
    harness.context.monitor.state = "unsupported";
  };
  await harness.context.beginListening();
  assert.deepEqual(order, ["mic"]);
  assert.equal(harness.context.attempt, null);
  assert.equal(harness.context.rapidPhase, "idle");
  assert.equal(harness.context.recordBacking, false);
  assert.equal(harness.stops(), 1);
});

test("persist writes compact guest prefs without 3,500+ default lesson records", () => {
  const written = new Map();
  const context = appContext(["persist", "renderStorageNotice"], {
    writeStoredJson(key, value) { written.set(key, JSON.stringify(value)); return true; },
  });
  context.prefs.tempo = 112;
  context.persist();
  const payload = written.get(sessions.PREFS_KEY);
  assert.ok(payload.length < 2048, `compact prefs should be tiny, got ${payload.length} bytes`);
  assert.equal(sessions.normalizePrefs(JSON.parse(payload)).tempo, 112);
});

function keyboardContext(screen = "session") {
  const actions = [];
  const context = vm.createContext({
    session: screen ? { screen } : null,
    anyDialogOpen: () => false,
    runPrimary: () => actions.push("primary"),
    halt: noop,
    start: () => actions.push("restart"),
    navigateCard: (direction) => actions.push(direction),
    exitSession: () => actions.push("exit"),
    document: { addEventListener(name, handler) { context.handler = handler; } },
  });
  const start = source.indexOf('document.addEventListener("keydown",');
  vm.runInContext(source.slice(start, source.indexOf("\n});", start) + 4), context);
  return { context, actions };
}

function keyEvent(overrides = {}) {
  return { code: "Space", key: " ", prevented: false, preventDefault() { this.prevented = true; }, ...overrides };
}

test("session shortcuts do not steal native focused controls", () => {
  const { context, actions } = keyboardContext();
  for (const selector of ["button", "a", "select", "input", "textarea", '[role="switch"]']) {
    const event = keyEvent({ target: { closest: (selectors) => selectors.split(", ").includes(selector) ? {} : null } });
    context.handler(event);
    assert.equal(event.prevented, false, selector);
  }
  const editable = keyEvent({ target: { isContentEditable: true } });
  context.handler(editable);
  assert.equal(editable.prevented, false);
  assert.deepEqual(actions, []);
  const event = keyEvent();
  context.handler(event);
  assert.equal(event.prevented, true);
  assert.deepEqual(actions, ["primary"]);
});

test("shortcuts are inactive outside sessions and ignore modified or repeated keys", () => {
  for (const screen of [null, "home", "wrapup"]) {
    const { context, actions } = keyboardContext(screen);
    for (const event of [keyEvent(), keyEvent({ key: "ArrowRight" })]) {
      context.handler(event);
      assert.equal(event.prevented, false);
    }
    assert.deepEqual(actions, []);
  }
  const { context, actions } = keyboardContext();
  for (const property of ["ctrlKey", "metaKey", "altKey", "repeat", "defaultPrevented"]) {
    context.handler(keyEvent({ [property]: true }));
  }
  assert.deepEqual(actions, []);

  const wrapup = keyboardContext("wrapup");
  wrapup.context.handler(keyEvent({ code: "Escape", key: "Escape" }));
  assert.deepEqual(wrapup.actions, ["exit"]);
});

test("closing a lesson restores the module page scroll position", () => {
  const window = { scrollY: 620, scrollTo({ top }) { this.scrollY = top; } };
  const context = appContext([
    "saveTabScroll", "restoreTabScroll", "startLesson", "melodyRegisterOwnerId", "exitSession",
  ], {
    window,
    nav: { tab: "home" },
    tabScroll: {},
    selectedModuleId: "cmar",
    screenName: () => context.session?.screen ?? "home",
    clearMasteryPreview: noop,
    rememberModule: noop,
    persist: noop,
    releaseMic: noop,
    resetPitchTake: noop,
    applySession(next) { context.session = next; window.scrollY = 0; },
    render() { window.scrollY = 0; },
  });
  context.startLesson("master-lick");
  assert.equal(window.scrollY, 0);
  context.exitSession();
  assert.equal(window.scrollY, 620);
  window.scrollY = 350;
  context.startLesson("learn-lick");
  context.exitSession();
  assert.equal(window.scrollY, 350);
});

test('delayed playback completion cannot reopen a session after leaving or switching accounts', () => {
  for (const stale of [false, true]) {
    let callback, applied = 0;
    const context = appContext(['handleTransportEnded'], {
      startGen: 1, feedbackTimer: null,
      playback: {}, recordBacking: false, hearDemo: false,
      session: { screen: 'session', demo: false },
      currentCard: () => 'play', gradeCurrentCard: () => ({ graded: true }),
      monitor: { stop: noop }, handlePlaybackEnded: () => ({ session: {}, autoStart: true }),
      window: { matchMedia: () => ({ matches: false }), setTimeout(fn) { callback = fn; return 1; }, clearTimeout: noop },
      applySession() { applied++; },
    });
    context.handleTransportEnded();
    if (stale) { context.startGen++; context.session = null; }
    callback();
    assert.equal(applied, stale ? 0 : 1);
  }
});

test("Learn lessons honor cycle preferences, selected keys, and deep-link cycle overrides", () => {
  const custom = { ...sessions.defaultPrefs(), keyMode: "chromatic", startKeyId: "C", allKeys: false, selectedKeyIds: ["C", "F", "Bb"] };
  const context = appContext(["persist", "rememberModule", "renderStorageNotice", "clearMasteryPreview", "startLesson", "melodyRegisterOwnerId", "applyDeepLink"], {
    prefs: custom,
    selectedModuleId: "cmar",
    screenName: () => "home",
    saveTabScroll: noop,
    resetPitchTake: noop,
    writeStoredJson: () => true,
    applySession(next) { context.session = next; },
    location: { search: "?screen=session&lesson=learn-lick&keys=fourths" },
  });
  context.startLesson("learn-lick");
  assert.equal(context.session.keyMode, "chromatic");
  assert.deepEqual(context.session.keyQueue, ["A", "G", "D"]);
  assert.equal(sessions.sessionShowsCycle(context.session), true);

  context.startLesson("tones-major7-learn");
  assert.equal(context.session.keyMode, "chromatic");
  assert.deepEqual(context.session.keyQueue, ["C", "Bb", "F"]);
  assert.equal(sessions.sessionShowsCycle(context.session), true);

  context.applyDeepLink();
  assert.equal(context.session.lessonId, "learn-lick");
  assert.equal(context.session.keyMode, "fourths");
  assert.deepEqual(context.session.keyQueue, ["A", "D", "G"]);
});

test("practice screen tempo controls save per-lick overrides without altering the global default and reset on tap", () => {
  const context = appContext([
    "persist",
    "rememberModule",
    "renderStorageNotice",
    "clearMasteryPreview",
    "startLesson",
    "melodyRegisterOwnerId",
    "renderTempoModal",
    "applySessionTempo",
    "commitSessionTempoInput",
    "tapSessionTempo",
    "resetSessionTempo",
    "applyTempoDelta",
  ], {
    selectedModuleId: "cmar",
    hearDemo: false,
    tempoTaps: [],
    playback: { playing: false, paused: false },
    rapidPhase: "idle",
    screenName: () => context.session?.screen ?? "home",
    saveTabScroll: noop,
    resetPitchTake: noop,
    renderSettings: noop,
    writeStoredJson: () => true,
    applySession(next) { context.session = next; },
  });
  context.els.sessionTempoInput = { value: "" };
  context.els.sessionTempoTap = { textContent: "" };
  context.els.sessionTempoReset = { hidden: false, disabled: true, textContent: "" };

  context.startLesson("learn-lick");
  assert.equal(context.session.tempo, 96);
  assert.equal(sessions.hasLessonTempoOverride(context.prefs, "learn-lick"), false);

  context.applySessionTempo(80);
  assert.equal(context.session.tempo, 80);
  assert.equal(context.prefs.tempo, 96);
  assert.equal(sessions.hasLessonTempoOverride(context.prefs, "learn-lick"), true);
  assert.equal(context.els.sessionTempoTap.textContent, "Tap");
  assert.equal(context.els.sessionTempoReset.hidden, false);
  assert.equal(context.els.sessionTempoReset.disabled, false);
  assert.equal(context.els.sessionTempoReset.textContent, "Reset");

  // Typing a tempo directly in the modal input updates the lick's override.
  context.els.sessionTempoInput.value = "74";
  context.commitSessionTempoInput();
  assert.equal(context.session.tempo, 74);

  // Tapping a tempo computes BPM from tap intervals.
  context.tapSessionTempo(1000);
  assert.equal(context.session.tempo, 74);
  context.tapSessionTempo(1500);
  assert.equal(context.session.tempo, 120);

  // Starting another lesson in the same lick shares the 120 bpm override.
  context.startLesson("master-lick");
  assert.equal(context.session.tempo, 120);

  // Starting a different lick still uses the 96 bpm global default.
  context.startLesson("emr-learn");
  assert.equal(context.session.tempo, 96);

  // Changing global tempo in Profile updates un-overridden licks but preserves cmar's override.
  context.applyTempoDelta(8);
  assert.equal(context.prefs.tempo, 104);
  assert.equal(context.session.tempo, 104);

  context.startLesson("integrate-minor-home");
  assert.equal(context.session.tempo, 120);

  // Resetting in the tempo modal returns the lick to the global default and disables Reset without hiding it.
  context.resetSessionTempo();
  assert.equal(context.session.tempo, 104);
  assert.equal(sessions.hasLessonTempoOverride(context.prefs, "integrate-minor-home"), false);
  assert.equal(context.els.sessionTempoReset.hidden, false);
  assert.equal(context.els.sessionTempoReset.disabled, true);
});

test("saved lick order keeps Scales pinned ahead of Chord Tones", () => {
  const context = appContext(["rotationLickIds"], {
    lickRotation: ["emr", "cmar"],
    MODULES: sessions.MODULES,
  });
  assert.deepEqual(context.rotationLickIds(), ["scales", "chord-tones", "cmar", "emr"]);
});

test("addLickToRotation enrolls previewed licks for guests and signed-in accounts while ignoring foundation modules and unknown ids", () => {
  const guestWrites = [];
  let guestRenders = 0;
  const guest = appContext(["rememberModule", "addLickToRotation", "renderStorageNotice"], {
    MY_LICKS_KEY: "duojazz.myLicks.v1",
    lickRotation: [],
    selectedModuleId: "south-of-the-river",
    deepLinkOverrides: { module: "south-of-the-river", auto: null },
    writeStoredJson(key, value) { guestWrites.push([key, structuredClone(value)]); return true; },
    render() { guestRenders += 1; },
  });

  guest.addLickToRotation("scales");
  guest.addLickToRotation("chord-tones");
  guest.addLickToRotation("not-a-lick");
  assert.deepEqual([...guest.lickRotation], []);
  assert.equal(guestWrites.length, 0);
  assert.equal(guestRenders, 0);

  guest.addLickToRotation("south-of-the-river");
  assert.deepEqual([...guest.lickRotation], ["south-of-the-river"]);
  assert.equal(guest.deepLinkOverrides.module, null);
  assert.equal(guest.selectedModuleId, "south-of-the-river");
  assert.deepEqual(guestWrites, [
    ["duojazz.myLicks.v1", ["south-of-the-river"]],
    ["duojazz.selectedModule.v1", "south-of-the-river"],
  ]);
  assert.equal(guestRenders, 1);

  guest.addLickToRotation("south-of-the-river");
  assert.deepEqual([...guest.lickRotation], ["south-of-the-river"]);

  const cloudCalls = [];
  let accountRenders = 0;
  const targetId = sessions.MODULES.find((module) => !module.foundation).id;
  const account = appContext(["rememberModule", "addLickToRotation", "renderStorageNotice"], {
    MY_LICKS_KEY: "duojazz.myLicks.v1",
    lickRotation: [],
    selectedModuleId: targetId,
    deepLinkOverrides: { module: targetId, auto: null },
    cloudSettings: {
      userId: "account-a",
      setLick(id, selected) { cloudCalls.push(["setLick", id, selected]); },
      set(changes) { cloudCalls.push(["set", changes]); },
    },
    render() { accountRenders += 1; },
  });

  account.addLickToRotation(targetId);
  assert.deepEqual([...account.lickRotation], [targetId]);
  assert.equal(account.deepLinkOverrides.module, null);
  assert.equal(account.selectedModuleId, targetId);
  assert.deepEqual(structuredClone(cloudCalls), [
    ["setLick", targetId, true],
    ["set", { selectedModuleId: targetId }],
  ]);
  assert.equal(accountRenders, 1);
});

test("failed note feedback persists through retry into the next run-through and clears on pass, key change, or leave", () => {
  let scheduled = null;
  let listened = 0;
  let renderedCue = 0;
  const activeSession = sessions.createSession({ lessonId: "learn-lick", startKeyId: "G" });
  const context = appContext([
    "sessionKeyToken",
    "finishRapid",
    "releaseMic",
    "applySession",
    "notesVisibleInSession",
    "currentCue",
  ], {
    session: activeSession,
    startGen: 1,
    finishing: false,
    rapidPhase: "listening",
    recordBacking: true,
    attemptTimer: null,
    feedbackTimer: null,
    cue: null,
    cueSeq: 0,
    lastRenderedCueSeq: 0,
    lastSessionSlot: "learn-lick:G",
    sessionShot: null,
    lastDebug: null,
    takeLog: null,
    debugOn: false,
    attempt: null,
    prefs: { ...sessions.defaultPrefs(), auto: true },
    transport: { stop: noop },
    monitor: { isLive: () => true, stop: noop, reset: noop, holdSignal: true, onFrame: noop },
    window: {
      clearInterval: noop,
      clearTimeout: noop,
      setTimeout(fn) { scheduled = fn; return 1; },
      scrollTo: noop,
    },
    closeTakeRecorder: noop,
    clearMasteryPreview: noop,
    shownKeyForSession: () => getKey("G"),
    renderDebug: noop,
    recordRapidPass: noop,
    passSchedule: (s, opts) => ({ steps: [{ ms: 2000 }], session: s }),
    isLastRapidKey: () => false,
    afterFail: (s, opts) => ({ session: s, autoStart: true, hint: opts.hint }),
    renderCelebrate: noop,
    renderCue() { renderedCue += 1; },
    renderPrimary: noop,
    finishCelebration: noop,
    beginListening() { listened += 1; },
    resetPitchTake: noop,
    persist: noop,
    visualPhase: () => context.rapidPhase,
    RETRY_MS: 900,
    CELEBRATE_MS: 2000,
    els: { storageNotice: { textContent: "", hidden: true }, wrapup: { scrollTop: 0 } },
  });

  const failed = followers.runFollower([57, 55, 50], [
    ...Array.from({ length: 6 }, (_, i) => ({ t: i * 20, hz: 220, amp: 0.25 })),
    ...Array.from({ length: 6 }, (_, i) => ({ t: 200 + i * 20, hz: 196, amp: 0.25 })),
    ...Array.from({ length: 8 }, (_, i) => ({ t: 400 + i * 20, hz: 146.832 * 2 ** (-58 / 1200), amp: 0.25 })),
  ]);

  context.finishRapid(1, failed);
  assert.equal(context.rapidPhase, "retry");
  assert.equal(context.cue?.kind, "retry");
  assert.equal(context.cue?.failure?.kind, "slightly-flat");
  assert.equal(context.cue?.failure?.index, 2);
  assert.equal(context.currentCue()?.seq, 1);

  // After RETRY_MS fires and begins the next run-through, cue stays active!
  assert.ok(scheduled);
  scheduled();
  assert.equal(listened, 1);
  assert.equal(context.cue?.kind, "retry");
  assert.equal(context.cue?.failure?.kind, "slightly-flat");
  assert.equal(context.currentCue()?.seq, 1);

  // A subsequent silent timeout on the same key preserves the existing pitch feedback.
  const timedOut = followers.tickFollower(followers.createFollower([57, 55, 50], 0), followers.NO_SOUND_MS);
  context.rapidPhase = "listening";
  context.finishing = false;
  context.finishRapid(1, timedOut);
  assert.equal(context.cue?.seq, 1);
  assert.equal(context.cue?.failure?.kind, "slightly-flat");

  // Pausing or tapping Hear it on the same key keeps the feedback visible.
  context.releaseMic("pause");
  assert.equal(context.cue?.kind, "retry");
  context.releaseMic("hear");
  assert.equal(context.cue?.kind, "retry");

  // Leaving clears cue.
  context.releaseMic("hide");
  assert.equal(context.cue, null);

  // Moving to the next key in applySession clears cue.
  context.cue = { kind: "retry", keyToken: "learn-lick:G", seq: 2, failure: failed.failure };
  const nextKeySession = sessions.advanceKey(activeSession);
  context.applySession(nextKeySession);
  assert.equal(context.cue, null);
  assert.equal(context.lastRenderedCueSeq, 0);

  // Passing clears cue.
  context.session = activeSession;
  context.rapidPhase = "listening";
  context.finishing = false;
  context.cue = { kind: "retry", keyToken: "learn-lick:G", seq: 3, failure: failed.failure };
  context.finishRapid(1, { passed: true, expected: [], heard: [] });
  assert.equal(context.cue, null);

  // A silent timeout with no prior pitch cue still shows timeout feedback.
  context.rapidPhase = "listening";
  context.finishing = false;
  context.finishRapid(1, timedOut);
  assert.equal(context.cue?.failure?.kind, "timeout");
});

function rapidUiContext(overrides = {}) {
  let nextTimerId = 1;
  const timers = new Map();
  let micLive = true;
  let micStops = 0;
  let listened = 0;
  const primaryAttrs = new Map();
  const primaryClasses = new Set();
  const autoAttrs = new Map();
  const icon = { hidden: false };
  const primary = {
    hidden: false,
    disabled: false,
    dataset: {},
    querySelector: (sel) => (sel === ".play-round-icon" ? icon : null),
    setAttribute(name, value) { primaryAttrs.set(name, String(value)); },
    getAttribute(name) { return primaryAttrs.get(name) ?? null; },
    classList: {
      add(name) { primaryClasses.add(name); },
      remove(name) { primaryClasses.delete(name); },
      toggle(name, on) { if (on) primaryClasses.add(name); else primaryClasses.delete(name); },
      contains(name) { return primaryClasses.has(name); },
    },
  };
  const autoToggle = {
    setAttribute(name, value) { autoAttrs.set(name, String(value)); },
    getAttribute(name) { return autoAttrs.get(name) ?? null; },
  };
  const context = appContext([
    "clearRapidTimers",
    "halt",
    "releaseMic",
    "sessionKeyToken",
    "visualPhase",
    "renderAuto",
    "renderPrimary",
    "finishRapid",
    "finishCelebration",
    "runPrimary",
    "applySession",
  ], {
    CELEBRATE_MS,
    READ_MS,
    RETRY_MS,
    afterFail,
    passSchedule,
    isLastRapidKey,
    rapidFireButton,
    hearDemoGesture,
    session: sessions.createSession({ lessonId: "learn-lick", keyMode: "fourths", startKeyId: "G" }),
    startGen: 1,
    finishing: false,
    rapidPhase: "listening",
    hearDemo: false,
    samplesLoading: false,
    playback: { playing: false, paused: false, ended: false },
    recordBacking: true,
    attemptTimer: null,
    feedbackTimer: null,
    cue: null,
    cueSeq: 0,
    lastRenderedCueSeq: 0,
    lastSessionSlot: "learn-lick:G",
    sessionShot: null,
    lastDebug: null,
    takeLog: null,
    debugOn: false,
    attempt: null,
    audioError: "",
    prefs: { ...sessions.defaultPrefs(), auto: true },
    transport: { stop: noop, snapshot: () => ({ playing: false, paused: false, inCountIn: false }) },
    monitor: {
      isLive: () => micLive,
      stop() { micLive = false; micStops += 1; },
      reset: noop,
      holdSignal: true,
      onFrame: noop,
    },
    window: {
      clearInterval: noop,
      clearTimeout(id) { timers.delete(id); },
      setTimeout(fn, ms) {
        const id = nextTimerId++;
        timers.set(id, { fn, ms });
        return id;
      },
      scrollTo: noop,
    },
    closeTakeRecorder: noop,
    clearMasteryPreview: noop,
    shownKeyForSession: () => getKey(sessions.currentKeyId(context.session)),
    renderDebug: noop,
    recordRapidPass: noop,
    renderCelebrate: noop,
    renderCue: noop,
    renderHearIt: noop,
    resetPitchTake: noop,
    persist: noop,
    render() { context.renderPrimary(); },
    start: noop,
    beginListening() {
      micLive = true;
      context.rapidPhase = "listening";
      listened += 1;
    },
    els: {
      storageNotice: { textContent: "", hidden: true },
      wrapup: { scrollTop: 0 },
      primary,
      primaryCount: { hidden: true, textContent: "" },
      autoToggle,
      session: { dataset: {} },
      celebrate: { hidden: true },
    },
    ...overrides,
  });

  return {
    context,
    primary,
    autoAttrs,
    timers,
    micLive: () => micLive,
    micStops: () => micStops,
    listened: () => listened,
    flushNextTimer() {
      const first = timers.entries().next().value;
      if (!first) return null;
      const [id, entry] = first;
      timers.delete(id);
      entry.fn();
      return entry;
    },
  };
}

test("Auto OFF still loops on misses and silent timeouts until user stops recording", () => {
  const ui = rapidUiContext({
    prefs: { ...sessions.defaultPrefs(), auto: false },
  });
  const { context } = ui;

  // Wrong note miss while Auto is OFF keeps looping on the same key and keeps button in Pause state.
  const wrong = followers.runFollower([57, 55, 50], [
    ...Array.from({ length: 8 }, (_, i) => ({ t: i * 20, hz: 246.94, amp: 0.25 })),
  ]);
  context.finishRapid(context.startGen, wrong);
  assert.equal(context.rapidPhase, "retry");
  assert.equal(sessions.currentKeyId(context.session), "G");
  assert.equal(ui.micStops(), 0);
  assert.equal(ui.primary.dataset.action, "pause");
  assert.equal(ui.primary.dataset.state, "listening");
  assert.equal(ui.primary.getAttribute("aria-label"), "Pause");

  const retryStep = ui.flushNextTimer();
  assert.equal(retryStep?.ms, RETRY_MS);
  assert.equal(ui.listened(), 1);
  assert.equal(context.rapidPhase, "listening");
  assert.equal(sessions.currentKeyId(context.session), "G");

  // Silent timeout while Auto is OFF also keeps looping on the same key.
  const timedOut = followers.tickFollower(followers.createFollower([57, 55, 50], 0), followers.NO_SOUND_MS);
  context.finishRapid(context.startGen, timedOut);
  assert.equal(context.rapidPhase, "retry");
  assert.equal(ui.primary.dataset.action, "pause");
  assert.equal(ui.primary.dataset.state, "listening");
  const timeoutStep = ui.flushNextTimer();
  assert.equal(timeoutStep?.ms, RETRY_MS);
  assert.equal(ui.listened(), 2);
  assert.equal(context.rapidPhase, "listening");
  assert.equal(sessions.currentKeyId(context.session), "G");
});

test("stopping during retry or reveal cancels the pending timer and releases the mic", () => {
  // Stopping during retry (with Auto OFF) cancels the loop and returns to Record/idle.
  const retryUi = rapidUiContext({
    prefs: { ...sessions.defaultPrefs(), auto: false },
  });
  const wrong = followers.runFollower([57], [
    ...Array.from({ length: 8 }, (_, i) => ({ t: i * 20, hz: 246.94, amp: 0.25 })),
  ]);
  retryUi.context.finishRapid(retryUi.context.startGen, wrong);
  assert.equal(retryUi.context.rapidPhase, "retry");
  assert.equal(retryUi.timers.size, 1);
  const staleRetry = [...retryUi.timers.values()][0].fn;

  retryUi.context.runPrimary();
  assert.equal(retryUi.timers.size, 0);
  assert.equal(retryUi.micStops(), 1);
  assert.equal(retryUi.micLive(), false);
  assert.equal(retryUi.context.rapidPhase, "idle");
  assert.equal(retryUi.primary.dataset.action, "record");
  assert.equal(retryUi.primary.dataset.state, "idle");
  assert.equal(retryUi.primary.getAttribute("aria-label"), "Record");
  staleRetry();
  assert.equal(retryUi.listened(), 0);

  // Stopping during reveal (with Auto ON) cancels the reveal timer and releases the mic.
  const revealUi = rapidUiContext({
    prefs: { ...sessions.defaultPrefs(), auto: true },
  });
  revealUi.context.finishRapid(revealUi.context.startGen, { passed: true, expected: [], heard: [] });
  assert.equal(revealUi.context.rapidPhase, "celebrate");
  const celebrateStep = revealUi.flushNextTimer();
  assert.equal(celebrateStep?.ms, CELEBRATE_MS);
  assert.equal(revealUi.context.rapidPhase, "reveal");
  assert.equal(sessions.currentKeyId(revealUi.context.session), "C");
  assert.equal(revealUi.primary.dataset.action, "pause");
  assert.equal(revealUi.primary.dataset.state, "listening");
  assert.equal(revealUi.timers.size, 1);
  const staleReveal = [...revealUi.timers.values()][0].fn;

  revealUi.context.runPrimary();
  assert.equal(revealUi.timers.size, 0);
  assert.equal(revealUi.micStops(), 1);
  assert.equal(revealUi.micLive(), false);
  assert.equal(revealUi.context.rapidPhase, "idle");
  assert.equal(revealUi.primary.dataset.action, "record");
  assert.equal(revealUi.primary.getAttribute("aria-label"), "Record");
  staleReveal();
  assert.equal(revealUi.listened(), 0);
});

test("passing a key honors Auto OFF vs Auto ON, including toggling Auto during celebration", () => {
  // Auto OFF: pass advances to next key, stops mic, goes idle with Record button.
  const offUi = rapidUiContext({
    prefs: { ...sessions.defaultPrefs(), auto: false },
  });
  offUi.context.finishRapid(offUi.context.startGen, { passed: true, expected: [], heard: [] });
  assert.equal(offUi.context.rapidPhase, "celebrate");
  offUi.flushNextTimer();
  assert.equal(sessions.currentKeyId(offUi.context.session), "C");
  assert.equal(offUi.context.rapidPhase, "idle");
  assert.equal(offUi.micStops(), 1);
  assert.equal(offUi.micLive(), false);
  assert.equal(offUi.listened(), 0);
  assert.equal(offUi.timers.size, 0);
  assert.equal(offUi.primary.dataset.action, "record");
  assert.equal(offUi.primary.getAttribute("aria-label"), "Record");

  // Auto ON: pass advances to next key, keeps mic live, enters reveal, and starts listening after READ_MS.
  const onUi = rapidUiContext({
    prefs: { ...sessions.defaultPrefs(), auto: true },
  });
  onUi.context.finishRapid(onUi.context.startGen, { passed: true, expected: [], heard: [] });
  onUi.flushNextTimer();
  assert.equal(sessions.currentKeyId(onUi.context.session), "C");
  assert.equal(onUi.context.rapidPhase, "reveal");
  assert.equal(onUi.micStops(), 0);
  assert.equal(onUi.micLive(), true);
  assert.equal(onUi.primary.dataset.action, "pause");
  const revealStep = onUi.flushNextTimer();
  assert.equal(revealStep?.ms, READ_MS);
  assert.equal(onUi.listened(), 1);
  assert.equal(onUi.context.rapidPhase, "listening");

  // Toggling Auto OFF -> ON during the 2s celebration starts listening on the next key.
  const offToOn = rapidUiContext({
    prefs: { ...sessions.defaultPrefs(), auto: false },
  });
  offToOn.context.finishRapid(offToOn.context.startGen, { passed: true, expected: [], heard: [] });
  offToOn.context.prefs.auto = true;
  offToOn.flushNextTimer();
  assert.equal(sessions.currentKeyId(offToOn.context.session), "C");
  assert.equal(offToOn.context.rapidPhase, "reveal");
  assert.equal(offToOn.micStops(), 0);
  assert.equal(offToOn.flushNextTimer()?.ms, READ_MS);
  assert.equal(offToOn.listened(), 1);

  // Toggling Auto ON -> OFF during the 2s celebration stops the mic and stays idle on the next key.
  const onToOff = rapidUiContext({
    prefs: { ...sessions.defaultPrefs(), auto: true },
  });
  onToOff.context.finishRapid(onToOff.context.startGen, { passed: true, expected: [], heard: [] });
  onToOff.context.prefs.auto = false;
  onToOff.flushNextTimer();
  assert.equal(sessions.currentKeyId(onToOff.context.session), "C");
  assert.equal(onToOff.context.rapidPhase, "idle");
  assert.equal(onToOff.micStops(), 1);
  assert.equal(onToOff.listened(), 0);
  assert.equal(onToOff.primary.dataset.action, "record");
});

test("Note names toggle shows on Learn and Master (and chart practice), stays hidden on timed Master and Integrate", () => {
  const autoHost = { hidden: false };
  const footer = { hidden: false };
  const noteNamesControl = { hidden: true };
  const continueBtn = { hidden: false };
  const context = appContext(["renderSessionChrome"], {
    applicationById,
    formatApplySessionHeader,
    getKey,
    fillMusicLabel: (el, text) => { if (el) el.textContent = String(text ?? ""); },
    renderKeyCycle: noop,
    els: {
      storageNotice: { textContent: "", hidden: true },
      shell: { dataset: {} },
      cardBadge: { textContent: "" },
      sessionModule: { textContent: "" },
      sessionTitle: { textContent: "" },
      sessionKey: { hidden: false, textContent: "" },
      autoToggle: { closest: () => autoHost },
      sessionOctave: { hidden: false },
      continueBtn,
      noteNamesControl,
      session: { querySelector: (selector) => (selector === ".session-footer" ? footer : null) },
    },
  });

  for (const lessonId of [
    "learn-lick",
    "master-lick",
    "tones-major7-learn",
    "tones-major7-master",
    "tones-chart-attya-0-learn",
    "tones-chart-attya-0-master",
  ]) {
    context.session = sessions.createSession({ lessonId, startKeyId: "G" });
    context.renderSessionChrome();
    assert.equal(noteNamesControl.hidden, false, `${lessonId} shows Note names`);
    assert.equal(footer.hidden, false, `${lessonId} shows footer`);
  }

  for (const lessonId of ["tones-chart-attya-timed-master", "integrate-minor-home"]) {
    context.session = sessions.createSession({ lessonId, startKeyId: "G" });
    context.renderSessionChrome();
    assert.equal(noteNamesControl.hidden, true, `${lessonId} hides Note names`);
    assert.equal(footer.hidden, true, `${lessonId} hides empty footer`);
  }

  context.session = sessions.createSession({ lessonId: "apply-bb-major-home-learn", startKeyId: "G" });
  context.renderSessionChrome();
  assert.equal(noteNamesControl.hidden, false, "Apply shows Note names");
  assert.equal(autoHost.hidden, true, "Apply hides Auto");
  assert.equal(footer.hidden, false, "Apply keeps the footer for Note names");
});

test("playhead repaints on note, chord, and score changes while held frames reuse the staff", () => {
  let svg = {};
  const calls = [];
  const staff = { scrollIntoView: () => calls.push("scroll") };
  let notes = ["a"];
  const context = appContext(["updatePlayhead"], {
    session: { lessonId: "learn-lick" },
    lastChordTimings: [{ startBeat: 0, endBeat: 1 }, { startBeat: 1, endBeat: 2 }],
    lastNotationLayout: { barsPerLine: 4 },
    lastPlayheadSystem: null,
    paintedPlayhead: null, silentNotes: [], soundingAtBeat: () => notes,
    applySoundingHighlight: (_, ids) => calls.push(ids.join("")),
    highlightActiveChords: () => calls.push("harmony"),
    els: { notation: { querySelector: () => svg, querySelectorAll: () => [staff] } },
  });
  const paint = (beats, playing = true) => context.updatePlayhead({ beats, playing, bar: 1, inCountIn: beats < 0 });
  paint(-0.1);
  paint(0);
  paint(0.25);
  notes = ["b"];
  paint(0.5);
  paint(1);
  svg = {};
  paint(1.1);
  paint(1.2, false);
  assert.deepEqual(calls, ["a", "a", "harmony", "scroll", "b", "harmony", "b", "harmony", "b", "harmony", ""]);
});

test("renderNotation withholds note names in Master and Chart Practice until notes are revealed", () => {
  const classListStub = () => {
    const classes = new Set();
    return {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); },
    };
  };
  const paperWrap = { classList: classListStub() };
  const notationClasses = classListStub();
  const calls = [];
  const timedPanel = { hidden: true };
  const context = appContext(["notesVisibleInSession", "renderNotation"], {
    getKey,
    phraseSpanBars,
    notationLayout,
    resolveNotationScale: () => 1,
    staffWidth: () => 390,
    chordTimingsFor: () => [],
    phraseMEI: (_key, _mode, appId, _clef, _reg, options) => {
      calls.push({ appId, showNoteNames: options.showNoteNames });
      return `<mei app="${appId}" names="${String(options.showNoteNames)}"/>`;
    },
    chorusStaffMEI: () => "<mei/>",
    meiNoteIdGroups: () => [],
    fillListenState: noop,
    layoutClickWheel: noop,
    renderTimedPosition: noop,
    updatePlaybackTimemap: noop,
    fitNotationInView: noop,
    updatePlayhead: noop,
    renderFailedNote: noop,
    engraveMei: async () => null,
    whenVerovioReady: () => Promise.resolve(null),
    window: { innerWidth: 390, innerHeight: 844 },
    document: { getElementById: (id) => (id === "timed-chart-panel" ? timedPanel : null) },
    notationGen: 0,
    notationRenderKey: null,
    lastTimemap: [],
    soundingAtBeat: null,
    paintedPlayhead: null,
    lastChordTimings: [],
    lastNoteIdGroups: [],
    lastNotationLayout: null,
    lastPlayheadSystem: null,
    showNoteNames: true,
    notesRevealed: false,
    els: {
      storageNotice: { textContent: "", hidden: true },
      notation: { hidden: false, classList: notationClasses, closest: () => paperWrap, replaceChildren: noop },
      hiddenAnswer: { hidden: false, textContent: "" },
      session: { dataset: {} },
    },
  });

  context.session = sessions.createSession({ lessonId: "master-lick", startKeyId: "G" });
  context.renderNotation();
  assert.equal(calls.at(-1).showNoteNames, false);
  assert.equal(paperWrap.classList.contains("notes-hidden"), true);

  context.notesRevealed = true;
  context.renderNotation();
  assert.equal(calls.at(-1).showNoteNames, true);
  assert.equal(paperWrap.classList.contains("notes-hidden"), false);

  context.notesRevealed = false;
  context.session = sessions.createSession({ lessonId: "tones-chart-attya-0-master", startKeyId: "F" });
  context.renderNotation();
  assert.equal(calls.at(-1).showNoteNames, false);
  assert.equal(notationClasses.contains("notes-concealed"), true);

  context.notesRevealed = true;
  context.renderNotation();
  assert.equal(calls.at(-1).showNoteNames, true);
  assert.equal(notationClasses.contains("notes-concealed"), false);

  context.notesRevealed = false;
  context.session = sessions.createSession({ lessonId: "learn-lick", startKeyId: "G" });
  context.renderNotation();
  assert.equal(calls.at(-1).showNoteNames, true);

  context.showNoteNames = false;
  context.notesRevealed = true;
  context.session = sessions.createSession({ lessonId: "master-lick", startKeyId: "G" });
  context.renderNotation();
  assert.equal(calls.at(-1).showNoteNames, false);
});

test("Note names setting persists per viewer and syncs switch ARIA state", () => {
  const stored = new Map();
  const localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
  };
  const toggleAttrs = new Map();
  const context = appContext(["noteNamesStorageKey", "loadShowNoteNames", "saveShowNoteNames", "renderNoteNames"], {
    NOTE_NAMES_KEY: "duojazz.noteNames.v1",
    localStorage,
    writeStoredJson: (key, value) => writeStoredJson(key, value, localStorage),
    renderStorageNotice: noop,
    showNoteNames: false,
    els: {
      storageNotice: { textContent: "", hidden: true },
      noteNamesToggle: {
        setAttribute(name, value) { toggleAttrs.set(name, String(value)); },
      },
    },
  });

  assert.equal(context.loadShowNoteNames(), false);
  context.saveShowNoteNames(true);
  assert.equal(stored.get("duojazz.noteNames.v1"), "true");
  assert.equal(context.loadShowNoteNames(), true);

  context.cloudSettings.userId = "user-a";
  assert.equal(context.loadShowNoteNames(), false);
  context.saveShowNoteNames(true);
  assert.equal(stored.get("duojazz.noteNames.v1:user-a"), "true");
  context.saveShowNoteNames(false);
  assert.equal(context.loadShowNoteNames(), false);

  context.cloudSettings.userId = null;
  assert.equal(context.loadShowNoteNames(), true);

  context.showNoteNames = true;
  context.renderNoteNames();
  assert.equal(toggleAttrs.get("role"), "switch");
  assert.equal(toggleAttrs.get("aria-checked"), "true");
  assert.equal(toggleAttrs.get("aria-label"), "Show note names");

  context.showNoteNames = false;
  context.renderNoteNames();
  assert.equal(toggleAttrs.get("aria-checked"), "false");
});

test("grade-slot status messages stay mutually exclusive by priority", () => {
  const makeEl = () => ({
    hidden: true,
    textContent: "",
    dataset: {},
    attrs: new Map(),
    classes: new Set(),
    classList: {
      add(name) { this._owner.classes.add(name); },
      remove(name) { this._owner.classes.delete(name); },
    },
    setAttribute(name, value) { this.attrs.set(name, String(value)); },
    removeAttribute(name) { this.attrs.delete(name); },
  });
  const meter = makeEl();
  const sessionMic = makeEl();
  const gradeLine = makeEl();
  gradeLine.classList._owner = gradeLine;
  const gradeMain = makeEl();
  const gradeHint = makeEl();
  const context = appContext([
    "sessionKeyToken",
    "syncGradeSlot",
    "clearGradeLine",
    "currentCue",
    "renderCue",
    "renderMic",
    "renderMeter",
    "showGrade",
  ], {
    micCopy,
    session: sessions.createSession({ lessonId: "learn-lick", startKeyId: "G" }),
    audioError: "",
    audioNotice: "Using synth backing — samples didn’t load.",
    cue: null,
    liveGrade: null,
    sessionShot: null,
    lastRenderedCueSeq: 0,
    visualPhase: () => "idle",
    notesVisibleInSession: () => true,
    shownKeyForSession: () => getKey("G"),
    formatFailureFeedback: () => ({ tone: "warn", noteText: "1st note", verdictText: "Slightly flat", ariaLabel: "Slightly flat" }),
    fillMusicLabel: (el, text) => { el.textContent = String(text ?? ""); },
    renderFailedNote: noop,
    fillListenState: noop,
    monitor: { state: "idle" },
    transport: { snapshot: () => ({ playing: false, paused: false, inCountIn: false }) },
    document: {
      getElementById: (id) => (id === "grade-main" ? gradeMain : id === "grade-hint" ? gradeHint : null),
    },
    els: {
      storageNotice: { textContent: "", hidden: true },
      meter,
      sessionMic,
      gradeLine,
    },
  });

  // 1. Lowest priority: audioNotice shows in #meter when idle and no higher message is active.
  context.renderMeter();
  assert.equal(meter.hidden, false);
  assert.equal(meter.dataset.kind, "notice");
  assert.equal(meter.dataset.tone, "warn");
  assert.equal(sessionMic.hidden, true);
  assert.equal(gradeLine.hidden, true);

  // 2. Grade/cue takes precedence over audioNotice.
  context.showGrade({ outcome: "skipped", graded: false, passed: false });
  assert.equal(gradeLine.hidden, false);
  assert.equal(gradeMain.textContent, "Skipped");
  assert.equal(meter.hidden, true);
  assert.equal(sessionMic.hidden, true);

  // 3. Mic error takes precedence over cue/grade and audioNotice.
  context.cue = { kind: "retry", keyToken: "learn-lick:G", seq: 1, failure: { kind: "slightly-flat", index: 0 } };
  context.monitor.state = "denied";
  context.renderMic();
  assert.equal(sessionMic.hidden, false);
  assert.equal(sessionMic.dataset.tone, "error");
  assert.equal(gradeLine.hidden, true);
  assert.equal(meter.hidden, true);

  // 4. Audio error takes top precedence over micCopy, cue/grade, and audioNotice.
  context.audioError = "Microphone failed to start.";
  context.renderMeter();
  assert.equal(meter.hidden, false);
  assert.equal(meter.dataset.kind, "error");
  assert.equal(meter.dataset.tone, "error");
  assert.equal(sessionMic.hidden, true);
  assert.equal(gradeLine.hidden, true);

  // 5. Clearing audioError hides #meter even before renderMeter runs again, revealing micCopy.
  context.audioError = "";
  context.renderCue();
  assert.equal(meter.hidden, true);
  assert.equal(sessionMic.hidden, false);
  assert.equal(gradeLine.hidden, true);

  // 6. Clearing mic state reveals cue; clearing cue leaves stale error hidden until renderMeter restores audioNotice.
  context.monitor.state = "idle";
  context.renderMic();
  assert.equal(sessionMic.hidden, true);
  assert.equal(gradeLine.hidden, false);

  context.cue = null;
  context.clearGradeLine();
  assert.equal(gradeLine.hidden, true);
  assert.equal(meter.hidden, true);

  context.renderMeter();
  assert.equal(meter.hidden, false);
  assert.equal(meter.dataset.kind, "notice");
  assert.equal(meter.textContent, context.audioNotice);

  // 7. When audioNotice is already rendered in #meter, showing then clearing a grade restores it cleanly.
  context.showGrade({ outcome: "skipped", graded: false, passed: false });
  assert.equal(meter.hidden, true);
  assert.equal(gradeLine.hidden, false);
  context.clearGradeLine();
  assert.equal(gradeLine.hidden, true);
  assert.equal(meter.hidden, false);
  assert.equal(meter.dataset.kind, "notice");
});

function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: "",
    hidden: false,
    disabled: false,
    open: false,
    type: "",
    className: "",
    textContent: "",
    childNodes: [],
    parentElement: null,
    attributes: new Map(),
    listeners: new Map(),
    onclick: null,
  };
  el.dataset = new Proxy({}, {
    set(target, key, value) {
      target[key] = String(value);
      const attr = `data-${String(key).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
      el.attributes.set(attr, String(value));
      return true;
    },
    get: (target, key) => target[key],
  });
  el.classList = {
    add(...names) { for (const name of names) if (name) el.className = `${el.className} ${name}`.trim(); },
    remove() {},
    toggle(name, force) {
      const on = force ?? !el.className.split(/\s+/).includes(name);
      return on;
    },
    contains: (name) => el.className.split(/\s+/).includes(name),
  };
  el.setAttribute = (name, value) => {
    el.attributes.set(name, String(value));
    if (name === "id") el.id = String(value);
  };
  el.getAttribute = (name) => (el.attributes.has(name) ? el.attributes.get(name) : null);
  el.append = (...nodes) => {
    for (const node of nodes) {
      if (node == null) continue;
      node.parentElement = el;
      el.childNodes.push(node);
    }
  };
  el.replaceChildren = (...nodes) => {
    el.childNodes = [];
    el.append(...nodes);
  };
  el.addEventListener = (type, fn) => {
    const list = el.listeners.get(type) ?? [];
    list.push(fn);
    el.listeners.set(type, list);
  };
  el.querySelector = (selector) => walkEls(el, selector)[0] ?? null;
  el.querySelectorAll = (selector) => walkEls(el, selector);
  el.closest = () => null;
  el.showModal = () => { el.open = true; };
  el.focus = () => {};
  return el;
}

function matchesEl(el, selector) {
  if (selector.startsWith("#")) return el.id === selector.slice(1);
  if (selector.startsWith(".")) return String(el.className ?? "").split(/\s+/).includes(selector.slice(1));
  if (selector.startsWith("[") && selector.endsWith("]")) {
    const body = selector.slice(1, -1);
    const eq = body.indexOf("=");
    if (eq < 0) return el.attributes.has(body);
    const name = body.slice(0, eq);
    let value = body.slice(eq + 1);
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    return el.attributes.get(name) === value;
  }
  return String(el.tagName).toLowerCase() === selector.toLowerCase();
}

function walkEls(root, selector, found = []) {
  for (const child of root.childNodes ?? []) {
    if (matchesEl(child, selector)) found.push(child);
    walkEls(child, selector, found);
  }
  return found;
}

function withDocument(run) {
  const previous = {
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
  };
  globalThis.document = { createElement: (tag) => makeEl(tag), querySelectorAll: () => [] };
  globalThis.requestAnimationFrame = () => 0;
  try {
    return run();
  } finally {
    globalThis.document = previous.document;
    globalThis.requestAnimationFrame = previous.requestAnimationFrame;
  }
}

function labelEl(id) {
  return {
    id,
    hidden: false,
    textContent: "",
    classList: { toggle() {}, contains() { return false; }, add() {}, remove() {} },
    closest() { return null; },
    setAttribute() {},
    getAttribute() { return null; },
  };
}

test("an Apply deep link opens that one idea in the requested key", () => {
  const keyFace = labelEl("");
  const sessionChartKey = {
    id: "session-chart-key",
    hidden: true,
    firstElementChild: keyFace,
    setAttribute() {},
  };
  const sessionTitle = labelEl("session-title");
  const autoHost = { hidden: true };
  const keyCycle = {
    id: "key-cycle",
    hidden: true,
    children: [],
    setAttribute() {},
    replaceChildren(...nodes) { this.children = nodes; },
  };
  const context = appContext([
    "applyDeepLink",
    "applyRegisterOwnerId",
    "renderSessionChrome",
    "renderKeyCycle",
    "renderSessionChartKey",
    "isTimedChart",
  ], {
    location: { search: "?screen=session&lesson=apply-bb-major-home-learn&key=G" },
    lastSessionSlot: "",
    sessionShot: null,
    cue: null,
    resetPitchTake: noop,
    halt: noop,
    fillMusicLabel,
    formatApplySessionHeader,
    applicationById,
    chartById,
    getKey,
    displayKey,
    skipAhead,
    document: { createElement: () => ({ className: "", dataset: {} }) },
    applySession(next) { context.session = next; },
    els: {
      shell: { dataset: {} },
      cardBadge: { textContent: "" },
      sessionModule: { textContent: "" },
      sessionTitle,
      sessionKey: labelEl("session-key"),
      sessionOctave: { hidden: false },
      continueBtn: { hidden: true },
      noteNamesControl: { hidden: true },
      autoToggle: { closest: () => autoHost },
      keyCycle,
      session: { querySelector: () => null },
      sessionChartKey,
    },
  });

  function showSession() {
    context.renderSessionChrome();
    context.renderSessionChartKey();
  }

  context.applyDeepLink();
  assert.equal(context.session.applySequence, undefined);
  assert.equal(context.session.sequence, undefined);
  assert.equal(context.session.keyMode, "one");
  assert.equal(context.session.lessonId, "apply-bb-major-home-learn");
  assert.equal(sessions.currentKeyId(context.session), "G");
  assert.equal(sessions.isCyclingLesson(sessions.lessonById(context.session.lessonId)), false);
  assert.equal(sessions.sessionShowsCycle(context.session), false);
  showSession();
  assert.equal(sessionChartKey.hidden, false);
  assert.equal(keyFace.textContent, "G");
  assert.equal(keyCycle.hidden, true);
  assert.equal(keyCycle.children.length, 0);
  assert.equal(context.els.continueBtn.hidden, true);
  assert.equal(autoHost.hidden, true);
  assert.equal(context.els.noteNamesControl.hidden, false);
  assert.equal(sessionTitle.textContent, "G over C△7");
  assert.equal(context.els.sessionKey.textContent, "From the 5th · 9, 13");
});

test("a switched Apply key is the key the home sleeve counts, and reset returns to the starting key", () => {
  withDocument(() => {
    const stored = new Map();
    const localStorage = {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => stored.set(key, value),
    };
    const lessonList = makeEl("div");
    const chartKeyOptions = makeEl("div");
    const chartKeyReset = makeEl("button");
    const chartKeyModal = makeEl("dialog");
    const chartKeyTitle = makeEl("h2");
    let renderHome = noop;
    const context = appContext([
      "startLesson",
      "melodyRegisterOwnerId",
      "applyRegisterOwnerId",
      "defaultApplyKeyId",
      "applyKeyStorageKey",
      "effectiveApplyKeyId",
      "saveApplyKey",
      "applySessionLickKey",
      "openChartKeyModal",
      "clearMasteryPreview",
      "recordPassIfNeeded",
      "enrollFromProgress",
      "renderStorageNotice",
      "exitSession",
    ], {
      selectedModuleId: "bb",
      screenName: () => context.session?.screen ?? "home",
      saveTabScroll: noop,
      rememberModule: noop,
      halt: noop,
      resetPitchTake: noop,
      releaseMic: noop,
      restoreTabScroll: noop,
      cue: null,
      lastRenderedCueSeq: 0,
      localStorage,
      writeStoredJson(key, value) {
        stored.set(key, JSON.stringify(value));
        return true;
      },
      getKey,
      lickById,
      chartKeyChoices,
      fillMusicLabel,
      document: { createElement: (tag) => makeEl(tag) },
      closeSheet: noop,
      MODULES: sessions.MODULES,
      LESSONS: sessions.LESSONS,
      lickRotation: [],
      guestRotationImported: true,
      MY_LICKS_KEY: "licks",
      MY_CHARTS_KEY: "charts",
      practiceUI: { getSelected: () => [], setSelected: noop },
      saveMastery: noop,
      applySession(next) { context.session = next; },
      render() { renderHome(); },
      els: {
        storageNotice: { textContent: "", hidden: true },
        chartKeyOptions,
        chartKeyReset,
        chartKeyModal,
        chartKeyTitle,
        lessonList,
      },
    });
    const view = createHomeView({
      els: { lessonList },
      getPrefs: () => context.prefs,
      getSelectedModuleId: () => "bb",
      setSelectedModuleId: noop,
      keysByLesson: () => Object.fromEntries(sessions.LESSONS.map((lesson) => [
        lesson.id,
        [...(context.mastery.lessons?.[lesson.id]?.passedKeys ?? [])],
      ])),
      requestQuickView: noop,
      nextRotationItem: () => ({ label: "Explore licks" }),
      isInRotation: () => true,
      addToRotation: noop,
      openExplore: noop,
      selectModule: noop,
      openSetup: (lessonId) => context.startLesson(lessonId),
      openApplication: noop,
      getApplyKeyId: (moduleId) => context.effectiveApplyKeyId(moduleId),
    });
    renderHome = () => view.renderHome();

    const ideas = PRACTICE_CATALOG.groups.filter((group) => group.moduleId === "bb" && group.applyLearnLessonId);
    assert.equal(ideas.length, 5);
    assert.equal(context.prefs.startKeyId, "Bb");
    context.startLesson(ideas[0].applyLearnLessonId);
    assert.equal(context.session.lessonId, ideas[0].applyLearnLessonId);
    assert.equal(sessions.currentKeyId(context.session), "Bb");
    context.openChartKeyModal();
    assert.equal(chartKeyReset.textContent, "Reset to starting key");
    const gChip = chartKeyOptions.querySelectorAll("button").find((button) => button.textContent === "G");
    assert.ok(gChip);
    gChip.listeners.get("click")[0]();
    assert.equal(context.session.lessonId, ideas[0].applyLearnLessonId);
    assert.equal(sessions.currentKeyId(context.session), "G");
    assert.equal(context.effectiveApplyKeyId("bb"), "G");
    context.startLesson(ideas[1].applyLearnLessonId);
    assert.equal(context.session.lessonId, ideas[1].applyLearnLessonId);
    assert.equal(sessions.currentKeyId(context.session), "G");

    for (const group of ideas) {
      context.session = sessions.createSession({ lessonId: group.applyLearnLessonId, startKeyId: "G", keyMode: "one" });
      context.notesPeeked = false;
      context.recordPassIfNeeded({ passed: true });
    }
    context.exitSession();
    const sleeves = lessonList.querySelector("#section-bb-apply").parentElement.querySelectorAll(".sleeve-node");
    assert.equal(sleeves.length, 5);
    for (const sleeve of sleeves) {
      assert.match(sleeve.getAttribute("aria-label"), /1 of 1 key passed/);
      assert.doesNotMatch(sleeve.getAttribute("aria-label"), /all keys passed/);
      assert.match(sleeve.getAttribute("aria-label"), /gold vinyl/);
      assert.equal(sleeve.dataset.vinylTier, "gold");
    }

    context.startLesson(ideas[0].applyLearnLessonId);
    assert.equal(sessions.currentKeyId(context.session), "G");
    context.openChartKeyModal();
    assert.equal(chartKeyReset.textContent, "Reset to starting key");
    assert.equal(chartKeyReset.disabled, false);
    chartKeyReset.onclick();
    assert.equal(context.session.lessonId, ideas[0].applyLearnLessonId);
    assert.equal(sessions.currentKeyId(context.session), "Bb");
    assert.equal(context.effectiveApplyKeyId("bb"), "Bb");
    view.renderHome();
    const resetSleeves = lessonList.querySelector("#section-bb-apply").parentElement.querySelectorAll(".sleeve-node");
    for (const sleeve of resetSleeves) {
      assert.match(sleeve.getAttribute("aria-label"), /0 of 1 key passed/);
      assert.equal(sleeve.dataset.vinylTier, "black");
    }
  });
});

test("the first Apply pass enrolls a guest lick, and removal survives a later pass", () => {
  const ideas = PRACTICE_CATALOG.groups.filter((group) => group.moduleId === "bb" && group.applyLearnLessonId);
  const saved = [];
  const context = appContext(["clearMasteryPreview", "recordPassIfNeeded", "enrollFromProgress"], {
    MODULES: sessions.MODULES,
    LESSONS: sessions.LESSONS,
    lickRotation: [],
    guestRotationImported: true,
    MY_LICKS_KEY: "licks",
    practiceUI: { getSelected: () => [], setSelected: noop },
    saveMastery: noop,
    renderStorageNotice: noop,
    writeStoredJson(key, value) { saved.push([key, [...value]]); return true; },
  });
  context.session = sessions.createSession({ lessonId: ideas[0].applyLearnLessonId, startKeyId: "G" });
  context.notesPeeked = false;
  context.recordPassIfNeeded({ passed: true });
  assert.deepEqual([...context.lickRotation], ["bb"]);
  assert.deepEqual(saved, [["licks", ["bb"]]]);

  context.lickRotation = [];
  context.session = sessions.createSession({ lessonId: ideas[1].applyLearnLessonId, startKeyId: "G" });
  context.recordPassIfNeeded({ passed: true });
  assert.deepEqual([...context.lickRotation], []);
  assert.equal(saved.length, 1);
});

test("an Apply octave change is saved for the sleeve and restored on every idea", () => {
  const ideas = PRACTICE_CATALOG.groups.filter((group) => group.moduleId === "bb" && group.applyLearnLessonId);
  const context = appContext([
    "startLesson",
    "melodyRegisterOwnerId",
    "applyRegisterOwnerId",
    "defaultApplyKeyId",
    "applyKeyStorageKey",
    "effectiveApplyKeyId",
    "saveApplyKey",
    "applyMelodyOctave",
    "clearMasteryPreview",
  ], {
    selectedModuleId: "bb",
    screenName: () => "home",
    saveTabScroll: noop,
    rememberModule: noop,
    halt: noop,
    resetPitchTake: noop,
    persist: noop,
    render: noop,
    hearDemo: false,
    playback: { playing: false, paused: false },
    rapidPhase: "idle",
    cue: null,
    localStorage: { getItem: () => null, setItem: noop },
    writeStoredJson: () => true,
    getKey,
    lickById,
    applySession(next) { context.session = next; },
  });
  context.startLesson(ideas[1].applyLearnLessonId);
  assert.equal(context.session.lessonId, ideas[1].applyLearnLessonId);
  assert.equal(context.session.melodyRegister, 0);
  context.applyMelodyOctave(1);
  assert.equal(context.session.melodyRegister, 1);
  assert.equal(context.session.lessonId, ideas[1].applyLearnLessonId);
  assert.equal(context.prefs.lessons[ideas[0].applyLearnLessonId].melodyRegister, 1);
  assert.equal(context.prefs.lessons[ideas[1].applyLearnLessonId].melodyRegister, 0);

  for (const group of ideas) {
    context.startLesson(group.applyLearnLessonId);
    assert.equal(context.session.lessonId, group.applyLearnLessonId);
    assert.equal(context.session.melodyRegister, 1);
  }
});

test("Apply sleeves line up with Integrate, including a single idea", () => {
  withDocument(() => {
    const lessonList = makeEl("div");
    let selected = "bb";
    const view = createHomeView({
      els: { lessonList },
      getPrefs: () => sessions.defaultPrefs(),
      getSelectedModuleId: () => selected,
      setSelectedModuleId: (id) => { selected = id; },
      keysByLesson: () => ({}),
      requestQuickView: noop,
      nextRotationItem: () => ({ label: "Explore licks" }),
      isInRotation: () => true,
      addToRotation: noop,
      openExplore: noop,
      selectModule: noop,
      openSetup: noop,
      openApplication: noop,
    });
    view.renderHome();
    const apply = lessonList.querySelector("#section-bb-apply").parentElement.querySelectorAll(".sleeve-node");
    assert.equal(apply.length, 5);
    assert.deepEqual([...apply].map((node) => node.dataset.align), ["left", "center", "right", "left", "center"]);
    assert.deepEqual([...apply].map((node) => node.querySelector(".sleeve-num").textContent), ["03", "04", "05", "06", "07"]);
    assert.equal(apply[0].dataset.testid, "lesson-apply-bb-major-home-learn");
    assert.equal(apply[0].querySelector(".sleeve-title").textContent, "Major home");
    selected = "tm";
    view.renderHome();
    const tmApply = lessonList.querySelector("#section-tm-apply").parentElement.querySelectorAll(".sleeve-node");
    const integrate = lessonList.querySelector("#section-tm-integrate").parentElement.querySelectorAll(".sleeve-node");
    assert.equal(tmApply.length, 1);
    assert.equal(tmApply[0].dataset.align, "left");
    assert.equal(integrate.length, 1);
    assert.equal(integrate[0].dataset.align, "left");
  });
});

test("Apply deep links preserve saved octave, re-resolve viewer key on account restore, and populate wrapup demos", () => {
  const store = new Map([
    ["duojazz.applyKey.v1:guest:bb", JSON.stringify("C")],
    ["duojazz.applyKey.v1:user-1:bb", JSON.stringify("G")],
  ]);
  const localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
  };
  const ownerId = PRACTICE_CATALOG.groups.find((group) => group.moduleId === "bb" && group.applyLearnLessonId).applyLearnLessonId;
  const guestPrefs = sessions.persistLessonMelodyRegister(sessions.defaultPrefs(), ownerId, 1);
  const accountValues = {
    instrumentId: "trumpet",
    startKeyId: "Bb",
    lessons: { [ownerId]: { melodyRegister: -1 } },
    myLicks: ["bb"],
    myCharts: [],
  };

  const context = appContext([
    "applyDeepLink",
    "applyRegisterOwnerId",
    "melodyRegisterOwnerId",
    "defaultApplyKeyId",
    "applyKeyStorageKey",
    "effectiveApplyKeyId",
    "applyDeepLinkOverrides",
    "syncIdleSessionPrefs",
    "applyAccountSettings",
  ], {
    location: { search: "?screen=session&lesson=apply-bb-major-home-learn" },
    deepLinkOverrides: { module: null, auto: null, key: null, octave: null },
    prefs: guestPrefs,
    savedPrefs: sessions.compactPrefs(guestPrefs),
    cloudSettings: { userId: null, values: () => accountValues },
    unsavedApplyKeys: new Map(),
    localStorage,
    lickById,
    getKey,
    sessionVinylTier,
    mastery: medals.emptyMastery(),
    playback: { playing: false, paused: false },
    rapidPhase: "idle",
    resetPitchTake: noop,
    practiceUI: { getSelected: () => [], setSelected: noop },
    lickRotation: [],
    nav: { tab: "licks", tune: null },
    lastChartTune: null,
    ensureChartsReady: noop,
    els: { quickView: { open: false } },
    render: noop,
    MODULES: sessions.MODULES,
    CHART_LIBRARY,
  });

  // Without octave=, guest saved +1 is preserved (not clobbered to 0) and guest key C is used initially.
  context.applyDeepLink();
  assert.equal(sessions.currentKeyId(context.session), "C");
  assert.equal(context.session.melodyRegister, 1);

  // Restoring a signed-in account re-resolves the effective key to the account's G, register -1, and trumpet transposition.
  context.cloudSettings.userId = "user-1";
  context.applyAccountSettings();
  assert.equal(sessions.currentKeyId(context.session), "G");
  assert.equal(context.session.sequence, undefined);
  assert.equal(context.session.melodyRegister, -1);
  assert.equal(context.session.instrumentId, "trumpet");
  assert.equal(context.session.displayMode, "trumpet");
  assert.equal(sessions.sessionScreenTitle(context.session), "A over D△7");

  // Explicit key= and octave=0 in the URL survive account restoration.
  context.cloudSettings.userId = null;
  context.location.search = "?screen=session&lesson=apply-bb-major-home-learn&key=F&octave=0";
  context.applyDeepLink();
  assert.equal(sessions.currentKeyId(context.session), "F");
  assert.equal(context.session.melodyRegister, 0);
  context.cloudSettings.userId = "user-1";
  context.applyAccountSettings();
  assert.equal(sessions.currentKeyId(context.session), "F");
  assert.equal(context.session.melodyRegister, 0);

  // Skipped and graded wrap-up previews use the single Apply key mark.
  context.location.search = "?screen=wrapup&lesson=apply-bb-major-home-learn&key=G&demo=skipped";
  context.applyDeepLink();
  const skippedCopy = sessions.wrapupCopy(context.session);
  assert.equal(context.session.keyMarks.length, 1);
  assert.equal(context.session.keyMarks[0], "skipped");
  assert.equal(skippedCopy.kicker, "Apply");
  assert.equal(skippedCopy.grade.passed, 0);
  assert.equal(skippedCopy.grade.total, 1);
  assert.equal(skippedCopy.grade.label, "0 of 1 key passed");
  assert.equal(skippedCopy.missed[0].label, "A over D△7");

  context.location.search = "?screen=wrapup&lesson=apply-bb-major-home-learn&key=G&demo=grades";
  context.applyDeepLink();
  const gradesCopy = sessions.wrapupCopy(context.session);
  assert.equal(context.session.keyMarks.length, 1);
  assert.equal(context.session.keyMarks[0], "passed");
  assert.equal(gradesCopy.grade.passed, 1);
  assert.equal(gradesCopy.grade.total, 1);
  assert.equal(gradesCopy.grade.label, "1 of 1 key passed");
  assert.equal(gradesCopy.grade.segments, null);
});

test("removing a guest lick before any Apply pass stays removed after its first Apply pass", () => {
  const ideas = PRACTICE_CATALOG.groups.filter((group) => group.moduleId === "bb" && group.applyLearnLessonId);
  const store = new Map();
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
  };
  const context = appContext([
    "loadGuestRemovedLicks",
    "saveGuestRemovedLicks",
    "refreshGuestLickState",
    "addLickToRotation",
    "clearMasteryPreview",
    "recordPassIfNeeded",
    "enrollFromProgress",
  ], {
    MODULES: sessions.MODULES,
    LESSONS: sessions.LESSONS,
    GUEST_REMOVED_LICKS_KEY: "removed",
    MY_LICKS_KEY: "licks",
    guestRemovedLicks: new Set(["bb"]),
    lickRotation: [],
    guestRotationImported: true,
    loadMyLicks: (modules) => {
      const parsed = JSON.parse(storage.getItem("licks") ?? "[]");
      return Array.isArray(parsed) ? parsed.filter((id) => modules.some((module) => module.id === id)) : [];
    },
    practiceUI: { getSelected: () => [], setSelected: noop },
    saveMastery: noop,
    renderStorageNotice: noop,
    rememberModule: noop,
    render: noop,
    localStorage: storage,
    writeStoredJson(key, value) { store.set(key, JSON.stringify(value)); return true; },
  });
  context.session = sessions.createSession({ lessonId: ideas[0].applyLearnLessonId, startKeyId: "G" });
  context.notesPeeked = false;
  context.recordPassIfNeeded({ passed: true });
  assert.deepEqual([...context.lickRotation], []);

  // Explicitly adding it back clears the guest removal marker.
  context.addLickToRotation("bb");
  assert.deepEqual([...context.lickRotation], ["bb"]);
  assert.equal(context.guestRemovedLicks.has("bb"), false);

  // A stale tab holding ["bb", "emr"] reconciles with storage (where another tab removed "emr")
  // before both Apply auto-enrollment and explicit addLickToRotation.
  context.lickRotation = ["bb", "emr"];
  store.set("removed", JSON.stringify(["emr"]));
  store.set("licks", JSON.stringify(["bb"]));
  const emrIdea = PRACTICE_CATALOG.groups.find((group) => group.moduleId === "emr" && group.applyLearnLessonId);
  context.session = sessions.createSession({ lessonId: emrIdea.applyLearnLessonId, startKeyId: "G" });
  context.recordPassIfNeeded({ passed: true });
  assert.deepEqual([...context.lickRotation], ["bb"]);

  context.lickRotation = ["bb", "emr"];
  context.addLickToRotation("tm");
  assert.deepEqual([...context.lickRotation], ["bb", "tm"]);
  assert.deepEqual(JSON.parse(store.get("licks")), ["bb", "tm"]);
});

test("an Apply pass in one key leaves the wrap-up vinyl black in another", () => {
  const lessonId = "apply-bb-minor-home-learn";
  const passedG = medals.recordQuizPass(medals.emptyMastery(), lessonId, "G");
  const inBb = sessions.createSession({ lessonId, startKeyId: "Bb", keyMode: "one" });
  assert.equal(sessionVinylTier(inBb, passedG), "black");
  const passedBb = medals.recordQuizPass(passedG, lessonId, "Bb");
  assert.equal(sessionVinylTier(inBb, passedBb), "gold");
});

test("changing lick key keeps a deep-linked octave on the same Apply sleeve", () => {
  const ownerId = PRACTICE_CATALOG.groups.find((group) => group.moduleId === "bb" && group.applyLearnLessonId).applyLearnLessonId;
  const prefs = sessions.persistLessonMelodyRegister(sessions.defaultPrefs(), ownerId, 0);
  const context = appContext([
    "startLesson",
    "melodyRegisterOwnerId",
    "applyRegisterOwnerId",
    "defaultApplyKeyId",
    "applyKeyStorageKey",
    "effectiveApplyKeyId",
    "saveApplyKey",
    "applySessionLickKey",
    "clearMasteryPreview",
    "renderStorageNotice",
  ], {
    selectedModuleId: "bb",
    screenName: () => "session",
    saveTabScroll: noop,
    rememberModule: noop,
    halt: noop,
    deepLinkOverrides: { module: null, auto: null, key: "G", octave: 1 },
    prefs,
    localStorage: { getItem: () => null, setItem: noop },
    writeStoredJson: () => true,
    getKey,
    lickById,
    closeSheet: noop,
    applySession(next) { context.session = next; },
    els: {
      chartKeyModal: { dataset: {} },
      storageNotice: { textContent: "", hidden: true },
    },
  });
  context.session = sessions.createSession({
    lessonId: "apply-bb-minor-home-learn",
    startKeyId: "G",
    keyMode: "one",
    melodyRegister: 1,
  });
  context.applySessionLickKey("C");
  assert.equal(sessions.currentKeyId(context.session), "C");
  assert.equal(context.session.melodyRegister, 1);
  assert.equal(context.deepLinkOverrides.octave, 1);
});

function phraseFrames(midis, start, dur = 120) {
  const frames = [];
  midis.forEach((midi, index) => {
    const hz = hzFromMidi(midi);
    const at = start + index * 200;
    for (let t = at; t <= at + dur; t += 20) frames.push({ t, hz, amp: 0.25, confidence: 0.95 });
  });
  return frames;
}

function applyLoopHarness(session = sessions.createSession({
  lessonId: "apply-bb-major-home-learn",
  startKeyId: "G",
  keyMode: "one",
})) {
  let now = 0;
  let timer = null;
  const stops = [];
  const dings = [];
  const cues = [];
  let micStops = 0;
  let live = false;
  const transport = {
    playing: false,
    ctx: {},
    async ensure() {},
    async prepareBacking() { return { status: "ready" }; },
    async start(config) {
      stops.push(config);
      transport.playing = true;
    },
    stop() {
      transport.playing = false;
      transport.stopped = true;
    },
    playSuccessDing() { dings.push(performanceNow()); },
  };
  const monitor = {
    state: "listening",
    processing: false,
    holdSignal: false,
    recordObservations: true,
    observations: [],
    onFrame() {},
    isLive: () => live,
    async start() { live = true; monitor.state = "listening"; },
    reset() { monitor.resets = (monitor.resets || 0) + 1; },
    stop() { live = false; micStops += 1; },
  };
  const names = [
    "clearRapidTimers",
    "applyMicBlocked",
    "detachApplyMic",
    "applyLoopLive",
    "attachApplyMic",
    "sessionKeyToken",
    "recordPassIfNeeded",
    "noteApplyHit",
    "beginApplyLoop",
  ];
  const context = appContext(names, {
    session,
    startGen: 0,
    finishing: false,
    cue: null,
    cueSeq: 0,
    rapidPhase: "idle",
    attempt: null,
    applySpotter: null,
    attemptTimer: null,
    feedbackTimer: null,
    recordBacking: false,
    audioError: "",
    audioNotice: "",
    sessionShot: null,
    notesPeeked: false,
    performance: { now: () => now },
    window: {
      setInterval(callback) { timer = callback; return 1; },
      clearInterval() { timer = null; },
      clearTimeout() {},
    },
    transport,
    monitor,
    saveMastery: noop,
    renderStorageNotice: noop,
    clearMasteryPreview: noop,
    renderCue() { cues.push(context.cue ? { ...context.cue } : null); },
    renderPrimary: noop,
    renderMic: noop,
    renderMeter: noop,
  });
  function performanceNow() { return now; }
  return {
    context,
    transport,
    monitor,
    stops,
    dings,
    cues,
    micStops: () => micStops,
    tick(at) { now = at; timer?.(); },
    feed(frames) {
      for (const frame of frames) {
        now = Math.max(now, frame.t);
        context.monitor.onFrame(frame);
      }
    },
  };
}

test("an Apply loop keeps the chord going and confirms a phrase without leaving the session", async () => {
  const harness = applyLoopHarness();
  const { context, transport } = harness;
  const midis = expectedNotesFor(context.session).map((note) => note.midi);
  await context.beginApplyLoop();
  assert.equal(harness.stops.length, 1);
  assert.equal(harness.stops[0].looping, true);
  assert.equal(harness.stops[0].includeModel, false);
  assert.equal(harness.stops[0].duckBacking, false);
  assert.equal(transport.playing, true);
  assert.equal(context.recordBacking, true);
  assert.equal(context.rapidPhase, "listening");
  assert.equal(context.monitor.holdSignal, true);
  assert.equal(context.session.screen, "session");

  harness.feed(phraseFrames([40], 200, 300));
  assert.equal(transport.playing, true);
  assert.equal(transport.stopped, undefined);
  assert.equal(context.cue, null);
  assert.equal(harness.dings.length, 0);
  assert.equal(context.applySpotter.follower.ended, false);
  assert.equal(context.applySpotter.follower.reason, null);

  const silentAt = 200 + 300 + followers.SILENCE_MS;
  harness.feed([{ t: silentAt, hz: 0, amp: 0, confidence: 0 }]);
  harness.tick(silentAt);
  assert.equal(transport.playing, true);
  assert.equal(context.cue, null);
  assert.equal(context.rapidPhase, "listening");
  assert.ok(harness.cues.every((cue) => cue == null || cue.kind !== "retry"));
  assert.equal(context.applySpotter.follower.ended, false);

  const firstAt = silentAt + 100;
  harness.feed(phraseFrames(midis, firstAt));
  assert.equal(context.session.screen, "session");
  assert.equal(transport.playing, true);
  assert.equal(context.rapidPhase, "listening");
  assert.equal(context.cue?.kind, "check");
  assert.equal(context.cue?.text, "You got it!");
  assert.equal(context.cue?.ariaLabel, "You got it!");
  assert.equal(harness.dings.length, 1);
  assert.equal(context.applySpotter.hits, 1);
  assert.equal(context.applySpotter.awaitRelease, true);
  assert.ok(medals.lessonPassedKeys(context.mastery, context.session.lessonId).includes(sessions.currentKeyId(context.session)));

  const final = midis.at(-1);
  const holdStart = firstAt + (midis.length - 1) * 200 + 140;
  const hold = [];
  for (let t = holdStart; t <= holdStart + followers.APPLY_MATCH_COOLDOWN_MS + 160; t += 20) {
    hold.push({ t, hz: hzFromMidi(final), amp: 0.25, confidence: 0.95 });
  }
  harness.feed(hold);
  assert.equal(context.cue.text, "You got it!");
  assert.equal(context.applySpotter.hits, 1);
  assert.equal(harness.dings.length, 1);
  assert.equal(transport.playing, true);

  const releaseAt = hold.at(-1).t + followers.REATTACK_GAP_MS + 20;
  harness.feed([{ t: releaseAt, hz: 0, amp: 0, confidence: 0 }]);
  harness.feed(phraseFrames(midis, releaseAt + 80));
  assert.equal(context.cue.text, "You got it! ×2");
  assert.equal(context.cue.ariaLabel, "You got it! 2 times");
  assert.equal(context.applySpotter.hits, 2);
  assert.equal(harness.dings.length, 2);
  assert.equal(context.session.screen, "session");
  assert.equal(transport.playing, true);
  assert.equal(context.recordBacking, true);
  assert.equal(transport.stopped, undefined);
  assert.ok(harness.cues.every((cue) => cue == null || cue.kind === "check"));
});

test("an Apply loop still plays when the microphone is denied or missing", async () => {
  for (const state of ["denied", "unsupported", "no-mic", "mic-busy"]) {
    const harness = applyLoopHarness();
    harness.monitor.start = async () => { harness.monitor.state = state; };
    await harness.context.beginApplyLoop();
    assert.equal(harness.stops.length, 1, state);
    assert.equal(harness.stops[0].looping, true, state);
    assert.equal(harness.stops[0].includeModel, false, state);
    assert.equal(harness.stops[0].duckBacking, false, state);
    assert.equal(harness.transport.playing, true, state);
    assert.equal(harness.context.recordBacking, true, state);
    assert.equal(harness.context.rapidPhase, "listening", state);
    assert.equal(harness.context.applySpotter, null, state);
    assert.equal(harness.context.monitor.holdSignal, false, state);
    assert.ok(harness.micStops() >= 1, state);
  }

  const thrown = applyLoopHarness();
  thrown.monitor.start = async () => { throw new Error("no mic"); };
  await thrown.context.beginApplyLoop();
  assert.equal(thrown.stops.length, 1);
  assert.equal(thrown.stops[0].looping, true);
  assert.equal(thrown.transport.playing, true);
  assert.equal(thrown.context.applySpotter, null);
  assert.equal(thrown.context.audioError, "");
  assert.equal(thrown.context.rapidPhase, "listening");
});

test("a microphone interruption during Apply keeps the chord loop playing", async () => {
  const harness = applyLoopHarness();
  await harness.context.beginApplyLoop();
  assert.equal(harness.transport.playing, true);
  assert.ok(harness.context.applySpotter);
  let halted = false;
  let renderedPrimary = 0;
  harness.context.halt = () => { halted = true; };
  harness.context.renderPrimary = () => { renderedPrimary += 1; };
  let renderedMic = 0;
  harness.context.renderMic = () => { renderedMic += 1; };
  const start = source.indexOf("monitor.onState = state => {");
  const end = source.indexOf("\n};", start);
  vm.runInContext(source.slice(start, end + 3), harness.context);
  const stopsBefore = harness.micStops();
  harness.context.monitor.onState("interrupted");
  assert.equal(halted, false);
  assert.equal(harness.transport.playing, true);
  assert.equal(harness.transport.stopped, undefined);
  assert.equal(harness.context.recordBacking, true);
  assert.equal(harness.context.applySpotter, null);
  assert.equal(harness.context.attemptTimer, null);
  assert.equal(harness.context.monitor.holdSignal, false);
  assert.ok(harness.micStops() > stopsBefore);
  assert.ok(renderedMic >= 1);
  assert.equal(renderedPrimary, 0);

  harness.context.session = sessions.createSession({ lessonId: "learn-lick", startKeyId: "G" });
  harness.context.recordBacking = true;
  harness.context.transport.playing = true;
  harness.context.monitor.onState("interrupted");
  assert.equal(halted, true);
  assert.ok(renderedPrimary >= 1);
});

async function flushMicrotasks() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

test("Apply starts the backing loop while microphone permission is still pending", async () => {
  const harness = applyLoopHarness();
  harness.monitor.observations.push({ hz: 1, amp: 0.2 });
  let releaseMic;
  harness.monitor.start = () => new Promise((resolve) => {
    releaseMic = () => {
      harness.monitor.state = "listening";
      harness.monitor.isLive = () => true;
      resolve();
    };
  });
  const pending = harness.context.beginApplyLoop();
  await flushMicrotasks();
  assert.equal(typeof releaseMic, "function");
  assert.equal(harness.transport.playing, true);
  assert.equal(harness.stops.length, 1);
  assert.equal(harness.stops[0].looping, true);
  assert.equal(harness.context.applySpotter, null);
  assert.equal(harness.context.monitor.holdSignal, false);
  assert.equal(harness.context.rapidPhase, "listening");
  releaseMic();
  await pending;
  assert.ok(harness.context.applySpotter);
  assert.equal(harness.context.monitor.holdSignal, true);
  assert.equal(harness.context.monitor.recordObservations, false);
  assert.equal(harness.context.monitor.observations.length, 0);
  assert.equal(harness.transport.playing, true);
  const graded = new PitchMonitor();
  graded.state = "listening";
  graded.recordObservations = harness.context.monitor.recordObservations;
  graded.handleFrame({ hz: hzFromMidi(55), amp: 0.2, confidence: 0.95 });
  assert.equal(graded.observations.length, 0);
  graded.recordObservations = true;
  graded.handleFrame({ hz: hzFromMidi(55), amp: 0.2, confidence: 0.95 });
  assert.equal(graded.observations.length, 1);
});

test("a microphone interruption before the Apply backing is playing does not halt the loop", async () => {
  const harness = applyLoopHarness();
  let releaseStart;
  let halted = false;
  let renderedMic = 0;
  let renderedPrimary = 0;
  harness.context.halt = () => { halted = true; };
  harness.context.renderMic = () => { renderedMic += 1; };
  harness.context.renderPrimary = () => { renderedPrimary += 1; };
  harness.transport.start = (config) => new Promise((resolve) => {
    releaseStart = () => {
      harness.stops.push(config);
      harness.transport.playing = true;
      resolve();
    };
  });
  const start = source.indexOf("monitor.onState = state => {");
  const end = source.indexOf("\n};", start);
  vm.runInContext(source.slice(start, end + 3), harness.context);
  const pending = harness.context.beginApplyLoop();
  await flushMicrotasks();
  assert.equal(typeof releaseStart, "function");
  assert.equal(harness.transport.playing, false);
  assert.equal(harness.context.rapidPhase, "listening");
  const primaryBefore = renderedPrimary;
  harness.context.monitor.onState("interrupted");
  assert.equal(halted, false);
  assert.equal(renderedPrimary, primaryBefore);
  assert.ok(renderedMic >= 1);
  assert.equal(harness.context.monitor.holdSignal, false);
  assert.equal(harness.context.monitor.recordObservations, true);
  assert.equal(harness.context.applySpotter, null);
  assert.equal(harness.context.rapidPhase, "listening");
  releaseStart();
  await pending;
  assert.equal(halted, false);
  assert.equal(harness.transport.playing, true);
  assert.equal(harness.transport.stopped, undefined);
  assert.equal(harness.context.recordBacking, true);
  assert.equal(harness.stops.length, 1);
  assert.equal(harness.stops[0].looping, true);
});

test("pausing during a pending Apply mic prompt does not change the next monitor", async () => {
  for (const settle of ["resolve", "throw"]) {
    const harness = applyLoopHarness();
    let settleMic;
    harness.monitor.start = () => new Promise((resolve, reject) => {
      settleMic = () => {
        if (settle === "throw") reject(new Error("permission dismissed"));
        else {
          harness.monitor.state = "listening";
          harness.monitor.isLive = () => true;
          resolve();
        }
      };
    });
    const pending = harness.context.beginApplyLoop();
    await flushMicrotasks();
    assert.equal(harness.transport.playing, true);
    const sentinel = () => {};
    harness.context.startGen += 1;
    harness.context.rapidPhase = "idle";
    harness.context.monitor.onFrame = sentinel;
    harness.context.monitor.holdSignal = false;
    harness.context.monitor.recordObservations = true;
    const stopsAtPause = harness.micStops();
    let renderedMic = 0;
    harness.context.renderMic = () => { renderedMic += 1; };
    settleMic();
    await pending;
    assert.equal(harness.context.monitor.holdSignal, false, settle);
    assert.equal(harness.context.monitor.onFrame, sentinel, settle);
    assert.equal(harness.context.monitor.recordObservations, true, settle);
    assert.equal(harness.context.applySpotter, null, settle);
    assert.equal(harness.micStops(), stopsAtPause, settle);
    assert.equal(renderedMic, 0, settle);
  }
});

test("graded listening keeps recording microphone observations", async () => {
  const monitor = new PitchMonitor();
  monitor.recordObservations = false;
  monitor.observations = [{ hz: 110, amp: 0.2, confidence: 0.95 }];
  monitor.isLive = () => false;
  monitor.start = async () => { monitor.state = "listening"; };
  const harness = listeningContext({
    monitor,
    transport: {
      ensure: async () => {},
      prepareBacking: async () => ({ status: "ready" }),
      start: async () => {},
      stop() {},
    },
  });
  await harness.context.beginListening();
  assert.equal(monitor.recordObservations, true);
  monitor.handleFrame({ hz: hzFromMidi(67), amp: 0.2, confidence: 0.95 });
  assert.equal(monitor.observations.length, 2);
});

test("Apply confirmation renders in the grade slot and flashes on each new hit", () => {
  let flashes = 0;
  const main = { textContent: "" };
  const hint = { hidden: false, textContent: "stale" };
  const line = {
    dataset: {},
    attrs: {},
    offsetWidth: 8,
    classList: {
      add(name) { if (name === "grade-flash") flashes += 1; },
      remove() {},
    },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    removeAttribute(name) { delete this.attrs[name]; },
  };
  const context = appContext(["renderCue"], {
    currentCue() { return context.cue; },
    syncGradeSlot: noop,
    renderFailedNote: noop,
    lastRenderedCueSeq: 0,
    cue: null,
    liveGrade: null,
    document: {
      getElementById(id) { return id === "grade-main" ? main : id === "grade-hint" ? hint : null; },
    },
    els: { storageNotice: { textContent: "", hidden: true }, gradeLine: line },
  });
  context.cue = { kind: "check", seq: 1, text: "You got it!", ariaLabel: "You got it!" };
  context.renderCue();
  assert.equal(main.textContent, "You got it!");
  assert.equal(hint.hidden, true);
  assert.equal(line.attrs["aria-label"], "You got it!");
  assert.equal(line.dataset.kind, "check");
  assert.equal(flashes, 1);
  context.renderCue();
  assert.equal(flashes, 1);
  context.cue = { kind: "check", seq: 2, text: "You got it! ×2", ariaLabel: "You got it! 2 times" };
  context.renderCue();
  assert.equal(main.textContent, "You got it! ×2");
  assert.equal(line.attrs["aria-label"], "You got it! 2 times");
  assert.equal(flashes, 2);
  context.cue = { kind: "check" };
  context.renderCue();
  assert.equal(main.textContent, "✓");
  assert.equal(line.attrs["aria-label"], "Pass");
});

test("leaving an Apply session does not grade the open take", () => {
  const context = appContext(["leaveOutcomeFromTake"], {
    session: sessions.createSession({ lessonId: "apply-bb-major-home-learn", startKeyId: "G", keyMode: "one" }),
    monitor: { observations: [{ hz: hzFromMidi(55), amp: 0.4, confidence: 0.95 }] },
    finishCard() { throw new Error("Apply should not grade"); },
  });
  const outcome = context.leaveOutcomeFromTake();
  assert.equal(outcome.graded, false);
  assert.notEqual(outcome.passed, true);
});

test("halt drops the Apply spotter and its timer", () => {
  let cleared = 0;
  const context = appContext(["clearRapidTimers", "halt"], {
    startGen: 2,
    hearDemo: false,
    recordBacking: true,
    timedRunActive: false,
    chartLearnAdvance: null,
    chartLearnStop: () => { throw new Error("halt should clear the stop"); },
    notesRevealed: true,
    notesPeeked: true,
    cue: { kind: "retry", seq: 4 },
    session: { lessonId: "keep-me", screen: "session" },
    finishing: false,
    samplesLoading: false,
    rapidPhase: "listening",
    attempt: { ended: false },
    applySpotter: { hits: 2 },
    attemptTimer: 5,
    feedbackTimer: null,
    debugOn: false,
    takeLog: null,
    playback: { playing: true, paused: false, ended: false },
    audioError: "",
    monitor: {
      onFrame() {},
      holdSignal: true,
      stop() { context.monitor.stopped = true; },
    },
    transport: { stop() { context.transport.stopped = true; } },
    els: {
      storageNotice: { textContent: "", hidden: true },
      celebrate: { hidden: false },
      primary: { disabled: false },
    },
    closeTakeRecorder: noop,
    renderHearIt: noop,
    window: {
      clearInterval() { cleared += 1; },
      clearTimeout() {},
    },
  });
  context.halt();
  assert.equal(context.session.lessonId, "keep-me");
  assert.equal(context.notesRevealed, true);
  assert.equal(context.notesPeeked, true);
  assert.equal(context.cue.kind, "retry");
  assert.equal(context.chartLearnStop, null);
  assert.equal(context.applySpotter, null);
  assert.equal(context.attempt, null);
  assert.equal(context.attemptTimer, null);
  assert.equal(context.recordBacking, false);
  assert.equal(context.rapidPhase, "idle");
  assert.equal(context.transport.stopped, true);
  assert.equal(context.monitor.stopped, true);
  assert.equal(cleared, 1);
});

test("guest persist retries a failed tempo edit on the next save", () => {
  let writes = 0;
  let stored;
  const context = appContext(["persist", "renderStorageNotice"], {
    writeStoredJson(key, value) {
      if (++writes === 1) return false;
      stored = value;
      return true;
    },
  });
  context.prefs.tempo = 112;
  context.persist();
  context.prefs.metronome = true;
  context.persist();
  assert.equal(stored.tempo, 112);
  assert.equal(stored.metronome, true);
});
