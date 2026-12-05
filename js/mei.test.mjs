import test from "node:test";
import assert from "node:assert/strict";
import { INSTRUMENTS } from "./instruments.js";
import { applicationById, LESSONS } from "./registry.js";
import {
  BEATS_PER_BAR,
  concertMidiToWritten,
  eventMelodyMidi,
  formForApplication,
  getKey,
  KEYS,
  learnBeatsFor,
  modelSolo,
  octaveForApplication,
  phraseMeasureCount,
  phraseTimeline,
  restBeatsForSpan,
  spellShownMidi,
  withSpotOctaves,
} from "./music.js";
import {
  chordsOnlyMEI,
  chorusStaffMEI,
  countMeasures,
  countSystemBreaks,
  landingMEI,
  meiBeamGroupsCrossBeat3,
  meiDurAttrs,
  meiNoteIdGroups,
  groupLayerTokens,
  meiHasBowing,
  modelMEI,
  phraseMEI,
  slashMEI,
  wrapCueLines,
} from "./mei.js";
import { expectedNotesFor } from "./grade.js";
import { createSession } from "./session.js";

function stripTags(xml) {
  return String(xml).replace(/<[^>]+>/g, "");
}

function harms(mei) {
  return [...String(mei).matchAll(/<harm\b[^>]*>([\s\S]*?)<\/harm>/g)].map((m) => stripTags(m[1]));
}

function harmAttrs(mei) {
  return [...String(mei).matchAll(/<harm\b([^>]*)>([\s\S]*?)<\/harm>/g)].map((m) => ({
    attrs: m[1],
    text: stripTags(m[2]),
  }));
}

function dirs(mei) {
  return [...String(mei).matchAll(/<dir\b[^>]*>([\s\S]*?)<\/dir>/g)].map((m) => stripTags(m[1]));
}

function keysig(mei) {
  return String(mei).match(/keysig="([^"]+)"/)?.[1];
}

function clefShape(mei) {
  return String(mei).match(/clef\.shape="([^"]+)"/)?.[1];
}

test("optional note names use written pitch spelling without changing the score", () => {
  const key = getKey("Ab");
  const applicationId = "south-of-the-river-climb-and-landing-learn";
  for (const instrumentId of ["trombone", "trumpet"]) {
    const session = createSession({ lessonId: applicationId, instrumentId, startKeyId: key.id });
    const args = [key, session.displayMode, applicationId, session.clef, session.melodyRegister];
    const labeled = phraseMEI(...args, { showNoteNames: true });
    const labels = [...labeled.matchAll(/<verse n="1"><syl>([^<]+)<\/syl><\/verse>/g)];
    assert.deepEqual(labels.map((label) => label[1]), expectedNotesFor(session).map((note) => note.shownName.replace(/-?\d+$/, "")));
    assert.equal(labeled.replace(/<verse n="1"><syl>[^<]+<\/syl><\/verse>/g, ""), phraseMEI(...args));
  }
});

test("note names skip tied continuations so every Learn and Master lesson matches expected notes 1-to-1", () => {
  for (const lesson of LESSONS) {
    if ((lesson.kind !== "learn" && lesson.kind !== "master") || lesson.chartTimed) continue;
    const key = getKey(lesson.defaultKeyId ?? "G");
    for (const instrumentId of ["trombone", "trumpet"]) {
      const session = createSession({ lessonId: lesson.id, instrumentId, startKeyId: key.id });
      const labeled = phraseMEI(
        key,
        session.displayMode,
        lesson.applicationId,
        session.clef,
        session.melodyRegister,
        { showNoteNames: true },
      );
      const labels = [...labeled.matchAll(/<verse n="1"><syl>([^<]+)<\/syl><\/verse>/g)].map((m) => m[1]);
      const expected = expectedNotesFor(session).map((note) => note.shownName.replace(/-?\d+$/, ""));
      assert.deepEqual(labels, expected, `${lesson.id} (${instrumentId})`);
    }
  }
});

test("integration reference roots follow each lick entrance and the written key", () => {
  const applicationId = "practice-south-of-the-river-opening-dominant-sus-autumn-leaves";
  const key = getKey("G");
  const concert = landingMEI(key, "trombone", applicationId);
  const written = modelMEI(key, "trumpet", applicationId);
  const measures = [...concert.matchAll(/<measure n="(\d+)"[^>]*>(.*?)<\/measure>/g)];
  const placements = measures.filter(([, , content]) => content.includes('type="lick-reference"'));

  assert.deepEqual(placements.map(([_, bar, content]) => [bar, harms(content), dirs(content)]), [
    ["2", ["F7"], ["Think B♭"]],
    ["6", ["D7"], ["Think G"]],
  ]);
  for (const [, , content] of placements) {
    const firstNoteId = content.match(/<note\b[^>]*\bxml:id="([^"]+)"/)[1];
    assert.ok(content.includes(`startid="#${firstNoteId}"`));
  }
  assert.deepEqual(dirs(written), ["Think C", "Think A"]);
  assert.deepEqual(dirs(slashMEI(key, "trombone", applicationId)), []);
  assert.deepEqual(dirs(phraseMEI(getKey("Bb"), "trombone", "south-of-the-river-opening-learn")), ["Think B♭"]);
});

test("Chromatic Landing cues the major arpeggio over the Autumn Leaves ii–V", () => {
  const applicationId = "practice-south-of-the-river-climb-and-landing-minor-ii-v-autumn-leaves";
  const concert = landingMEI(getKey("G"), "trombone", applicationId);
  const firstBar = concert.match(/<measure n="1"[^>]*>(.*?)<\/measure>/)[1];
  assert.deepEqual(harms(firstBar), ["C-7"]);
  assert.deepEqual(dirs(firstBar), ["Think A♭"]);
  const firstNoteId = firstBar.match(/<note\b[^>]*\bxml:id="([^"]+)"/)[1];
  assert.ok(firstBar.includes(`startid="#${firstNoteId}"`));
  assert.deepEqual(dirs(landingMEI(getKey("G"), "trumpet", applicationId)), ["Think B♭"]);
  assert.deepEqual(dirs(landingMEI(getKey("F"), "trombone", applicationId)), ["Think G♭"]);
  assert.deepEqual(dirs(phraseMEI(getKey("Ab"), "trombone", "south-of-the-river-climb-and-landing-learn")), ["Think A♭"]);
});

test("Bread and Butter cues its opening 1235 cell in Learn and over charts", () => {
  assert.deepEqual(dirs(phraseMEI(getKey("Ab"), "trombone", "bb-learn")), ["Think A♭"]);
  assert.deepEqual(dirs(phraseMEI(getKey("Ab"), "trumpet", "bb-learn")), ["Think B♭"]);
  assert.deepEqual(dirs(landingMEI(getKey("Eb"), "trombone", "bb-four")), ["Think B♭"]);
  assert.deepEqual(dirs(landingMEI(getKey("C"), "trombone", "bb-st-thomas")), ["Think G"]);
  const autumnMajor = landingMEI(getKey("G"), "trombone", "practice-bb-major-home-autumn-leaves");
  assert.deepEqual(dirs(autumnMajor), ["Think F", "Think B♭"]);
});

test("phrase MEI is bass clef with the Learn chord and the cell pitches", () => {
  const mei = phraseMEI(getKey("G"), "concert", "minor-home");
  assert.equal(clefShape(mei), "F");
  assert.equal(keysig(mei), "2f");
  assert.ok(harms(mei).includes("G-6"));
  assert.match(mei, /pname="a" oct="3"/);
  assert.match(mei, /<tuplet num="3" numbase="2"/);
  assert.equal(meiHasBowing(mei), false);
});

test("clef and B-flat names do not change concert spelling in MEI", () => {
  const bass = phraseMEI(getKey("G"), "concert", "minor-home", "bass");
  const treble = phraseMEI(getKey("G"), "concert", "minor-home", "treble");
  const written = phraseMEI(getKey("G"), "bb-written", "minor-home", "bass");
  assert.equal(clefShape(bass), "F");
  assert.equal(clefShape(treble), "G");
  assert.match(bass, /pname="a" oct="4"/);
  assert.match(treble, /pname="a" oct="4"/);
  assert.match(written, /keysig="0"/);
  assert.match(written, /pname="b" oct="4"/);
});

test("a two-chord bar places the second harm on beat 3", () => {
  const gts = phraseMEI(getKey("G"), "concert", "gts-learn");
  const gtsHarms = harmAttrs(gts);
  assert.ok(gtsHarms.some((harm) => harm.text === "B-7" && /tstamp="1"/.test(harm.attrs)));
  assert.ok(gtsHarms.some((harm) => harm.text === "E7" && /tstamp="3"/.test(harm.attrs)));
  const st = landingMEI(getKey("C"), "concert", "tune-st-thomas", "bass", 0, { showCues: true });
  assert.ok(harms(st).includes("CM7"));
  assert.ok(harms(st).includes("F7"));
  assert.ok(harms(st).includes("C7/E"));
  assert.match(st, /<rend fontfam="sans-serif"/);
  assert.match(st, /<space dur="4"\/>/);
});

test("empty bars are a single mRest; partial bars never hide beat 3", () => {
  assert.deepEqual(restBeatsForSpan(0, 4), [4]);
  assert.deepEqual(restBeatsForSpan(0, 3), [2, 1]);
  const integrate = modelMEI(getKey("C"), "concert", "cmar-blue-bossa");
  assert.match(integrate, /<mRest\/>/);
  assert.doesNotMatch(integrate, /<rest dur="2"\/>\s*<rest dur="2"\/>/);
  const landing = landingMEI(getKey("C"), "concert", "cmar-blue-bossa");
  assert.match(landing, /head\.shape="slash"/);
  assert.doesNotMatch(landing, /<mRest\/>/);
});

test("landing MEI keeps lick notes and slashes empty bars", () => {
  const mei = landingMEI(getKey("G"), "concert", "minor-home", "bass", 0, { showCues: true });
  assert.ok(harms(mei).includes("C-7"));
  assert.match(mei, /head\.shape="slash"/);
  assert.ok(!dirs(mei).includes("HERE"));
  assert.equal(dirs(mei).includes("Get ready"), false);
  assert.match(mei, /pname="a" oct="4"/);
  const slashes = slashMEI(getKey("G"), "concert", "minor-home", "bass");
  assert.match(slashes, /head\.shape="slash"/);
  assert.match(slashes, /type="slash"/);
  assert.match(slashes, /loc="0"/);
  assert.doesNotMatch(slashes, /pname="a" oct="4"/);
  assert.doesNotMatch(slashes, /Get ready|HERE/);
});

test("encoded system breaks are every four bars on tunes and none on short licks", () => {
  const gts = phraseMEI(getKey("Bb"), "concert", "gts-learn");
  assert.equal(phraseMeasureCount("gts-learn"), 3);
  assert.equal(countSystemBreaks(gts), 0);
  assert.equal(countMeasures(gts), 3);
  const bo = phraseMEI(getKey("G"), "concert", "bo-learn");
  assert.equal(phraseMeasureCount("bo-learn"), 5);
  assert.equal(countSystemBreaks(bo), 0);
  const four = modelMEI(getKey("G"), "concert", "minor-home", "bass", 0, { showCues: true, barsPerLine: 4 });
  assert.equal(countSystemBreaks(four), 1);
  const two = modelMEI(getKey("G"), "concert", "minor-home", "bass", 0, { showCues: true, barsPerLine: 2 });
  assert.equal(countSystemBreaks(two), 3);
});

test("MEI beams eighths inside a half-bar and never a u/v bowing artic", () => {
  const samples = [
    phraseMEI(getKey("G"), "concert", "minor-home"),
    phraseMEI(getKey("Bb"), "concert", "gts-learn"),
    phraseMEI(getKey("G"), "concert", "bo-learn"),
    landingMEI(getKey("C"), "concert", "tune-st-thomas", "bass", 0, { showCues: true }),
    landingMEI(getKey("F"), "concert", "bo-billies", "bass", 0, { showCues: true }),
    slashMEI(getKey("F"), "concert", "bo-billies", "bass", { showCues: true }),
  ];
  for (const mei of samples) {
    assert.equal(meiHasBowing(mei), false);
    assert.equal(meiBeamGroupsCrossBeat3(mei), false);
  }
  assert.match(phraseMEI(getKey("G"), "concert", "gts-learn"), /<beam[\s>]/);
});

test("Learn MEI spells against the key signature in C, G, B♭, F♯, and E♭", () => {
  const samples = [
    { app: "cmar-learn", keysig: { C: "3f", G: "2f", Bb: "5f", "F#": "3s", Eb: "6f" } },
    { app: "gts-learn", keysig: { C: "0", G: "1s", Bb: "2f", "F#": "6f", Eb: "3f" } },
    { app: "bo-learn", keysig: { C: "0", G: "1s", Bb: "2f", "F#": "6f", Eb: "3f" } },
  ];
  for (const sample of samples) {
    for (const [keyId, sig] of Object.entries(sample.keysig)) {
      const mei = phraseMEI(getKey(keyId), "concert", sample.app);
      assert.equal(keysig(mei), sig, `${sample.app} ${keyId}`);
      assert.equal(clefShape(mei), "F");
    }
  }
  const gtsG = phraseMEI(getKey("G"), "concert", "gts-learn");
  assert.match(gtsG, /accid="n"/);
});

test("chorusStaffMEI routes slash, landing, and model the same way as ABC", () => {
  const landing = chorusStaffMEI({
    concertKey: getKey("G"),
    displayMode: "concert",
    applicationId: "altered-dominant",
    mode: "landing",
    showCues: true,
  });
  assert.ok(!dirs(landing).includes("HERE"));
  assert.match(landing, /head\.shape="slash"/);
  const model = chorusStaffMEI({
    concertKey: getKey("F"),
    displayMode: "concert",
    applicationId: "bo-billies",
    mode: "model",
    showCues: true,
  });
  assert.ok(harms(model).some((name) => name.includes("F")));
});

test("staccato and tenuto encode as artic, never bowing", () => {
  const mei = phraseMEI(getKey("C"), "concert", "emr-learn");
  assert.doesNotMatch(mei, /upbow|dnbow|bowing/);
  if (mei.includes("artic=")) {
    assert.match(mei, /artic="(?:stacc|ten)"/);
  }
});

test("flat and sharp chord names encode without spaces so Verovio will not figbass-split them", () => {
  const gts = phraseMEI(getKey("Bb"), "concert", "gts-learn");
  assert.ok(harms(gts).includes("BbM7"));
  assert.match(gts, /<rend fontfam="sans-serif"[^>]*>BbM7<\/rend>/);
  assert.doesNotMatch(gts, /B♭\s+maj7|Bb\s+maj7/);
  const billies = landingMEI(getKey("F"), "concert", "bo-billies");
  assert.ok(harms(billies).some((name) => /Bb|B♭|o7|°/.test(name)));
  assert.doesNotMatch(billies, /[A-G][b#]?\s+(maj7|o7|b9|b5)/);
});

test("chords-only MEI keeps barlines and chord symbols without lick notes", () => {
  const mei = chordsOnlyMEI(getKey("G"), "concert", "minor-home", "bass", { isolated: true });
  assert.ok(harms(mei).includes("G-6"));
  assert.equal(countMeasures(mei), 2);
  assert.match(mei, /<space /);
  assert.doesNotMatch(mei, /pname="a" oct="3"/);
  assert.doesNotMatch(mei, /head\.shape="slash"/);
});

test("Donna Lee Resolution MEI spells G7♭9 alterations as A♭ and B♭", () => {
  const mei = phraseMEI(getKey("C"), "concert", "dlr-learn");
  assert.match(mei, /pname="a"[^>]*accid="f"/);
  assert.match(mei, /pname="b"[^>]*accid="f"/);
  assert.doesNotMatch(mei, /pname="g"[^>]*accid="s"/);
  assert.doesNotMatch(mei, /pname="a"[^>]*accid="s"/);
});

const NATURAL = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const ACCID = { n: 0, s: 1, f: -1, ss: 2, ff: -2 };

function signatureAccidentals(mei) {
  const raw = String(mei).match(/keysig="([^"]+)"/)?.[1] ?? "0";
  const map = { c: 0, d: 0, e: 0, f: 0, g: 0, a: 0, b: 0 };
  const match = raw.match(/^(\d+)([sf])$/);
  if (!match) return map;
  const count = Number(match[1]);
  const sharp = match[2] === "s";
  const order = sharp
    ? ["f", "c", "g", "d", "a", "e", "b"]
    : ["b", "e", "a", "d", "g", "c", "f"];
  for (let i = 0; i < count && i < order.length; i += 1) map[order[i]] = sharp ? 1 : -1;
  return map;
}

/** Sounding MIDI of each engraved note, using the key signature when accid is omitted. */
function engravedMidis(mei) {
  const sig = signatureAccidentals(mei);
  const midis = [];
  for (const measure of String(mei).matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/g)) {
    const state = new Map();
    for (const note of measure[1].matchAll(/<note\b([^>]*)>/g)) {
      const attrs = note[1];
      if (/\btype="slash"/.test(attrs)) continue;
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

function expectedEngravedMidis({ concertKey, displayMode, applicationId, mode }) {
  const isolated = mode === "phrase";
  const barCount = isolated
    ? Math.max(1, Math.ceil(learnBeatsFor(applicationId) / BEATS_PER_BAR))
    : formForApplication(applicationId).bars.length;
  const octaveBase = octaveForApplication(applicationId, concertKey.pc, displayMode);
  const source = mode === "model"
    ? modelSolo(applicationId).map((note) => ({ ...note, type: "note" }))
    : phraseTimeline(applicationId, isolated);
  const items = withSpotOctaves(source, applicationId, concertKey.pc, displayMode);
  const midis = [];
  const pushOverlap = (start, end) => {
    const covering = items
      .filter((item) => item.type === "note" && item.beat < end - 1e-6 && item.beat + item.beats > start + 1e-6)
      .sort((a, b) => a.beat - b.beat);
    for (const item of covering) {
      const concertMidi = eventMelodyMidi(concertKey, item, 0, octaveBase);
      midis.push(concertMidiToWritten(concertMidi, displayMode));
    }
  };
  const pickup = items.filter((item) => item.type === "note" && item.beat < -1e-6);
  if (pickup.length) pushOverlap(pickup[0].beat, 0);
  for (let bar = 0; bar < barCount; bar += 1) {
    const barStart = bar * BEATS_PER_BAR;
    const barEnd = isolated
      ? Math.min(learnBeatsFor(applicationId), barStart + BEATS_PER_BAR)
      : barStart + BEATS_PER_BAR;
    pushOverlap(barStart, barEnd);
  }
  return midis;
}

function meiForMode(mode, concertKey, instrument, applicationId) {
  const clef = instrument.clef;
  if (mode === "phrase") return phraseMEI(concertKey, instrument.id, applicationId, clef);
  if (mode === "landing") return landingMEI(concertKey, instrument.id, applicationId, clef);
  return modelMEI(concertKey, instrument.id, applicationId, clef);
}

test("engraved MIDI decoder keeps bar accidentals octave-local and resets at barlines", () => {
  const mei = `<scoreDef keysig="1f"/>
    <measure>
      <note pname="b" oct="3" accid="n"/>
      <note pname="b" oct="4"/>
      <note pname="b" oct="4" accid="n"/>
      <note pname="b" oct="3"/>
      <note pname="b" oct="4" accid="f"/>
      <note pname="b" oct="3"/>
      <note pname="g" oct="3" accid="f"/>
      <note pname="g" oct="4"/>
    </measure>
    <measure>
      <note pname="b" oct="3"/>
      <note pname="b" oct="4"/>
      <note pname="g" oct="3"/>
    </measure>`;
  assert.deepEqual(engravedMidis(mei), [59, 70, 71, 59, 70, 59, 54, 67, 58, 70, 55]);
});

test("Nutville TDP first measure explicitly flattens both G3 and G4", () => {
  const mei = landingMEI(getKey("C"), "piano", "tdp-nutville", "treble");
  const firstMeasure = mei.match(/<measure\b[^>]*>([\s\S]*?)<\/measure>/)[1];
  assert.match(firstMeasure, /<note\b[^>]*pname="g" oct="3"[^>]*accid="f"/);
  assert.match(firstMeasure, /<note\b[^>]*pname="g" oct="4"[^>]*accid="f"/);
  assert.deepEqual(
    engravedMidis(mei).slice(0, 16),
    [56, 57, 56, 54, 59, 60, 59, 57, 62, 63, 62, 60, 65, 66, 65, 63],
  );
});

test("Nutville TDP naturals affect only their octave and reset to the signature each measure", () => {
  const mei = landingMEI(getKey("C"), "piano", "tdp-nutville", "treble");
  const measures = [...mei.matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/g)].map((match) => match[1]);
  const thirdMeasureEs = [...measures[2].matchAll(/<note\b[^>]*pname="e" oct="([45])"[^>]*>/g)];
  assert.deepEqual(thirdMeasureEs.map((note) => [note[1], note[0].match(/accid="([^"]+)"/)?.[1]]), [
    ["4", "n"], ["5", undefined], ["5", "n"], ["5", "f"],
  ]);
  const fourthMeasureEs = [...measures[3].matchAll(/<note\b[^>]*pname="e" oct="([45])"[^>]*>/g)];
  assert.deepEqual(fourthMeasureEs.map((note) => [note[1], note[0].match(/accid="([^"]+)"/)?.[1]]), [
    ["4", undefined], ["5", undefined],
  ]);
  const secondMeasureGs = [...measures[1].matchAll(/<note\b[^>]*pname="g" oct="3"[^>]*>/g)];
  assert.equal(secondMeasureGs.length, 2);
  assert.ok(secondMeasureGs.every((note) => !note[0].includes("accid=")));
  assert.deepEqual(engravedMidis(mei).slice(32, 48), [
    66, 67, 66, 64, 69, 70, 69, 67, 72, 73, 72, 70, 75, 76, 75, 73,
  ]);
});

test("Nutville TDP octave-local accidentals survive instrument transposition", () => {
  const pianoMidis = [56, 57, 56, 54, 59, 60, 59, 57, 62, 63, 62, 60, 65, 66, 65, 63];
  for (const [instrumentId, writtenOffset] of [
    ["trumpet", 2], ["tenor-sax", 14], ["alto-sax", 9], ["guitar", 0], ["bass", -12],
  ]) {
    const instrument = INSTRUMENTS.find((item) => item.id === instrumentId);
    const mei = landingMEI(getKey("C"), instrument.id, "tdp-nutville", instrument.clef);
    assert.deepEqual(
      engravedMidis(mei).slice(0, 16),
      pianoMidis.map((midi) => midi + writtenOffset),
      instrument.id,
    );
  }
  const alto = landingMEI(getKey("C"), "alto-sax", "tdp-nutville", "treble");
  const firstMeasure = alto.match(/<measure\b[^>]*>([\s\S]*?)<\/measure>/)[1];
  const dNotes = [...firstMeasure.matchAll(/<note\b[^>]*pname="d" oct="([45])"[^>]*>/g)];
  assert.deepEqual(dNotes.map((note) => [note[1], note[0].match(/accid="([^"]+)"/)?.[1]]), [
    ["4", "s"], ["5", undefined], ["5", "s"], ["5", "n"],
  ]);
});

test("midi 59 spelled C-flat is octave 4 and midi 60 spelled B-sharp is octave 3", () => {
  const ab = spellShownMidi(59, { pc: 8, usesFlats: true, sigCount: -7 });
  assert.equal(ab.name, "C♭");
  assert.equal(ab.octave, 4);
  const sevenSharps = spellShownMidi(60, { pc: 1, usesFlats: false, sigCount: 7 });
  assert.equal(sevenSharps.name, "B♯");
  assert.equal(sevenSharps.octave, 3);
  const mei = phraseMEI(getKey("Ab"), "trombone", "minor-home", "bass");
  assert.match(mei, /pname="c" oct="3"/);
  assert.doesNotMatch(mei, /pname="c" oct="4"/);
});

test("Cry Me a River Lesson 1 in A-flat minor descends in trombone and treble", () => {
  const lesson = LESSONS.find((item) => item.id === "learn-lick");
  const expected = {
    trombone: [58, 56, 51, 47, 46, 44],
    piano: [70, 68, 63, 59, 58, 56],
  };
  const trombone = INSTRUMENTS.find((item) => item.id === "trombone");
  const piano = INSTRUMENTS.find((item) => item.id === "piano");
  for (const instrument of [trombone, piano]) {
    const mei = phraseMEI(getKey("Ab"), instrument.id, lesson.applicationId, instrument.clef);
    assert.equal(clefShape(mei), instrument.clef === "bass" ? "F" : "G", instrument.id);
    const midis = engravedMidis(mei);
    assert.deepEqual(midis, expected[instrument.id], instrument.id);
    assert.ok(midis.every((midi, index) => index === 0 || midi < midis[index - 1]), instrument.id);
  }
});

const EXHAUSTIVE = process.env.DUOJAZZ_EXHAUSTIVE === "1";

test("engraved spelling round-trips to the shown MIDI in every key, instrument, and lesson", () => {
  const modes = ["phrase", "landing", "model"];
  const representativeKeys = ["C", "Bb", "F#"].map((id) => getKey(id));
  const representativeInstruments = ["trombone", "piano", "trumpet", "alto-sax"]
    .map((id) => INSTRUMENTS.find((item) => item.id === id));
  const coreMatrixApps = new Set([
    "minor-home", "emr-learn", "bo-learn", "lotus-inspired-learn", "tune-st-thomas-cmar", "tones-major7",
  ]);

  const cases = [];
  if (EXHAUSTIVE) {
    const seenApps = new Set();
    for (const lesson of LESSONS) {
      if (seenApps.has(lesson.applicationId)) continue;
      seenApps.add(lesson.applicationId);
      cases.push({ lesson, keys: KEYS, instruments: INSTRUMENTS, modes });
    }
  } else {
    const seenApps = new Set();
    const seenQualities = new Set();
    const seenVariants = new Set();
    for (const lesson of LESSONS) {
      if (seenApps.has(lesson.applicationId)) continue;
      seenApps.add(lesson.applicationId);
      if (lesson.group === "chart-tones") {
        if (lesson.chartTimed) {
          cases.push({
            lesson,
            keys: representativeKeys.slice(0, 2),
            instruments: [representativeInstruments[1], representativeInstruments[2]],
            modes: ["landing"],
          });
        } else if (lesson.chordQuality && !seenQualities.has(lesson.chordQuality)) {
          seenQualities.add(lesson.chordQuality);
          cases.push({ lesson, keys: KEYS, instruments: INSTRUMENTS, modes: ["phrase"] });
        }
        continue;
      }
      if (lesson.group === "apply-ideas") {
        if (seenVariants.has(lesson.applicationId)) continue;
        seenVariants.add(lesson.applicationId);
        cases.push({
          lesson,
          keys: representativeKeys.slice(0, 1),
          instruments: [representativeInstruments[0]],
          modes: ["phrase"],
        });
        continue;
      }
      if (lesson.group === "application-practice") {
        const app = applicationById(lesson.applicationId);
        const variantKey = `${app.workbookApplicationId}:${app.workbookVariantId}`;
        if (seenVariants.has(variantKey)) continue;
        seenVariants.add(variantKey);
        cases.push({
          lesson,
          keys: representativeKeys.slice(0, 2),
          instruments: [representativeInstruments[0], representativeInstruments[2]],
          modes: ["phrase", "landing"],
        });
        continue;
      }
      if (coreMatrixApps.has(lesson.applicationId)) {
        cases.push({ lesson, keys: KEYS, instruments: INSTRUMENTS, modes });
      } else {
        cases.push({ lesson, keys: representativeKeys, instruments: representativeInstruments, modes });
      }
    }
  }

  for (const entry of cases) {
    for (const key of entry.keys) {
      for (const instrument of entry.instruments) {
        for (const mode of entry.modes) {
          const mei = meiForMode(mode, key, instrument, entry.lesson.applicationId);
          const got = engravedMidis(mei);
          const expected = expectedEngravedMidis({
            concertKey: key,
            displayMode: instrument.id,
            applicationId: entry.lesson.applicationId,
            mode,
          });
          const index = got.findIndex((midi, note) => midi !== expected[note]);
          assert.equal(
            got.length,
            expected.length,
            `${entry.lesson.id} ${key.id} ${instrument.id} ${mode} count ${got.length} != ${expected.length}`,
          );
          assert.equal(
            index,
            -1,
            `${entry.lesson.id} ${key.id} ${instrument.id} ${mode} note ${index}: ${got[index]} != ${expected[index]}`,
          );
        }
      }
    }
  }
});

function beamNote(beats, pname, oct, dur) {
  return {
    beats,
    beamable: beats < 1,
    pname,
    oct,
    xml: `<note pname="${pname}" oct="${oct}" dur="${dur}"/>`,
  };
}

function beamRest(beats, dur) {
  return { beats, beamable: false, xml: `<rest dur="${dur}"/>` };
}

function plainBeams(mei) {
  const body = String(mei).replace(/<tuplet\b[\s\S]*?<\/tuplet>/g, "");
  return [...body.matchAll(/<beam\b([^>]*)>([\s\S]*?)<\/beam>/g)].map((match) => ({
    attrs: match[1],
    inner: match[2],
    durs: [...match[2].matchAll(/\bdur="(\d+)"/g)].map((item) => item[1]),
  }));
}

function writtenBeats(inner) {
  let total = 0;
  for (const note of inner.matchAll(/<note\b([^>]*)\/?>/g)) {
    const dur = Number(note[1].match(/\bdur="(\d+)"/)?.[1] ?? 0);
    const dots = Number(note[1].match(/\bdots="(\d+)"/)?.[1] ?? 0);
    let beats = 4 / dur;
    if (dots) beats *= 1.5;
    total += beats;
  }
  return total;
}

test("eighths beam in half-bar groups of four, and shorter notes stay on the beat", () => {
  assert.equal(meiDurAttrs(0.125), 'dur="32"');
  assert.equal(meiDurAttrs(0.25), 'dur="16"');
  assert.equal(meiDurAttrs(0.5), 'dur="8"');
  const thirtySeconds = groupLayerTokens(
    Array.from({ length: 8 }, () => beamNote(0.125, "b", 3, "32")),
    "bass",
  );
  assert.equal([...thirtySeconds.matchAll(/<beam\b/g)].length, 1);
  assert.match(thirtySeconds, /stem\.dir="down"/);
  const fourEighths = groupLayerTokens(
    Array.from({ length: 4 }, () => beamNote(0.5, "g", 2, "8")),
    "bass",
  );
  assert.deepEqual(plainBeams(fourEighths).map((beam) => beam.durs.join("+")), ["8+8+8+8"]);
  assert.match(fourEighths, /stem\.dir="up"/);
  const eightEighths = groupLayerTokens(
    Array.from({ length: 8 }, () => beamNote(0.5, "c", 3, "8")),
    "bass",
  );
  assert.deepEqual(plainBeams(eightEighths).map((beam) => beam.durs.join("+")), ["8+8+8+8", "8+8+8+8"]);
  const fromBeat2 = groupLayerTokens(
    Array.from({ length: 4 }, () => beamNote(0.5, "c", 3, "8")),
    "bass",
    1,
  );
  assert.deepEqual(plainBeams(fromBeat2).map((beam) => beam.durs.join("+")), ["8+8", "8+8"]);
  const sixteenths = groupLayerTokens(
    Array.from({ length: 8 }, () => beamNote(0.25, "d", 3, "16")),
    "bass",
  );
  assert.deepEqual(plainBeams(sixteenths).map((beam) => beam.durs.join("+")), ["16+16+16+16", "16+16+16+16"]);
  assert.doesNotMatch(sixteenths, /breaksec=/);
  const broken = groupLayerTokens([
    beamNote(0.25, "c", 3, "16"),
    beamRest(0.25, "16"),
    beamNote(0.25, "d", 3, "16"),
    beamNote(0.25, "e", 3, "16"),
  ], "bass");
  assert.equal([...broken.matchAll(/<beam\b/g)].length, 1);
  assert.match(broken, /^<note /);
  const restSplit = groupLayerTokens([
    beamNote(0.5, "c", 3, "8"),
    beamNote(0.5, "d", 3, "8"),
    beamRest(1, "4"),
    beamNote(0.5, "e", 3, "8"),
    beamNote(0.5, "f", 3, "8"),
    beamNote(0.5, "g", 3, "8"),
    beamNote(0.5, "a", 3, "8"),
  ], "bass");
  assert.deepEqual(plainBeams(restSplit).map((beam) => beam.durs.join("+")), ["8+8", "8+8+8+8"]);
  const tupletSplit = groupLayerTokens([
    ...Array.from({ length: 4 }, () => beamNote(0.5, "c", 3, "8")),
    {
      type: "tuplet",
      beats: 1,
      notes: ["g", "a", "b"].map((pname) => beamNote(1 / 3, pname, 3, "8")),
    },
    beamNote(0.5, "c", 4, "8"),
    beamNote(0.5, "d", 4, "8"),
  ], "bass");
  assert.deepEqual(plainBeams(tupletSplit).map((beam) => beam.durs.join("+")), ["8+8+8+8", "8+8"]);
  assert.match(tupletSplit, /<tuplet\b/);
  const mixed = groupLayerTokens([
    beamNote(0.5, "c", 3, "8"),
    beamNote(0.25, "d", 3, "16"),
    beamNote(0.25, "e", 3, "16"),
    beamNote(0.25, "f", 3, "16"),
    beamNote(0.25, "g", 3, "16"),
    beamNote(0.5, "a", 3, "8"),
  ], "bass");
  const mixedBeams = plainBeams(mixed);
  assert.deepEqual(mixedBeams.map((beam) => beam.durs.join("+")), ["8+16+16+16+16+8"]);
  assert.equal([...mixed.matchAll(/breaksec="1"/g)].length, 1);
  const thirtyMix = groupLayerTokens([
    beamNote(0.5, "c", 3, "8"),
    ...Array.from({ length: 8 }, () => beamNote(0.125, "d", 3, "32")),
    beamNote(0.5, "e", 3, "8"),
  ], "bass");
  assert.equal(plainBeams(thirtyMix).length, 1);
  assert.equal([...thirtyMix.matchAll(/breaksec="1"/g)].length, 1);
  const gts = plainBeams(phraseMEI(getKey("G"), "concert", "gts-learn"));
  assert.deepEqual(
    gts.filter((beam) => beam.durs.every((dur) => dur === "8")).map((beam) => beam.durs.length),
    [4, 4, 4, 4],
  );
  const nnr = phraseMEI(getKey("C"), "concert", "nnr-learn");
  const beams = plainBeams(nnr);
  assert.ok(beams.some((beam) => beam.durs.join("+").includes("8+16+16")), beams.map((beam) => beam.durs.join("+")).join(" "));
  for (const beam of beams) {
    const subOnly = beam.durs.every((dur) => Number(dur) >= 16);
    assert.ok(writtenBeats(beam.inner) <= (subOnly ? 1 : 2) + 1e-6, beam.durs.join("+"));
    const stems = [...beam.inner.matchAll(/stem\.dir="(up|down)"/g)].map((item) => item[1]);
    assert.ok(stems.length >= 2);
    assert.ok(stems.every((stem) => stem === stems[0]));
    assert.match(beam.attrs, new RegExp(`stem\\.dir="${stems[0]}"`));
  }
});

test("long cue labels wrap at a word instead of overflowing the next bar", () => {
  assert.equal(wrapCueLines("HERE"), "HERE");
  assert.equal(wrapCueLines("Get ready"), "Get ready");
  assert.equal(wrapCueLines("Guide tone sequence"), "Guide tone<lb/>sequence");
  const st = landingMEI(getKey("C"), "concert", "tune-st-thomas", "bass", 0, { showCues: true });
  assert.match(st, /Guide tone<lb\/>sequence/);
  assert.doesNotMatch(st, /Get ready<lb\/>/);
});

test("meiNoteIdGroups maps one group per logical expected note across ties and skips slashes", () => {
  for (const lessonId of ["learn-lick", "lotus-inspired-learn", "south-of-the-river-learn", "integrate-minor-home"]) {
    const lesson = LESSONS.find((item) => item.id === lessonId);
    const session = createSession({ lessonId, startKeyId: "G" });
    const expected = expectedNotesFor(session);
    const isolated = lesson.kind === "learn" || lesson.kind === "master";
    const mei = isolated
      ? phraseMEI(getKey("G"), session.displayMode, lesson.applicationId, session.clef)
      : landingMEI(getKey("G"), session.displayMode, lesson.applicationId, session.clef);
    const groups = meiNoteIdGroups(mei);
    assert.equal(groups.length, expected.length, `${lessonId} group count`);
    assert.ok(groups.every((group) => group.length >= 1 && group.every((id) => /^n\d+$/.test(id))));
  }

  // Tied noteheads share one logical index; slash heads are excluded.
  const synthetic = `
    <measure n="1"><staff n="1"><layer n="1">
      <note xml:id="n1" type="slash" pname="d" oct="3" dur="4"/>
      <note xml:id="n2" pname="a" oct="3" dur="4"/>
      <note xml:id="n3" pname="g" oct="3" dur="2" tie="i"/>
    </layer></staff></measure>
    <measure n="2"><staff n="1"><layer n="1">
      <note xml:id="n4" pname="g" oct="3" dur="4" tie="m"/>
      <note xml:id="n5" pname="g" oct="3" dur="4" tie="t"/>
      <note xml:id="n6" pname="d" oct="3" dur="2"/>
    </layer></staff></measure>`;
  assert.deepEqual(meiNoteIdGroups(synthetic), [["n2"], ["n3", "n4", "n5"], ["n6"]]);
});
