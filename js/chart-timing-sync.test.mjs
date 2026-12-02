import test from "node:test";
import assert from "node:assert/strict";
import { chordToneIntervals, chordToneQualityFor, buildChartChordToneModule } from "./chord-tones.js";
import {
  barBeatStart,
  formBarStarts,
  formMeterBeats,
  registerDynamicChart,
  unregisterDynamicChart,
  CHART_MODULES,
  LICKS,
  MODULES,
  PRACTICE_CATALOG,
  applicationById,
  lessonById,
} from "./registry.js";
import {
  chordSymbolName,
  chorusChords,
  formForApplication,
  getKey,
  learnChords,
  melodyMidiForInterval,
  phraseTimeline,
  scheduleChorus,
  voicingMidi,
} from "./music.js";
import { phraseMEI } from "./mei.js";
import { livePlaybackEvents, drumPattern, rootlessShell } from "./sound-band.js";
import { Transport } from "./audio.js";
import { matchChartPracticeChoices } from "./practice-catalog.js";
import { expectedNotesFor } from "./grade.js";
import { createSession, defaultPrefs, lessonSessionPlan, TWELVE_KEY_IDS } from "./session.js";
import { INSTRUMENTS } from "./instruments.js";
import {
  emptyMastery,
  loadMastery,
  mergeMastery,
  normalizeMastery,
  setMasteryAccount,
} from "./medals.js";
import { mergeProgress } from "./cloud-progress.js";

test("bar starts follow each bar's chord durations and 4/4 stays a 4-beat grid", () => {
  const waltz = {
    bars: [
      { chords: [{ durationBeats: 3 }] },
      { chords: [{ durationBeats: 3 }] },
      { chords: [{ durationBeats: 3 }] },
      { chords: [{ durationBeats: 3 }] },
    ],
  };
  assert.equal(formMeterBeats(waltz), 3);
  assert.deepEqual([1, 2, 3, 4].map((bar) => barBeatStart(waltz, bar)), [0, 3, 6, 9]);
  const four = {
    bars: [
      { chords: [{ durationBeats: 4 }] },
      { chords: [{ durationBeats: 2 }, { durationBeats: 2 }] },
    ],
  };
  assert.equal(formMeterBeats(four), 4);
  assert.deepEqual(formBarStarts(four).map((row) => row.start), [0, 4]);
  assert.equal(barBeatStart(four, 8), 28);
  const unspecified = { bars: [{ chords: [{}] }, { beats: 3, chords: [{}] }] };
  assert.deepEqual(formBarStarts(unspecified).map((row) => [row.start, row.beats]), [[0, 4], [4, 3]]);
});

test("altered fifths teach the written fifth, and plain dominants stay natural", () => {
  assert.deepEqual(chordToneIntervals("major7s5"), [0, 4, 8, 11]);
  assert.deepEqual(chordToneIntervals("major7b5"), [0, 4, 6, 11]);
  assert.deepEqual(chordToneIntervals("dominant7s11"), [0, 4, 6, 10]);
  assert.deepEqual(chordToneIntervals("dominant7b13"), [0, 4, 8, 10]);
  assert.deepEqual(chordToneIntervals("dominant7alt"), [0, 4, 8, 10]);
  assert.deepEqual(chordToneIntervals("dominant7s5"), [0, 4, 8, 10]);
  assert.deepEqual(chordToneIntervals("dominant7"), [0, 4, 7, 10]);
  assert.deepEqual(chordToneIntervals("major7"), [0, 4, 7, 11]);
  assert.equal(chordToneQualityFor({ suffix: "^7#5" }), "major7s5");
  assert.equal(chordToneQualityFor({ suffix: "7b5" }), "dominant7s11");
  assert.equal(chordToneQualityFor({ suffix: "7b9b5" }), "dominant7s11");
  assert.equal(chordToneQualityFor({ suffix: "9b5" }), "dominant7s11");
  assert.equal(chordToneQualityFor({ suffix: "7#9b5" }), "dominant7s11");
  assert.equal(chordToneQualityFor({ suffix: "9#11" }), "dominant7s11");
  assert.equal(chordToneQualityFor({ suffix: "13#11" }), "dominant7s11");
  assert.equal(chordToneQualityFor({ suffix: "7b9#11" }), "dominant7s11");
  assert.equal(chordToneQualityFor({ suffix: "7#9#11" }), "dominant7s11");
  assert.equal(chordToneQualityFor({ suffix: "7#9#5" }), "dominant7s5");
  assert.equal(chordToneQualityFor({ suffix: "7b9#5" }), "dominant7s5");
  assert.equal(chordToneQualityFor({ suffix: "9#5" }), "dominant7s5");
  assert.equal(chordToneQualityFor({ suffix: "7b9b13" }), "dominant7s5");
  assert.equal(chordToneQualityFor({ suffix: "+" }), "dominant7s5");
  assert.equal(chordToneQualityFor({ suffix: "13" }), "dominant7");
  assert.equal(chordToneQualityFor({ quality: "major7", suffix: "^7#5" }), "major7");
  assert.equal(chordToneQualityFor({ quality: "nc", durationBeats: 4 }), null);
  assert.equal(chordSymbolName(getKey("C"), 0, "nc", "concert"), "N.C.");
  assert.equal(chordSymbolName(getKey("C"), 0, "major7s5", "concert", "major"), "C△7♯5");
  for (const keyId of TWELVE_KEY_IDS) {
    const root = getKey(keyId).pc;
    for (const [quality, intervals] of [
      ["dominant7s11", [0, 4, 6, 10]],
      ["major7s5", [0, 4, 8, 11]],
    ]) {
      const midis = intervals.map((interval) => melodyMidiForInterval(root, interval, 0, -1));
      assert.deepEqual(midis.map((midi) => (midi - root + 120) % 12), intervals, `${quality} ${keyId}`);
    }
  }
});

test("mergeProgress keeps an unhydrated remote dynamic chart row", () => {
  const remote = [
    { lesson_id: "tones-chart-remote-1-master", kind: "passedKeys", key_id: "C", updated_at: "2026-02-01T00:00:00Z" },
    { lesson_id: "tones-chart-remote-1-master", kind: "passedKeys", key_id: "nope" },
    { lesson_id: "practice-remote-lick", kind: "learnedKeys", key_id: "F" },
    { lesson_id: "not-a-chart-lesson", kind: "passedKeys", key_id: "C" },
  ];
  const merged = mergeProgress(emptyMastery(), remote);
  assert.deepEqual(merged.lessons["tones-chart-remote-1-master"], { passedKeys: ["C"], learnedKeys: [] });
  assert.equal(merged.lessons["tones-chart-remote-1-master"].updated_at, undefined);
  assert.deepEqual(merged.lessons["practice-remote-lick"], { passedKeys: [], learnedKeys: ["F"] });
  assert.equal(merged.lessons["not-a-chart-lesson"], undefined);
  const local = normalizeMastery({ lessons: { "practice-remote-lick": { passedKeys: ["G"], learnedKeys: [] } } });
  const again = mergeProgress(local, [{ lesson_id: "practice-remote-lick", kind: "passedKeys", key_id: "C" }]);
  assert.deepEqual(again.lessons["practice-remote-lick"].passedKeys, ["C", "G"]);
});

test("mergeMastery accepts asymmetric dynamic lessons and the journal recovers them", () => {
  const id = "practice-cmar-minor-home-armageddon";
  const merged = mergeMastery({}, { lessons: { [id]: { passedKeys: ["C"] } } });
  assert.deepEqual(merged.lessons[id].passedKeys, ["C"]);
  const other = "tones-chart-502-blues-0-master";
  const both = mergeMastery(
    { lessons: { [id]: { passedKeys: ["G"], learnedKeys: ["Bb"] } } },
    { lessons: { [other]: { passedKeys: ["Eb"], learnedKeys: [] } } },
  );
  assert.deepEqual(both.lessons[id].passedKeys, ["G"]);
  assert.deepEqual(both.lessons[id].learnedKeys, ["Bb"]);
  assert.deepEqual(both.lessons[other].passedKeys, ["Eb"]);

  const original = globalThis.localStorage;
  const values = new Map();
  const storage = {
    get length() { return values.size; },
    key: (index) => [...values.keys()][index],
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const row = [other, "passedKeys", "Eb"];
  values.set(`duojazz-mastery-v1:dyn-journal:earned:${encodeURIComponent(JSON.stringify(row))}`, JSON.stringify(row));
  globalThis.localStorage = storage;
  try {
    setMasteryAccount("dyn-journal");
    assert.deepEqual(loadMastery().lessons[other].passedKeys, ["Eb"]);
  } finally {
    globalThis.localStorage = original;
    setMasteryAccount(null);
  }
});

test("502 Blues, African Flower, and Armageddon keep real downbeats, fifths, silence, and chord indexes", async () => {
  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  const blues = COMPILED_TUNES.find((tune) => tune.title === "502 Blues");
  const flower = COMPILED_TUNES.find((tune) => tune.title === "African Flower");
  const armageddon = COMPILED_TUNES.find((tune) => tune.title === "Armageddon");
  const blood = COMPILED_TUNES.find((tune) => tune.title === "Blood Count");
  const martha = COMPILED_TUNES.find((tune) => tune.title === "Martha's Prize");
  const armageddonTones = buildChartChordToneModule(armageddon);
  const bar2 = armageddonTones.lessons.find((lesson) => lesson.kind === "master" && lesson.context === "Bar 2 · chord 1");
  assert.equal(bar2.chordIndex, 1);
  assert.equal(armageddonTones.lessons.some((lesson) => lesson.context === "Bar 1" || lesson.context.startsWith("Bar 1 ·")), false);

  const bluesLessonId = "tones-chart-502-blues-0-master";
  const storedRows = [
    { lesson_id: bluesLessonId, kind: "passedKeys", key_id: "C" },
    { lesson_id: bluesLessonId, kind: "learnedKeys", key_id: "F" },
    { lesson_id: bluesLessonId, kind: "passedKeys", key_id: "Eb", updated_at: "2026-02-01T00:00:00Z" },
  ];
  const beforeChart = mergeProgress(emptyMastery(), storedRows);
  assert.deepEqual(beforeChart.lessons[bluesLessonId], { passedKeys: ["C", "Eb"], learnedKeys: ["F"] });
  assert.deepEqual(Object.keys(beforeChart.lessons[bluesLessonId]).sort(), ["learnedKeys", "passedKeys"]);

  const registered = [];
  try {
    for (const chart of [blues, flower, armageddon, blood, martha]) {
      await registerDynamicChart(chart);
      registered.push(chart.id);
    }
    const bluesModule = CHART_MODULES.find((module) => module.id === "chart-502-blues");
    assert.ok(bluesModule.lessons.some((lesson) => lesson.id === bluesLessonId));
    const hydrated = normalizeMastery(beforeChart);
    assert.deepEqual(hydrated.lessons[bluesLessonId], { passedKeys: ["C", "Eb"], learnedKeys: ["F"] });
    assert.deepEqual(Object.keys(hydrated.lessons[bluesLessonId]).sort(), ["learnedKeys", "passedKeys"]);

    const timedId = "tones-chart-502-blues-timed";
    const harmony = learnChords(getKey("A"), "concert", timedId);
    assert.deepEqual(harmony.slice(0, 4).map((chord) => chord.startBeat), [0, 3, 6, 9]);
    const playback = scheduleChorus({
      concertKey: getKey("A"),
      displayMode: "concert",
      includeModel: true,
      includeGuides: false,
      includeClick: true,
      includeCue: false,
      variationId: "original",
      stage: "play",
      applicationId: timedId,
    });
    assert.deepEqual(playback.filter((event) => event.type === "chord").slice(0, 4).map((event) => event.beat), [0, 3, 6, 9]);
    assert.deepEqual(
      playback.filter((event) => event.type === "click" && event.strong && event.beat < 12).map((event) => event.beat),
      [0, 3, 6, 9],
    );
    const timed = createSession({ lessonId: `${timedId}-master`, startKeyId: "A", swing: false });
    const timedNotes = expectedNotesFor(timed);
    const spotStarts = [];
    for (const note of timedNotes) {
      if (spotStarts[note.spotIndex] == null) spotStarts[note.spotIndex] = note.startBeat;
    }
    assert.deepEqual(spotStarts.slice(0, 4), [0, 3, 6, 9]);
    assert.equal(timedNotes.find((note) => note.spotIndex === 1).bar, 2);
    assert.equal(timedNotes.find((note) => note.spotIndex === 3).bar, 4);

    const placed = PRACTICE_CATALOG.applications.filter((app) => app.id.includes("502-blues") && app.spots?.some((spot) => spot.bar > 1));
    assert.ok(placed.length > 0, "502 Blues should place a lick after bar 1");
    const placedApp = placed[0];
    const spotIndex = placedApp.spots.findIndex((spot) => spot.bar > 1);
    const spot = placedApp.spots[spotIndex];
    const first = phraseTimeline(placedApp.id).find((item) => item.spotIndex === spotIndex);
    const origin = (spot.bar - 1) * 3 + (spot.beatOffset ?? 0) - (spot.pickupBeats || 0);
    assert.equal(first.beat, origin);
    assert.notEqual(origin, (spot.bar - 1) * 4 + (spot.beatOffset ?? 0) - (spot.pickupBeats || 0));

    const sharpLesson = bluesModule.lessons.find((lesson) => lesson.kind === "master" && lesson.context === "Bar 15");
    assert.equal(sharpLesson.chordQuality, "major7s5");
    for (const instrument of INSTRUMENTS) {
      const plan = lessonSessionPlan(sharpLesson.id, defaultPrefs());
      const session = createSession({ lessonId: sharpLesson.id, ...plan, instrumentId: instrument.id, swing: false });
      const root = getKey(plan.startKeyId).pc;
      assert.deepEqual(
        expectedNotesFor(session).map((note) => (note.midi - root + 120) % 12),
        [0, 4, 8, 11],
        instrument.id,
      );
    }
    const sharpChord = chorusChords(getKey("A"), "concert", timedId).find((chord) => chord.quality === "major7s5");
    const sharpEvent = playback.find((event) => event.type === "chord" && event.beat === sharpChord.startBeat);
    assert.deepEqual(sharpEvent.midis.map((midi) => (midi - sharpChord.concertRootPc + 120) % 12), [0, 4, 8, 11]);

    const flowerModule = CHART_MODULES.find((module) => module.id === "chart-african-flower");
    const flatLesson = flowerModule.lessons.find((lesson) => lesson.kind === "master" && lesson.context === "Bar 38");
    assert.equal(flatLesson.chordQuality, "dominant7s11");
    for (const instrument of INSTRUMENTS) {
      const plan = lessonSessionPlan(flatLesson.id, defaultPrefs());
      const session = createSession({ lessonId: flatLesson.id, ...plan, instrumentId: instrument.id, swing: false });
      const root = getKey(plan.startKeyId).pc;
      assert.deepEqual(
        expectedNotesFor(session).map((note) => (note.midi - root + 120) % 12),
        [0, 4, 6, 10],
        instrument.id,
      );
    }

    const practiceId = "practice-cmar-minor-home-armageddon";
    const practice = applicationById(practiceId);
    assert.equal(practice.id, practiceId);
    const practiceForm = chorusChords(getKey("Bb"), "concert", practiceId);
    assert.equal(practiceForm[0].name, "N.C.");
    assert.equal(practiceForm[0].quality, "nc");
    assert.equal(practiceForm[0].nc, true);
    assert.equal(practiceForm[0].durationBeats, 4);
    const thirteen = applicationById(practiceId);
    const sourceFormBars = thirteen && PRACTICE_CATALOG.forms[thirteen.formId].bars;
    const held = sourceFormBars.flatMap((bar) => bar.chords).find((chord) => chord.suffix === "13");
    assert.equal(held.quality, "dominant7");
    assert.equal(held.usesFlats, true);
    assert.equal(held.durationBeats, 4);
    const backing = scheduleChorus({
      concertKey: getKey("Bb"),
      displayMode: "concert",
      includeModel: false,
      includeGuides: true,
      includeClick: false,
      includeCue: false,
      variationId: "skip",
      stage: "integrate",
      applicationId: practiceId,
    });
    const duringSilence = backing.filter((event) => (
      (event.type === "chord" || event.type === "bass" || event.type === "guide") && event.beat >= 0 && event.beat < 4
    ));
    assert.equal(duringSilence.length, 0);
    assert.ok(backing.some((event) => event.type === "chord" && event.beat >= 4));
    const sampled = livePlaybackEvents({
      concertKey: getKey("Bb"),
      displayMode: "concert",
      includeModel: false,
      includeGuides: false,
      includeClick: false,
      includeCue: false,
      variationId: "skip",
      stage: "integrate",
      applicationId: practiceId,
      tempo: 140,
    }, { sampled: true });
    const sampledDuringSilence = sampled.filter((event) => (
      (event.type === "piano" || event.type === "bass") && event.beat >= 0 && event.beat < 3.95
    ));
    assert.equal(sampledDuringSilence.length, 0);

    const bluesPlayback = livePlaybackEvents({
      concertKey: getKey("A"),
      displayMode: "concert",
      includeModel: false,
      includeGuides: false,
      includeClick: false,
      includeCue: false,
      variationId: "skip",
      stage: "play",
      applicationId: timedId,
      tempo: 140,
    }, { sampled: true });
    const sharpPiano = bluesPlayback.filter((event) => (
      event.type === "piano" && Math.abs((event.chordStartBeat ?? event.beat) - sharpChord.startBeat) < 1e-6
    ));
    assert.ok(sharpPiano.length > 0);
    for (const event of sharpPiano) {
      const pcs = new Set(event.midis.map((midi) => (midi - sharpChord.concertRootPc + 120) % 12));
      assert.equal(pcs.has(11), true, [...pcs].join(","));
      assert.equal(pcs.has(8), true, [...pcs].join(","));
      assert.equal(pcs.has(10), false, [...pcs].join(","));
      assert.equal(pcs.has(7), false, [...pcs].join(","));
    }
    for (const root of [0, 4, 11]) {
      for (const [quality, required, forbidden] of [
        ["major7s5", [4, 8, 11], [7, 10]],
        ["minors5", [3, 8], [7]],
        ["diminishedmaj7", [3, 6, 11], [9]],
      ]) {
        const pcs = new Set(rootlessShell(root, quality).map((midi) => (midi - root + 120) % 12));
        for (const interval of required) assert.equal(pcs.has(interval), true, `${quality} ${root} ${[...pcs]}`);
        for (const interval of forbidden) assert.equal(pcs.has(interval), false, `${quality} ${root} ${[...pcs]}`);
      }
    }

    assert.equal(formMeterBeats(formForApplication(timedId)), 3);
    const waltz = drumPattern(60, { seed: 3, beatsPerBar: 3 });
    const accentBeats = waltz
      .filter((event) => event.drum === "ride" && event.velocity === 0.52)
      .map((event) => event.beat);
    assert.deepEqual(accentBeats.slice(0, 8), [0, 3, 6, 9, 12, 15, 18, 21]);
    assert.equal(accentBeats.includes(4), false);
    const waltzHats = waltz.filter((event) => event.drum === "hat").map((event) => event.beat);
    assert.ok(waltzHats.every((beat) => beat % 3 === 1 || beat % 3 === 2));
    assert.equal(waltzHats.includes(2), true);
    assert.equal(waltzHats.includes(4), true);
    assert.equal(waltzHats.includes(3), false);
    const fourHats = drumPattern(16, { seed: 3 }).filter((event) => event.drum === "hat");
    assert.ok(fourHats.every((event) => Math.floor(event.beat) % 4 === 1 || Math.floor(event.beat) % 4 === 3));
    const onGrid = (beat) => {
      const nearest = Math.round(beat);
      return Math.abs(beat - nearest) <= 0.08 ? nearest : null;
    };
    const liveHats = bluesPlayback
      .filter((event) => event.type === "drum" && event.drum === "hat")
      .map((event) => onGrid(event.beat))
      .filter((beat) => beat != null);
    assert.equal(liveHats.includes(2), true);
    assert.equal(liveHats.includes(4), true);
    assert.equal(liveHats.includes(3), false);
    const transport = new Transport();
    transport.chorusLengthBeats = 60;
    transport.lastConfig = { applicationId: timedId };
    transport.pausedBeats = 3;
    assert.equal(transport.snapshot().bar, 2);
    assert.equal(transport.snapshot().beatInBar, 1);
    transport.pausedBeats = 4;
    assert.equal(transport.snapshot().bar, 2);
    assert.equal(transport.snapshot().beatInBar, 2);
    transport.lastConfig = null;
    transport.beatsPerBar = 0;
    transport.chorusLengthBeats = 32;
    transport.pausedBeats = 4;
    assert.equal(transport.snapshot().bar, 2);
    assert.equal(transport.snapshot().beatInBar, 1);

    function gradedPcs(lesson, keyId, instrumentId) {
      const session = createSession({
        lessonId: lesson.id,
        startKeyId: keyId,
        instrumentId,
        swing: false,
        keyMode: "one",
      });
      const root = getKey(keyId).pc;
      return expectedNotesFor(session).map((note) => (note.midi - root + 120) % 12);
    }
    const bloodLesson = CHART_MODULES.find((module) => module.id === `chart-${blood.id}`)
      .lessons.find((lesson) => lesson.kind === "master" && lesson.chordQuality === "minors5");
    const marthaLesson = CHART_MODULES.find((module) => module.id === `chart-${martha.id}`)
      .lessons.find((lesson) => lesson.kind === "master" && lesson.chordQuality === "diminishedmaj7");
    assert.equal(bloodLesson.chordQuality, "minors5");
    assert.equal(marthaLesson.chordQuality, "diminishedmaj7");
    assert.equal(chordToneQualityFor({ suffix: "-#5" }), "minors5");
    assert.equal(chordToneQualityFor({ suffix: "o^7" }), "diminishedmaj7");
    assert.equal(chordToneQualityFor({ suffix: "o7" }), "diminished7");
    assert.deepEqual(chordToneIntervals("minors5"), [0, 3, 8, 12]);
    assert.deepEqual(chordToneIntervals("diminishedmaj7"), [0, 3, 6, 11]);
    assert.equal(chordSymbolName(getKey("C"), 0, "minors5", "concert", "major"), "C−♯5");
    assert.equal(chordSymbolName(getKey("C"), 0, "diminishedmaj7", "concert", "major"), "C°△7");
    assert.deepEqual(voicingMidi(0, "minors5").map((midi) => midi % 12), [0, 3, 8]);
    assert.deepEqual(voicingMidi(0, "diminishedmaj7").map((midi) => midi % 12), [0, 3, 6, 11]);
    assert.match(phraseMEI(getKey("C"), "concert", bloodLesson.applicationId, "treble"), /-#5/);
    assert.match(phraseMEI(getKey("C"), "concert", marthaLesson.applicationId, "treble"), /oM7/);
    for (const keyId of TWELVE_KEY_IDS) {
      for (const instrument of INSTRUMENTS) {
        assert.deepEqual(gradedPcs(bloodLesson, keyId, instrument.id), [0, 3, 8, 0], `${keyId} ${instrument.id}`);
        assert.deepEqual(gradedPcs(marthaLesson, keyId, instrument.id), [0, 3, 6, 11], `${keyId} ${instrument.id}`);
      }
    }

    // Sampled walking bass uses the chord quality's altered fifth on Dm#5 in Blood Count.
    const bloodTimedId = `tones-chart-${blood.id}-timed`;
    const bloodChords = chorusChords(getKey(blood.key), "concert", bloodTimedId);
    const bloodSharp5 = bloodChords.find((chord) => chord.quality === "minors5");
    assert.ok(bloodSharp5);
    const bloodPlayback = livePlaybackEvents({
      concertKey: getKey(blood.key),
      displayMode: "concert",
      includeModel: false,
      includeGuides: false,
      includeClick: false,
      includeCue: false,
      variationId: "skip",
      stage: "play",
      applicationId: bloodTimedId,
      tempo: 100,
    }, { sampled: true });
    const bassOnBeat2 = bloodPlayback.find((event) => event.type === "bass" && Math.abs(event.beat - (bloodSharp5.startBeat + 1)) < 0.08);
    assert.ok(bassOnBeat2);
    assert.equal((bassOnBeat2.midi - bloodSharp5.concertRootPc + 120) % 12, 8);

    // Mixed-meter Transport.snapshot() uses actual formBarStarts (The Bat: beat 15 starts bar 5).
    const bat = COMPILED_TUNES.find((tune) => tune.title === "The Bat");
    await registerDynamicChart(bat);
    registered.push(bat.id);
    const batChoice = PRACTICE_CATALOG.groups
      .flatMap((group) => group.choices)
      .find((choice) => choice.chartId === bat.id);
    assert.ok(batChoice);
    const batAppId = lessonById(batChoice.lessonId).applicationId;
    const batStarts = formBarStarts(formForApplication(batAppId));
    const bar5Start = batStarts[4].start;
    const batTransport = new Transport();
    batTransport.chorusLengthBeats = batStarts.at(-1).start + batStarts.at(-1).beats;
    batTransport.assignMeter({ applicationId: batAppId });
    batTransport.pausedBeats = bar5Start;
    assert.equal(batTransport.snapshot().bar, 5);
    assert.equal(batTransport.snapshot().beatInBar, 1);
  } finally {
    for (const id of registered) unregisterDynamicChart(id);
  }
});

test("dynamic practice and chord-tone lesson ids stay within 100 characters", async () => {
  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  assert.equal(COMPILED_TUNES.length, 1460);
  function fnv1aHex(value) {
    let hash = 0x811c9dc5;
    const text = String(value);
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }
  const expectedId = (rawId) => (rawId.length <= 100 ? rawId : `${rawId.slice(0, 91)}-${fnv1aHex(rawId)}`);
  const seen = new Set();
  let lovelyCompacted = false;
  let armageddonKept = false;
  for (const chart of COMPILED_TUNES) {
    const tones = buildChartChordToneModule(chart);
    const practice = await matchChartPracticeChoices(chart, {
      groups: PRACTICE_CATALOG.groups,
      licks: LICKS,
      modules: MODULES,
    });
    for (const group of PRACTICE_CATALOG.groups) {
      const definitionId = group.definitionId ?? group.id.slice(String(group.moduleId).length + 1);
      group.variants.forEach((variant, index) => {
        const rawId = `practice-${group.moduleId}-${definitionId}-${chart.id}${index ? `--${variant.id}` : ""}`;
        const lesson = practice.lessons.find((item) => item.id === expectedId(rawId));
        if (!lesson) return;
        assert.equal(lesson.id, expectedId(rawId));
        if (rawId.length > 100) {
          assert.equal(lesson.id.length, 100);
          assert.notEqual(lesson.id, rawId);
          if (chart.title.startsWith("Isn't This A Lovely Day")) lovelyCompacted = true;
        }
      });
    }
    if (chart.id === "armageddon") {
      const home = practice.lessons.find((lesson) => lesson.id === "practice-cmar-minor-home-armageddon");
      armageddonKept = Boolean(home);
    }
    for (const lesson of [...tones.lessons, ...practice.lessons]) {
      assert.ok(lesson.id.length >= 1 && lesson.id.length <= 100, `${lesson.id.length} ${lesson.id}`);
      assert.equal(seen.has(lesson.id), false, lesson.id);
      seen.add(lesson.id);
    }
  }
  assert.equal(lovelyCompacted, true);
  assert.equal(armageddonKept, true);
});
