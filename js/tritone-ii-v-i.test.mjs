import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRACTICE_CATALOG, applicationById, formById, registerDynamicChart, spotsFor, unregisterDynamicChart } from "./registry.js";
import { chorusChords, getKey, learnChords, phraseABC, phraseNotes, phraseTimeline, scheduleChorus } from "./music.js";
import { phraseMEI } from "./mei.js";
import { TWELVE_KEY_IDS, createSession, demoAudioConfig, isPracticeLesson, jumpToCard, recordBackingConfig } from "./session.js";
import { expectedNotesFor, gradeSession, hzFromMidi, synthTrack } from "./grade.js";
import { octaveModeForLesson, runFollower } from "./follow.js";
import { livePlaybackEvents } from "./sound-band.js";
import { matchApplication } from "./practice-catalog.js";

const source = JSON.parse(readFileSync(new URL("../references/lick-drafts/tritone-ii-v-i.json", import.meta.url)));
const applicationId = "tritone-ii-v-i-learn";
const key = getKey("B");

test("Tritone ii–V–I preserves the screenshot reading with two ties and a half rest", () => {
  const notes = phraseNotes(key, "piano", applicationId, 1);
  assert.deepEqual(notes.map(n => n.shownName), source.pitches);
  assert.deepEqual(notes.map(n => n.startBeat), source.startBeats);
  assert.deepEqual(notes.map(n => n.beats), source.durationBeats);
  const rest = phraseTimeline(applicationId).at(-1);
  assert.deepEqual([rest.type, rest.beat, rest.beats], ["rest", 10, source.endRestBeats]);
  assert.deepEqual(learnChords(key, "piano", applicationId).map(c => c.name), ["C♯m7", "C7", "Bmaj7"]);
  const abc = phraseABC(key, "piano", applicationId, "treble", 1);
  assert.match(abc, /b2 ge ce gb-\s+\| .*b2 =ge =ce ga-\s+\| .*a4 z4/);
  const mei = phraseMEI(key, "piano", applicationId, "treble", 1);
  assert.deepEqual([...mei.matchAll(/pname="(.)" oct="5" dur="(\d)" tie="(.)"/g)].map(m => m.slice(1)),
    [["b", "8", "i"], ["b", "4", "t"], ["a", "8", "i"], ["a", "2", "t"]]);
  assert.match(mei, /<rest dur="2"/);
});

test("Learn and Integrate spell the tritone substitute as ♭II7", () => {
  const group = PRACTICE_CATALOG.groups.find(g => g.moduleId === source.id);
  for (const id of [applicationId, group.exampleLessonId]) {
    for (const [tonic, name] of Object.entries({ C: "D♭7", D: "E♭7", G: "A♭7", A: "B♭7" })) {
      assert.equal(chorusChords(getKey(tonic), "piano", id)[1].name, name);
    }
  }
});

test("Tritone ii–V–I schedules 13 attacks in every key with independent lead register", () => {
  for (const keyId of TWELVE_KEY_IDS) for (const displayMode of ["trombone", "trumpet"]) {
    const concertKey = getKey(keyId);
    const notes = phraseNotes(concertKey, displayMode, applicationId);
    assert.deepEqual(notes.map(n => n.concertMidi - notes[0].concertMidi), [0, -3, -7, -10, -7, -3, 0, -4, -7, -11, -7, -4, -1]);
    assert.ok(notes.every(n => n.shownMidi - n.concertMidi === (displayMode === "trumpet" ? 2 : 0)));
    const config = { concertKey, displayMode, applicationId, stage: "learn", includeModel: true };
    const events = scheduleChorus(config);
    const model = events.filter(e => e.type === "melody");
    assert.deepEqual(model.map(e => e.midi), notes.map(n => n.concertMidi));
    assert.deepEqual(model.map(e => e.beat), source.startBeats);
    assert.deepEqual(model.map(e => e.durationBeats), source.durationBeats);
    const shifted = scheduleChorus({ ...config, melodyRegister: 1 });
    assert.deepEqual(shifted.filter(e => e.type === "melody").map(e => e.midi), model.map(e => e.midi + 12));
    assert.deepEqual(shifted.filter(e => e.type !== "melody"), events.filter(e => e.type !== "melody"));
  }
});

test("Tritone Learn and Master grade the held A♯ without a second attack", () => {
  for (const kind of ["learn", "master"]) {
    const session = jumpToCard(createSession({ lessonId: source.id + "-" + kind, startKeyId: "B", swing: false }), "play");
    const notes = expectedNotesFor(session);
    assert.equal(notes.length, 13);
    assert.equal(demoAudioConfig(session).lengthBeats, 12);
    assert.equal(gradeSession(session, synthTrack(notes)).passed, true);
    const follow = played => runFollower(notes.map(n => n.midi), played.flatMap((n, i) =>
      Array.from({ length: 9 }, (_, j) => ({ t: i * 250 + j * 20, hz: hzFromMidi(n.midi), amp: .3 }))),
    0, { octaveMode: octaveModeForLesson(kind, false) });
    assert.equal(follow(notes).passed, true);
    assert.equal(follow([...notes.slice(0, -1), { midi: notes.at(-1).midi + 1 }]).reason, "wrong");
  }
});

test("Tritone integration requires the complete sounding cadence and only models the demo", () => {
  const group = PRACTICE_CATALOG.groups.find(g => g.moduleId === source.id);
  const lessonId = group.exampleLessonId;
  const form = formById(applicationById(lessonId).formId);
  assert.equal(form.title, "Tritone substitution cadence");
  assert.match(form.source, /@_mariovenneri/);
  const chords = form.bars.slice(0, 3).map(b => b.chords[0]);
  assert.deepEqual(chords.map(c => [c.intervalFromTonic, c.quality]), [[2, "minor7"], [1, "dominant7"], [0, "major7"]]);
  const [ii, sub, tonic] = chords;
  const matches = (...changes) => matchApplication({ bars: changes.map(c => ({ chords: [c] })) }, group.variants[0]).length;
  assert.equal(matches(ii, sub, tonic), 1);
  assert.equal(matches(ii, { ...sub, intervalFromTonic: 7 }, tonic), 0);
  assert.equal(matches(ii, { ...sub, quality: "dominant7sus" }, tonic), 0);
  assert.equal(matches(ii, sub, { ...tonic, quality: "major6" }), 0);
  assert.equal(matches(ii, sub), 0);
  assert.equal(matches(ii, sub, { ...tonic, durationBeats: 1 }, ii), 0);
  assert.equal(matches(ii, sub, { ...tonic, durationBeats: 2 }, ii), 1);
  assert.equal(isPracticeLesson(lessonId), true);
  const session = createSession({ lessonId, swing: false });
  const model = livePlaybackEvents(demoAudioConfig(session)).filter(e => e.type === "melody");
  assert.deepEqual(model.map(e => e.beat), source.startBeats);
  assert.ok(livePlaybackEvents(recordBackingConfig(session)).every(e => e.type !== "melody"));
});

test("Sound Lee places both tritone cadences and keeps the backing loop ungraded", async () => {
  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  const chart = COMPILED_TUNES.find(tune => tune.id === "sound-lee");
  try {
    await registerDynamicChart(chart);
    const group = PRACTICE_CATALOG.groups.find(g => g.moduleId === source.id);
    const { lessonId } = group.choices.find(choice => choice.chartId === chart.id);
    assert.deepEqual(spotsFor(lessonId).map(s => s.bar), [3, 11]);
    assert.equal(isPracticeLesson(lessonId), true);
    const session = createSession({ lessonId, swing: false });
    const model = livePlaybackEvents(demoAudioConfig(session)).filter(e => e.type === "melody");
    assert.deepEqual(model.map(e => e.beat), [8, 40].flatMap(start => source.startBeats.map(b => start + b)));
    assert.ok(livePlaybackEvents(recordBackingConfig(session)).every(e => e.type !== "melody"));
  } finally {
    unregisterDynamicChart(chart.id);
  }
});
