import test from "node:test";
import assert from "node:assert/strict";
import { SCALE_TYPES } from "./scales.js";
import { CHORD_QUALITIES } from "./chord-tones.js";
import { LICKS, MODULES, LESSONS, PRACTICE_CATALOG } from "./registry.js";
import {
  TWELVE_KEY_IDS,
  createSession,
  defaultPrefs,
  demoAudioConfig,
  homeNextModule,
  lessonSessionPlan,
  recommendedLessonId,
  sessionScreenTitle,
  wrapupCopy,
  wrapupNextLesson,
} from "./session.js";
import { expectedNotesFor } from "./grade.js";
import { emptyMastery, moduleMastery, normalizeMastery, recordQuizPass, lessonPassedKeys } from "./medals.js";
import { chordSymbolName, displayKey, getKey, phraseNotes, scheduleChorus, voicingMidi } from "./music.js";
import { phraseMEI } from "./mei.js";
import { INSTRUMENTS } from "./instruments.js";

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const GLYPH = { [-2]: "𝄫", [-1]: "♭", 0: "", 1: "♯", 2: "𝄪" };

function spelledDegree(tonicLetter, tonicPc, interval, step) {
  const letter = LETTERS[(LETTERS.indexOf(tonicLetter) + step) % 7];
  const pc = ((tonicPc + interval) % 12 + 12) % 12;
  const acc = ((pc - NATURAL[letter] + 18) % 12) - 6;
  return { letter, acc, name: `${letter}${GLYPH[acc] ?? "?"}` };
}

function asciiChord(name) {
  return name.replaceAll("♭", "b").replaceAll("♯", "#").replaceAll("△", "M").replaceAll("−", "-").replaceAll("ø", "h");
}

test("Scales opens first, stays ahead of Chord Tones, and leaves lick progress ids alone", () => {
  assert.equal(MODULES[0].id, "scales");
  assert.equal(MODULES[0].name, "Scales");
  assert.equal(MODULES[0].foundation, true);
  assert.equal(MODULES[1].id, "chord-tones");
  assert.equal(MODULES[1].foundation, true);
  assert.equal(MODULES[1].number, 2);
  assert.equal(MODULES[2].id, "cmar");
  assert.equal(MODULES[2].number, 3);
  assert.deepEqual(MODULES[0].pathSections.map((section) => section.title), SCALE_TYPES.map((scale) => scale.title));
  assert.equal(MODULES[0].lessons.length, 8);
  assert.equal(LICKS.some((lick) => lick.id.startsWith("scale-")), false);
  assert.equal(PRACTICE_CATALOG.groups.some((group) => group.moduleId === "scales" || group.moduleId === "chord-tones"), false);
  assert.equal(recommendedLessonId({}), "scales-major-learn");
  assert.equal(homeNextModule(MODULES[0]).id, "chord-tones");

  for (const [index, scale] of SCALE_TYPES.entries()) {
    for (const [offset, kind] of ["learn", "master"].entries()) {
      const lesson = MODULES[0].lessons[index * 2 + offset];
      assert.equal(lesson.id, `scales-${scale.id}-${kind}`);
      assert.equal(lesson.kind, kind);
      assert.equal(lesson.scaleId, scale.id);
      assert.equal(lesson.chartId, undefined);
      assert.equal(lesson.kind === "integrate", false);
      const prefs = { ...defaultPrefs(), startKeyId: "D" };
      const plan = lessonSessionPlan(lesson.id, prefs);
      assert.equal(plan.startKeyId, "D");
      assert.equal(plan.majorKeyId, null);
      assert.equal(createSession({ lessonId: lesson.id, ...plan }).keyQueue[0], "D");
      const subset = lessonSessionPlan(lesson.id, { ...prefs, allKeys: false, selectedKeyIds: ["D", "G", "C"] });
      assert.deepEqual(createSession({ lessonId: lesson.id, ...subset }).keyQueue, ["D", "G", "C"]);
    }
  }

  for (const quality of CHORD_QUALITIES) {
    assert.ok(LESSONS.some((lesson) => lesson.id === `tones-${quality.id}-learn`));
    assert.ok(LESSONS.some((lesson) => lesson.id === `tones-${quality.id}-master`));
  }
  assert.ok(LESSONS.some((lesson) => lesson.id === "master-lick"));
  assert.ok(LESSONS.every((lesson) => lesson.id.length <= 100));

  const saved = normalizeMastery({
    schema: 2,
    lessons: { "master-lick": { passedKeys: ["G"], learnedKeys: ["C"] } },
    modules: { cmar: { masteredKeys: ["G"], medal: "bronze" } },
  });
  assert.deepEqual(lessonPassedKeys(saved, "master-lick"), ["G"]);
  assert.equal(moduleMastery(saved, "cmar").medal, "bronze");
  assert.deepEqual(moduleMastery(saved, "scales").masteredKeys, []);
  assert.deepEqual(moduleMastery(saved, "chord-tones").masteredKeys, []);

  let mastery = emptyMastery();
  for (const [index, scale] of SCALE_TYPES.entries()) {
    mastery = recordQuizPass(mastery, `scales-${scale.id}-master`, "C");
    assert.equal(moduleMastery(mastery, "scales").masteredKeys.length, index === 3 ? 1 : 0);
    assert.equal(moduleMastery(mastery, "chord-tones").masteredKeys.length, 0);
  }

  const next = wrapupNextLesson(createSession({ lessonId: "scales-melodic-minor-master" }), {
    rotationLickIds: ["scales", "chord-tones", "cmar"],
  });
  assert.equal(next.lessonId, "tones-major7-learn");
  assert.equal(next.label, "Next lesson · Chord Tones");
  const copy = wrapupCopy({
    ...createSession({ lessonId: "scales-melodic-minor-learn", keyMode: "fourths", startKeyId: "C", keyIds: ["C", "F"] }),
    screen: "wrapup",
    keyMarks: ["passed", "failed"],
  });
  assert.equal(copy.detail, "Scales · Melodic minor");
  assert.equal(copy.kicker, "Learn");
  assert.equal(copy.missed[0].label, "F melodic minor");
  assert.equal(sessionScreenTitle(createSession({ lessonId: "scales-major-learn", startKeyId: "Bb", instrumentId: "trumpet" })), "C major");
  assert.equal(sessionScreenTitle(createSession({ lessonId: "scales-harmonic-minor-learn", startKeyId: "C", instrumentId: "piano" })), "C harmonic minor");
});

test("scale spelling, notation, demo, and graded pitches agree in every key and written instrument", () => {
  assert.deepEqual(
    phraseNotes(getKey("C"), "concert", "scale-melodic-minor").map((note) => note.concertName.replace(/\d+$/, "")),
    ["C", "D", "E♭", "F", "G", "A", "B", "C"],
  );
  for (const scale of SCALE_TYPES) {
    const lessonId = `scales-${scale.id}-learn`;
    const applicationId = `scale-${scale.id}`;
    for (const keyId of TWELVE_KEY_IDS) {
      for (const instrument of INSTRUMENTS) {
        const written = displayKey(getKey(keyId), instrument.id, scale.keyQuality);
        const expected = scale.intervals.map((interval, step) => spelledDegree(written.name[0], written.pc, interval, step));
        assert.ok(expected.every((note) => Math.abs(note.acc) <= 2), `${scale.id} ${keyId} ${instrument.id}`);
        const session = createSession({ lessonId, startKeyId: keyId, instrumentId: instrument.id });
        const notes = phraseNotes(getKey(keyId), session.displayMode, applicationId);
        assert.equal(notes.length, 8, `${scale.id} ${keyId} ${instrument.id}`);
        assert.deepEqual(notes.map((note) => note.beats), [1, 1, 1, 1, 1, 1, 1, 1]);
        assert.deepEqual(notes.map((note) => note.startBeat), [0, 1, 2, 3, 4, 5, 6, 7]);
        assert.deepEqual(notes.map((note) => note.shownName.replace(/\d+$/, "")), expected.map((note) => note.name));
        assert.deepEqual(expected.map((note) => note.letter), expected.map((_, step) => LETTERS[(LETTERS.indexOf(written.name[0]) + step) % 7]));
        const firstOctave = Number(notes[0].shownName.match(/(\d+)$/)[1]);
        const lastOctave = Number(notes.at(-1).shownName.match(/(\d+)$/)[1]);
        assert.equal(lastOctave, firstOctave + 1);
        assert.equal(notes.at(-1).concertMidi - notes[0].concertMidi, 12);
        const mei = phraseMEI(getKey(keyId), session.displayMode, applicationId, session.clef);
        const letters = [...mei.matchAll(/\bpname="([a-g])"/g)].map((match) => match[1].toUpperCase());
        assert.deepEqual(letters, expected.map((note) => note.letter));
        const harms = [...mei.matchAll(/<harm\b[^>]*>([\s\S]*?)<\/harm>/g)].map((match) => match[1].replace(/<[^>]+>/g, ""));
        const symbol = asciiChord(chordSymbolName(getKey(keyId), 0, scale.backing, session.displayMode, scale.keyQuality));
        assert.deepEqual(harms, [symbol, symbol]);
        const graded = expectedNotesFor(session).map((note) => note.midi);
        const events = scheduleChorus(demoAudioConfig(session));
        assert.deepEqual(events.filter((event) => event.type === "melody").map((event) => event.midi), graded);
        assert.deepEqual(graded.map((midi) => midi - graded[0]), scale.intervals);
        const backing = events.filter((event) => event.type === "chord");
        assert.equal(backing.length, 2);
        assert.deepEqual(backing.map((event) => event.beat), [0, 4]);
        assert.deepEqual(backing.map((event) => event.durationBeats), [4, 4]);
        assert.deepEqual(backing[0].midis, voicingMidi(getKey(keyId).pc, scale.backing));
        assert.deepEqual(backing[1].midis, backing[0].midis);
        const scalePcs = new Set(scale.intervals.map((interval) => interval % 12));
        assert.ok(backing[0].midis.every((midi) => scalePcs.has((midi - getKey(keyId).pc + 120) % 12)));
      }
    }
  }
});
