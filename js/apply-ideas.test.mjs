import test from "node:test";
import assert from "node:assert/strict";
import { formatSessionApplicationLabel } from "./application-harmony.js";
import { expectedNotesFor } from "./grade.js";
import { variantSoundEnd } from "./practice-catalog.js";
import { compactChordSymbol } from "./engrave.js";
import { phraseMEI } from "./mei.js";
import {
  compactMastery,
  emptyMastery,
  isKeyMastered,
  moduleMastery,
  normalizeMastery,
  recordQuizPass,
} from "./medals.js";
import {
  getKey,
  learnChords,
  phraseNotes,
} from "./music.js";
import {
  LESSONS,
  MODULES,
  PRACTICE_CATALOG,
  applicationById,
  formById,
  lessonById,
  lickById,
  moduleById,
} from "./registry.js";
import { afterPass } from "./rapid.js";
import { livePlaybackEvents } from "./sound-band.js";
import {
  advanceKey,
  createSession,
  defaultPrefs,
  demoAudioConfig,
  isCyclingLesson,
  keyCycleStates,
  keyOrdinal,
  lessonSessionPlan,
  repeatKey,
  resolveLickKeyId,
  sessionScreenTitle,
  sessionShowsCycle,
  skipCard,
  wrapupCopy,
  wrapupNextLesson,
  TWELVE_KEY_IDS,
} from "./session.js";

const NATURAL = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const ACCID = { n: 0, s: 1, f: -1, ss: 2, ff: -2 };

function stripTags(xml) {
  return String(xml).replace(/<[^>]+>/g, "");
}

function harms(mei) {
  return [...String(mei).matchAll(/<harm\b[^>]*>([\s\S]*?)<\/harm>/g)].map((match) => stripTags(match[1]).trim());
}

function dirs(mei) {
  return [...String(mei).matchAll(/<dir\b[^>]*>([\s\S]*?)<\/dir>/g)].map((match) => stripTags(match[1]).trim());
}

function signatureAccidentals(mei) {
  const raw = String(mei).match(/keysig="([^"]+)"/)?.[1] ?? "0";
  const map = { c: 0, d: 0, e: 0, f: 0, g: 0, a: 0, b: 0 };
  const match = raw.match(/^(\d+)([sf])$/);
  if (!match) return map;
  const count = Number(match[1]);
  const sharp = match[2] === "s";
  const order = sharp ? ["f", "c", "g", "d", "a", "e", "b"] : ["b", "e", "a", "d", "g", "c", "f"];
  for (let index = 0; index < count && index < order.length; index += 1) map[order[index]] = sharp ? 1 : -1;
  return map;
}

/** Attack MIDI of each engraved note. Tied continuations are the same pitch, not a new one. */
function engravedAttackMidis(mei) {
  const sig = signatureAccidentals(mei);
  const midis = [];
  for (const measure of String(mei).matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/g)) {
    const state = new Map();
    for (const note of measure[1].matchAll(/<note\b([^>]*?)(?:\/>|>([\s\S]*?)<\/note>)/g)) {
      const attrs = note[1];
      if (/\btype="slash"/.test(attrs)) continue;
      if (/\btie="(?:m|t)"/.test(attrs)) continue;
      const pname = attrs.match(/\bpname="([a-g])"/)?.[1];
      const oct = attrs.match(/\boct="(-?\d+)"/)?.[1];
      if (!pname || oct == null) continue;
      const accid = attrs.match(/\baccid="(ss|ff|s|f|n)"/)?.[1];
      const naturalMidi = (Number(oct) + 1) * 12 + NATURAL[pname];
      const acc = accid != null ? ACCID[accid] : (state.get(naturalMidi) ?? sig[pname]);
      if (accid != null) state.set(naturalMidi, acc);
      midis.push(naturalMidi + acc);
    }
  }
  return midis;
}

function groupsFor(moduleId) {
  return PRACTICE_CATALOG.groups.filter((group) => group.moduleId === moduleId);
}

function openApply(moduleId, keyId = null) {
  const groups = groupsFor(moduleId);
  const lick = lickById(moduleId);
  const fixedKeyId = keyId ?? resolveLickKeyId(defaultPrefs().startKeyId, lick.keyQuality);
  const sequence = groups.map((group) => ({
    lessonId: group.applyLearnLessonId,
    keyId: fixedKeyId,
  }));
  return {
    ...createSession({
      lessonId: sequence[0].lessonId,
      keyMode: "one",
      startKeyId: fixedKeyId,
      majorKeyId: null,
      keyIds: null,
    }),
    sequence,
    sequenceIndex: 0,
    sequenceMarks: [],
    applySequence: true,
    applyModuleId: moduleId,
  };
}

test("Bread and Butter Learn backs the 1235 cell with C△7 in G and transposes", () => {
  const inG = learnChords(getKey("G"), "concert", "bb-learn");
  assert.equal(inG.length, 1);
  assert.equal(compactChordSymbol(inG[0].name), "C△7");
  assert.equal(compactChordSymbol(learnChords(getKey("Bb"), "concert", "bb-learn")[0].name), "E♭△7");
  assert.equal(compactChordSymbol(learnChords(getKey("C"), "trumpet", "bb-learn")[0].name), "G△7");
  assert.deepEqual(
    phraseNotes(getKey("G"), "concert", "bb-learn").map((note) => note.concertName),
    ["G3", "A3", "B3", "D4", "B3", "C4", "E4", "G4"],
  );
  const mei = phraseMEI(getKey("G"), "concert", "bb-learn");
  assert.deepEqual(dirs(mei), ["Think G"]);
  assert.ok(harms(mei).includes("CM7"));
});

test("Apply drills are generated for every multi-idea lick and omitted for single-idea licks", () => {
  const multi = [];
  const single = [];
  for (const module of MODULES) {
    if (module.id === "chord-tones") continue;
    const groups = groupsFor(module.id);
    (groups.length >= 2 ? multi : single).push(module.id);
    for (const group of groups) {
      if (groups.length < 2) {
        assert.equal(group.applyLearnLessonId, undefined, module.id);
        continue;
      }
      const learn = lessonById(group.applyLearnLessonId);
      const app = applicationById(learn.applicationId);
      const form = formById(app.formId);
      assert.equal(learn.id, `apply-${module.id}-${group.definitionId}-learn`);
      assert.equal(learn.kind, "learn");
      assert.equal(learn.group, "apply-ideas");
      assert.equal(learn.moduleId, module.id);
      assert.equal(app.applyLesson, true);
      assert.equal(app.copyKind, "learn");
      assert.equal(app.learnBeats, form.bars.length * 4);
      assert.ok(app.learnBeats >= 4);
      assert.equal(module.lessons.some((lesson) => lesson.id === learn.id), false);
      assert.ok(learn.id.length <= 100, learn.id);
      const variant = group.variants[0];
      const patternBeats = variant.pattern.reduce((sum, event) => sum + event.beats, 0);
      const span = Math.max(patternBeats, variantSoundEnd(variant));
      const totalBeats = Math.max(4, Math.ceil(span / 4) * 4);
      assert.equal(app.learnBeats, totalBeats, group.id);
      assert.ok(form.bars.length < 8 || span > 28, group.id);
      assert.equal(PRACTICE_CATALOG.lessons.some((lesson) => lesson.id === learn.id), false);
      assert.equal(PRACTICE_CATALOG.forms[app.formId], undefined);
      assert.equal(PRACTICE_CATALOG.applyForms[app.formId].id, app.formId);
    }
  }
  assert.equal(multi.length, 33, multi.join(", "));
  assert.ok(single.includes("tm"));
  assert.ok(single.includes("tpr"));
  assert.equal(PRACTICE_CATALOG.applyLessons.length, multi.reduce((sum, id) => sum + groupsFor(id).length, 0));
});

test("every Apply drill agrees across notation, phrase notes, and playback", () => {
  const required = [
    "apply-bb-dominant-learn",
    "apply-1235-minor-home-learn",
    "apply-bo-major-first-half-learn",
    "apply-dss-diminished-learn",
    "apply-lotus-inspired-altered-dominant-learn",
  ];
  const lessons = PRACTICE_CATALOG.applyLessons;
  assert.ok(lessons.length >= required.length);
  for (const id of required) assert.ok(lessons.some((lesson) => lesson.id === id), id);

  for (const lesson of lessons) {
    const key = getKey(lesson.defaultKeyId);
    const session = createSession({ lessonId: lesson.id, startKeyId: key.id, instrumentId: "piano" });
    const notes = phraseNotes(key, session.displayMode, lesson.applicationId, session.melodyRegister);
    const chords = learnChords(key, session.displayMode, lesson.applicationId);
    assert.ok(notes.length > 0, lesson.id);
    assert.ok(chords.length > 0 && chords.every((chord) => chord.name), lesson.id);
    const melody = livePlaybackEvents(demoAudioConfig(session), { sampled: false })
      .filter((event) => event.type === "melody");
    assert.deepEqual(melody.map((event) => event.midi), notes.map((note) => note.concertMidi), lesson.id);
    assert.deepEqual(melody.map((event) => event.beat), notes.map((note) => note.startBeat), lesson.id);
    const mei = phraseMEI(key, session.displayMode, lesson.applicationId, session.clef);
    assert.match(mei, /<mei xmlns="http:\/\/www.music-encoding.org\/ns\/mei"/);
    assert.match(mei, /<\/mei>\s*$/);
    assert.ok(harms(mei).length > 0 && harms(mei).every((harm) => harm.length > 0), lesson.id);
    assert.deepEqual(engravedAttackMidis(mei), notes.map((note) => note.shownMidi), lesson.id);
  }
});

test("an Apply sequence holds one lick key and grades ideas", () => {
  const session = openApply("bb", "G");
  assert.equal(isCyclingLesson(lessonById(session.lessonId)), false);
  assert.equal(lessonSessionPlan(session.lessonId, defaultPrefs()).keyMode, "one");
  assert.equal(sessionScreenTitle(session), "C△7");
  assert.equal(sessionShowsCycle(session), true);
  assert.deepEqual(keyOrdinal(session), { index: 1, total: session.sequence.length });
  assert.equal(keyCycleStates(session)[0], "current");
  assert.match(formatSessionApplicationLabel(applicationById(session.lessonId ? lessonById(session.lessonId).applicationId : "")), / \/ /);

  const skipped = skipCard(session);
  assert.equal(skipped.applySequence, true);
  assert.equal(skipped.applyModuleId, "bb");
  assert.equal(skipped.keyQueue[0], "G");
  assert.equal(skipped.sequence.every((item) => item.keyId === "G"), true);
  assert.equal(keyCycleStates(skipped)[0], "skipped");
  assert.equal(sessionScreenTitle(skipped).includes("→") || sessionScreenTitle(skipped).length > 0, true);

  const passed = afterPass(skipped).session;
  assert.equal(passed.applySequence, true);
  assert.equal(passed.keyQueue[passed.keyIndex], "G");
  assert.equal(passed.sequence[passed.sequenceIndex].keyId, "G");

  let cursor = session;
  while (cursor.sequenceIndex + 1 < cursor.sequence.length) {
    cursor = advanceKey(cursor);
    assert.equal(cursor.applySequence, true);
    assert.equal(cursor.keyQueue[0], "G");
  }
  cursor = skipCard(cursor, "failed");
  assert.equal(cursor.screen, "wrapup");
  assert.equal(cursor.sequence.every((item) => item.keyId === "G"), true);
  const restarted = repeatKey(cursor);
  assert.equal(restarted.sequenceIndex, 0);
  assert.equal(restarted.lessonId, session.sequence[0].lessonId);
  assert.equal(restarted.applySequence, true);
  assert.equal(restarted.keyQueue[0], "G");

  const transposed = { ...session, keyQueue: ["Bb"], keyIndex: 0, startKeyId: "Bb" };
  assert.equal(sessionScreenTitle(transposed), "E♭△7");

  const wrapped = {
    ...session,
    screen: "wrapup",
    sequenceMarks: ["passed", "failed", "peeked", ...session.sequence.slice(3).map(() => "skipped")],
  };
  const copy = wrapupCopy(wrapped);
  assert.equal(copy.kicker, "Apply");
  assert.match(copy.detail, /Bread and Butter · G major/);
  assert.equal(copy.grade.unit, "ideas");
  assert.match(copy.grade.label, /of \d+ ideas passed/);
  assert.equal(copy.grade.segments[0], "passed");
  assert.equal(copy.grade.segments[1], "failed");
  assert.equal(copy.grade.segments[2], "failed");
  assert.match(copy.results[0].label, /C△7 · /);
  assert.match(copy.missedTitle, /ideas/);

  const cadence = PRACTICE_CATALOG.applyApplications.find((app) => app.spots[0].elements && formById(app.formId).bars.some((bar) => (bar.chords ?? bar).length > 1) || formById(app.formId).bars.length > 1);
  assert.match(formatSessionApplicationLabel(cadence), / \/ /);
});

test("Apply progress does not grant or block 12-key medals and round-trips", () => {
  const module = moduleById("bb");
  const learnId = groupsFor("bb")[0].applyLearnLessonId;
  let mastery = emptyMastery();
  for (const keyId of TWELVE_KEY_IDS) {
    mastery = recordQuizPass(mastery, learnId, keyId);
  }
  assert.equal(moduleMastery(mastery, "bb").medal, "none");
  assert.equal(moduleMastery(mastery, "bb").masteredKeys.length, 0);
  assert.equal(isKeyMastered(mastery, "G", "bb"), false);

  for (const lesson of module.lessons.filter((item) => item.kind === "master")) {
    for (const keyId of TWELVE_KEY_IDS) mastery = recordQuizPass(mastery, lesson.id, keyId);
  }
  assert.equal(moduleMastery(mastery, "bb").medal, "gold");
  assert.equal(isKeyMastered(mastery, "G", "bb"), true);

  const restored = normalizeMastery(compactMastery(mastery));
  assert.equal(restored.modules.bb.medal, "gold");
  assert.deepEqual(restored.lessons[learnId].passedKeys, [...TWELVE_KEY_IDS]);

  const extra = compactMastery(emptyMastery());
  extra.lessons["apply-not-yet-registered-learn"] = { passedKeys: ["C"], learnedKeys: ["F"] };
  const kept = normalizeMastery(extra);
  assert.deepEqual(kept.lessons["apply-not-yet-registered-learn"], { passedKeys: ["C"], learnedKeys: ["F"] });
  assert.equal(LESSONS.some((lesson) => lesson.id === "apply-not-yet-registered-learn"), false);
});

test("wrap-up routes Learn, Master, Apply, then Integrate", () => {
  const groups = groupsFor("bb");
  assert.equal(wrapupNextLesson(createSession({ lessonId: "bb-learn" })).lessonId, "bb-master");
  const afterMaster = wrapupNextLesson(createSession({ lessonId: "bb-master" }));
  assert.deepEqual(afterMaster, {
    kind: "apply",
    moduleId: "bb",
    label: "Next lesson · Apply",
  });
  const afterApply = wrapupNextLesson(createSession({ lessonId: groups[0].applyLearnLessonId }));
  assert.equal(afterApply.kind, "application");
  assert.equal(afterApply.applicationId, groups[0].id);
  assert.equal(afterApply.label, `Next lesson · Integrate: ${groups[0].label}`);

  const single = wrapupNextLesson(createSession({ lessonId: "tm-master" }));
  assert.equal(single.kind, "application");
  assert.equal(single.label, `Next lesson · Integrate: ${groupsFor("tm")[0].label}`);
});

test("an exact transposition keeps its Think cue and the original pitches", () => {
  const app = applicationById("apply-fe-ii-v");
  const lickNotes = lickById("fe").elements.filter((element) => element.type === "note");
  assert.equal(app.showLickReference, true);
  assert.equal(app.lickReferenceOffset, 7);
  assert.equal(app.cellTonicInterval, 0);
  assert.equal(app.spots[0].anchorInterval, 0);
  assert.deepEqual(
    app.spots[0].elements.filter((element) => element.type === "note").map((note) => note.interval),
    lickNotes.map((note) => note.interval + 7),
  );

  const key = getKey("G");
  const notes = phraseNotes(key, "concert", "apply-fe-ii-v");
  assert.deepEqual(notes.map((note) => note.cellInterval), lickNotes.map((note) => note.interval + 7));
  assert.deepEqual(notes.map((note) => note.interval), notes.map((note) => note.cellInterval));
  const concert = phraseMEI(key, "concert", "apply-fe-ii-v");
  const trumpet = phraseMEI(key, "trumpet", "apply-fe-ii-v");
  assert.deepEqual(dirs(concert), ["Think D"]);
  assert.deepEqual(dirs(trumpet), ["Think E"]);
  assert.deepEqual(engravedAttackMidis(concert), notes.map((note) => note.shownMidi));
  const trumpetNotes = phraseNotes(key, "trumpet", "apply-fe-ii-v");
  assert.deepEqual(engravedAttackMidis(trumpet), trumpetNotes.map((note) => note.shownMidi));
  assert.deepEqual(trumpetNotes.map((note) => note.concertMidi), notes.map((note) => note.concertMidi));

  const session = createSession({ lessonId: "apply-fe-ii-v-learn", startKeyId: "G", instrumentId: "piano" });
  const melody = livePlaybackEvents(demoAudioConfig(session), { sampled: false })
    .filter((event) => event.type === "melody");
  assert.deepEqual(melody.map((event) => event.midi), notes.map((note) => note.concertMidi));
  assert.deepEqual(expectedNotesFor(session).map((note) => note.midi), notes.map((note) => note.concertMidi));
});
