import test from "node:test";
import assert from "node:assert/strict";
import { formatApplySessionHeader } from "./application-harmony.js";
import { createWrapupView } from "./app-wrapup.js";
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
import { livePlaybackEvents } from "./sound-band.js";
import {
  createSession,
  defaultPrefs,
  demoAudioConfig,
  isCyclingLesson,
  lessonKeyTarget,
  lessonSessionPlan,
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

function applyHeader(lessonId, keyId, displayMode = "concert") {
  const lesson = lessonById(lessonId);
  return formatApplySessionHeader({
    application: applicationById(lesson.applicationId),
    concertKey: getKey(keyId),
    displayMode,
  });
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

test("Apply drills match Integrate one sleeve per harmonic idea, including single-idea licks", () => {
  const lickModules = MODULES.filter((module) => module.id !== "chord-tones");
  assert.equal(lickModules.length, 35);
  let applyCount = 0;
  for (const module of lickModules) {
    const groups = groupsFor(module.id);
    assert.ok(groups.length >= 1, module.id);
    const integrateCount = groups.length;
    const applyGroups = groups.filter((group) => group.applyLearnLessonId);
    assert.equal(applyGroups.length, integrateCount, module.id);
    applyCount += applyGroups.length;
    for (const [index, group] of groups.entries()) {
      const learn = lessonById(group.applyLearnLessonId);
      const app = applicationById(learn.applicationId);
      const form = formById(app.formId);
      assert.equal(learn.id, `apply-${module.id}-${group.definitionId}-learn`);
      assert.equal(learn.kind, "learn");
      assert.equal(learn.group, "apply-ideas");
      assert.equal(learn.moduleId, module.id);
      assert.equal(learn.sleeve, group.sleeve);
      assert.equal(learn.sleeve, ["oxblood", "amber", "teal"][index % 3]);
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
      assert.equal(isCyclingLesson(learn), false);
      assert.equal(lessonKeyTarget(learn), 1);
      const session = createSession({ lessonId: learn.id, startKeyId: learn.defaultKeyId, keyMode: "one" });
      assert.equal(session.keyMode, "one", learn.id);
      assert.equal(session.sequence, undefined, learn.id);
      assert.equal(sessionShowsCycle(session), false, learn.id);
    }
  }
  assert.equal(PRACTICE_CATALOG.applyLessons.length, applyCount);
  assert.ok(groupsFor("tm")[0].applyLearnLessonId);
  assert.ok(groupsFor("tpr")[0].applyLearnLessonId);
});

test("every Apply drill agrees across notation, phrase notes, and playback", () => {
  const required = [
    "apply-bb-dominant-learn",
    "apply-1235-minor-home-learn",
    "apply-bo-major-first-half-learn",
    "apply-dss-diminished-learn",
    "apply-lotus-inspired-altered-dominant-learn",
    "apply-tm-ii-v-learn",
    "apply-tpr-ii-v-i-learn",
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

test("an Apply lesson stays on one lick key and names the harmonic relationship", () => {
  const lessonId = groupsFor("bb")[0].applyLearnLessonId;
  const session = createSession({ lessonId, keyMode: "one", startKeyId: "G", majorKeyId: null, keyIds: null });
  assert.equal(isCyclingLesson(lessonById(session.lessonId)), false);
  assert.equal(lessonSessionPlan(session.lessonId, defaultPrefs()).keyMode, "one");
  assert.equal(session.keyMode, "one");
  assert.equal(session.sequence, undefined);
  assert.equal(sessionShowsCycle(session), false);
  assert.deepEqual(applyHeader(lessonId, "G"), {
    title: "G over C△7",
    subtitle: "From the 5th · 9, 13",
  });
  assert.equal(sessionScreenTitle(session), "G over C△7");

  const skipped = skipCard(session);
  assert.equal(skipped.screen, "wrapup");
  assert.equal(skipped.lessonId, lessonId);
  assert.equal(skipped.keyQueue[0], "G");
  const copy = wrapupCopy(skipped);
  assert.equal(copy.kicker, "Apply");
  assert.equal(copy.detail, "Bread and Butter · Major home");
  assert.equal(copy.grade.unit, "key");
  assert.equal(copy.grade.label, "0 of 1 key passed");
  assert.equal(copy.missed[0].label, "G over C△7");

  const minor = {
    ...createSession({ lessonId: "apply-bb-minor-home-learn", keyMode: "one", startKeyId: "G" }),
    screen: "wrapup",
    keyMarks: ["failed"],
  };
  assert.equal(wrapupCopy(minor).missed[0].label, "G over D−7");
  assert.equal(sessionScreenTitle({ ...session, displayMode: "trumpet" }), "A over D△7");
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

test("wrap-up routes Learn, Master, each Apply idea, then Integrate", () => {
  const groups = groupsFor("bb");
  assert.equal(wrapupNextLesson(createSession({ lessonId: "bb-learn" })).lessonId, "bb-master");
  const afterMaster = wrapupNextLesson(createSession({ lessonId: "bb-master" }));
  assert.deepEqual(afterMaster, {
    kind: "lesson",
    lessonId: groups[0].applyLearnLessonId,
    moduleId: "bb",
    label: `Next lesson · Apply: ${groups[0].label}`,
  });
  for (let index = 0; index < groups.length - 1; index += 1) {
    const next = wrapupNextLesson(createSession({ lessonId: groups[index].applyLearnLessonId }));
    assert.equal(next.kind, "lesson");
    assert.equal(next.lessonId, groups[index + 1].applyLearnLessonId);
    assert.equal(next.label, `Next lesson · Apply: ${groups[index + 1].label}`);
  }
  const afterLast = wrapupNextLesson(createSession({ lessonId: groups.at(-1).applyLearnLessonId }));
  assert.equal(afterLast.kind, "application");
  assert.equal(afterLast.applicationId, groups[0].id);
  assert.equal(afterLast.label, `Next lesson · Integrate: ${groups[0].label}`);

  const single = groupsFor("tm");
  const afterSingleMaster = wrapupNextLesson(createSession({ lessonId: "tm-master" }));
  assert.equal(afterSingleMaster.kind, "lesson");
  assert.equal(afterSingleMaster.lessonId, single[0].applyLearnLessonId);
  assert.equal(afterSingleMaster.label, `Next lesson · Apply: ${single[0].label}`);
  const afterSingleApply = wrapupNextLesson(createSession({ lessonId: single[0].applyLearnLessonId }));
  assert.equal(afterSingleApply.kind, "application");
  assert.equal(afterSingleApply.label, `Next lesson · Integrate: ${single[0].label}`);
});

test("Apply wrap-up sleeves use the home-road number and idea title", () => {
  const groups = groupsFor("bb");
  const num = { textContent: "" };
  const title = { textContent: "" };
  const view = createWrapupView({
    els: {
      shell: { dataset: {} },
      wrapupSleeveNum: num,
      wrapupSleeveTitle: title,
    },
    getSession: () => createSession({ lessonId: groups[1].applyLearnLessonId, startKeyId: "G", keyMode: "one" }),
    getWrapupBanner: () => null,
    shownMastery: () => emptyMastery(),
    getNextLesson: () => null,
  });
  view.renderWrapup();
  assert.equal(num.textContent, "04");
  assert.equal(title.textContent, groups[1].label);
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

test("Apply headers keep the degree spelling of upper structures and altered minor colors", () => {
  assert.deepEqual(applyHeader("apply-hsr-major-color-learn", "C"), {
    title: "Cm over E♭△7",
    subtitle: "From the 6th · 9, 13",
  });
  assert.deepEqual(applyHeader("apply-cmar-altered-dominant-learn", "C", "trumpet"), {
    title: "Dm over C♯7alt",
    subtitle: "From the ♭2 · ♭9, ♯9, ♭13",
  });
  assert.deepEqual(applyHeader("apply-cmar-altered-dominant-learn", "G"), {
    title: "Gm over F♯7alt",
    subtitle: "From the ♭2 · ♭9, ♯9, ♭13",
  });
  assert.equal(applyHeader("apply-dct-ii-v-i-learn", "C").title, "C−7 → F7 → B♭△7");
  assert.equal(applyHeader("apply-dct-ii-v-i-learn", "C").title.includes("A♯"), false);
  assert.deepEqual(applyHeader("apply-ae-major-cell-learn", "C"), {
    title: "A over C△7",
    subtitle: "From the 6th · 9",
  });
  assert.match(applyHeader("apply-tisc-dominant-flat-nine-learn", "C").title, /^C°△7 over D7♭9$/);
  assert.match(applyHeader("apply-tisc-dominant-flat-nine-learn", "C").subtitle, /^From the ♭7/);
  assert.match(applyHeader("apply-acvl-passing-diminished-learn", "C").title, /^Dø7 over F°7$/);
  assert.match(applyHeader("apply-acvl-passing-diminished-learn", "C").subtitle, /^From the 6th/);
  assert.match(applyHeader("apply-south-of-the-river-opening-lydian-major-learn", "C").title, /^C△7 over /);
  assert.equal(applyHeader("apply-lg-dominant-learn", "C").title, "C Lyd over D7");
  assert.equal(applyHeader("apply-lg-dominant-learn", "F").title, "F Lyd over G7");
  const minorHome = applyHeader("apply-cbc-minor-home-learn", "C");
  assert.match(minorHome.subtitle, /♯11/);
  assert.match(minorHome.subtitle, /♭13/);
  assert.match(minorHome.subtitle, /9, 11/);
});
