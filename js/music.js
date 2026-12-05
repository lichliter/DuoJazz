/**
 * Interval-based lick engine for the DuoJazz web app.
 * Registry lives in registry.js; this file transposes, spells, engraves, and schedules.
 */

import {
  ALL_APPLICATIONS,
  APPLICATIONS as REGISTRY_APPLICATIONS,
  LICKS,
  FORMS,
  applicationById as registryApplication,
  lickById,
  formById,
  lickForApplication,
  formForApplication,
  lickNoteElements,
  lickTotalBeats,
  formBeats,
  formBarStarts,
  formMeterBeats,
  barBeatStart,
  barNumberAtBeat,
  learnBeatsFor,
  formBeatsFor,
  applicationKeyQuality,
  phraseSpanBars,
  spotsFor,
  elementsForSpot,
  TROMBONE_LOW_MIDI,
  TROMBONE_HIGH_MIDI,
  REGISTER_FLOOR_MIDI,
  REGISTER_CEIL_MIDI,
} from "./registry.js";
import {
  instrumentFromDisplay,
  writtenSemitones,
} from "./instruments.js";

export {
  ALL_APPLICATIONS,
  lickById,
  formById,
  lickForApplication,
  formForApplication,
  learnBeatsFor,
  formBeatsFor,
  formBarStarts,
  formMeterBeats,
  barBeatStart,
  barNumberAtBeat,
  applicationKeyQuality,
  phraseSpanBars,
  TROMBONE_LOW_MIDI,
  TROMBONE_HIGH_MIDI,
  REGISTER_FLOOR_MIDI,
  REGISTER_CEIL_MIDI,
};

const CMAR = lickById("cmar");
const AL_FORM = formById("autumn-leaves-8");

export const PHRASE_ID = "cry-me-a-river-minor-cell";
export const PHRASE_NAME = "Cry Me a River cell";
export const PHRASE_SOURCE = {
  shape: "9–1–5–♭3–2–1 from a minor tonic",
  rhythm: "quarter, eighth-note triplet, two eighths, quarter rest (one bar)",
  contour: "ninth above the tonic octave, down to 1, leap to 5, scale down ♭3–2–1",
  reference: "Common jazz-vocabulary minor cell (C minor: D–C–G–Eb–D–C). Concert G minor in trombone register sounds A3–G3–D3–Bb2–A2–G2.",
  notUsed: "DuoJazz BuiltInLicks.iiviCryMeEnclosure (id iivi-cry-me-enclosure) is a major ii–V–I double-enclosure (5–3–9–6–7…), not this cell",
};

export const FORM_ID = "autumn-leaves-opening-8";
export const FORM_TITLE = AL_FORM.title;
export const FORM_SOURCE = AL_FORM.source;

/** 9–1–5–♭3–2–1 from the cell’s minor tonic. Interval 14 is the ninth above the tonic octave. */
export const PHRASE_ELEMENTS = lickNoteElements(CMAR);

/**
 * Two octaves below MIDI 60+pc so concert G minor sits in a trombone
 * bass-clef register: A3–G3–D3–Bb2–A2–G2. Same offset for notation and model audio.
 * Melody register is a relative −1 / 0 / +1 octave on top of this default.
 */
export const PHRASE_OCTAVE = -2;
export const DEFAULT_CLEF = "bass";
export const DEFAULT_MELODY_REGISTER = 0;
export const MELODY_REGISTERS = [
  { id: -1, label: "−1 octave" },
  { id: 0, label: "Original" },
  { id: 1, label: "+1 octave" },
];

export function normalizeMelodyRegister(value) {
  const n = Number(value);
  return n === -1 || n === 1 ? n : DEFAULT_MELODY_REGISTER;
}

export function melodyOctaveOffset(register = DEFAULT_MELODY_REGISTER, octaveBase = PHRASE_OCTAVE) {
  return octaveBase + normalizeMelodyRegister(register);
}

export function melodySemitoneShift(register = DEFAULT_MELODY_REGISTER) {
  return normalizeMelodyRegister(register) * 12;
}

export const PHRASE_BEATS = lickTotalBeats(CMAR);
export const CELL_BEATS = 8;
export const BARS_PER_CHORUS = 8;
export const BEATS_PER_BAR = 4;
export const CHORUS_BEATS = BARS_PER_CHORUS * BEATS_PER_BAR;
export const COUNT_IN_BEATS = 4;
export const DEFAULT_KEY_ID = "G";
export const DEFAULT_APPLICATION_ID = "minor-home";

export const KEYS = [
  { id: "C", pc: 0, name: "C", usesFlats: false, abc: "C" },
  { id: "F", pc: 5, name: "F", usesFlats: true, abc: "F" },
  { id: "Bb", pc: 10, name: "B♭", usesFlats: true, abc: "Bb" },
  { id: "Eb", pc: 3, name: "E♭", usesFlats: true, abc: "Eb" },
  { id: "Ab", pc: 8, name: "A♭", usesFlats: true, abc: "Ab" },
  { id: "Db", pc: 1, name: "D♭", usesFlats: true, abc: "Db" },
  { id: "Gb", pc: 6, name: "G♭", usesFlats: true, abc: "Gb" },
  { id: "G", pc: 7, name: "G", usesFlats: false, abc: "G" },
  { id: "D", pc: 2, name: "D", usesFlats: false, abc: "D" },
  { id: "A", pc: 9, name: "A", usesFlats: false, abc: "A" },
  { id: "E", pc: 4, name: "E", usesFlats: false, abc: "E" },
  { id: "B", pc: 11, name: "B", usesFlats: false, abc: "B" },
  { id: "F#", pc: 6, name: "F♯", usesFlats: false, abc: "F#" },
  { id: "C#", pc: 1, name: "C♯", usesFlats: false, abc: "C#" },
];

export const PRIMARY_KEY_IDS = ["G", "C", "D", "F", "Bb", "A", "Eb", "E"];

const SHARP = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLAT = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const DEGREE_FROM_I = ["1", "♭2", "2", "♭3", "3", "4", "♯4", "5", "♭6", "6", "♭7", "7"];

const QUALITY_ASCII = {
  minor7: "m7",
  dominant7: "7",
  major7: "maj7",
  minor7b5: "m7♭5",
  minor6: "m6",
  halfdim7: "ø7",
  dominant7b9: "7♭9",
  minor: "m",
  minorb6: "m♭6",
  major6: "6",
  dominant7b13: "7♭13",
  dominant7s11: "7♯11",
  dominant7s5: "7♯5",
  dominant7s9: "7♯9",
  dominant7alt: "7alt",
  diminished7: "°7",
  dominant9: "9",
  dominant7sus: "7sus",
  minormaj7: "mΔ7",
  minor11: "m11",
  major7b5: "maj7♭5",
  major7s5: "maj7♯5",
  minors5: "m♯5",
  diminishedmaj7: "°Δ7",
};

/**
 * Symbols drawn on the staff and in the chart.
 * Minor is a minus (−) and major seventh is a triangle (△).
 * Half-diminished is ø (minor7b5 and halfdim7), diminished is °.
 */
export const CHORD_QUALITY_SYMBOL = Object.freeze({
  minor7: "−7",
  dominant7: "7",
  major7: "△7",
  minor7b5: "ø7",
  minor6: "−6",
  halfdim7: "ø7",
  dominant7b9: "7♭9",
  minor: "−",
  minorb6: "−♭6",
  major6: "6",
  dominant7b13: "7♭13",
  dominant7s11: "7♯11",
  dominant7s5: "7♯5",
  dominant7s9: "7♯9",
  dominant7alt: "7alt",
  diminished7: "°7",
  dominant9: "9",
  dominant7sus: "7sus",
  minormaj7: "−△7",
  minor11: "−11",
  major7b5: "△7♭5",
  major7s5: "△7♯5",
  minors5: "−♯5",
  diminishedmaj7: "°△7",
});

const QUALITY_ABC = CHORD_QUALITY_SYMBOL;

const QUALITY_INTERVALS = {
  minor7: [0, 3, 7, 10],
  dominant7: [0, 4, 7, 10],
  major7: [0, 4, 7, 11],
  minor7b5: [0, 3, 6, 10],
  minor6: [0, 3, 7, 9],
  halfdim7: [0, 3, 6, 10],
  dominant7b9: [0, 4, 7, 10, 13],
  minor: [0, 3, 7],
  minorb6: [0, 3, 7, 8],
  major6: [0, 4, 7, 9],
  dominant7b13: [0, 4, 8, 10],
  dominant7s11: [0, 4, 6, 10],
  dominant7s5: [0, 4, 8, 10],
  dominant7s9: [0, 4, 7, 10, 15],
  dominant7alt: [0, 4, 6, 8, 10, 13],
  diminished7: [0, 3, 6, 9],
  dominant9: [0, 4, 7, 10, 14],
  dominant7sus: [0, 5, 7, 10],
  minormaj7: [0, 3, 7, 11],
  minor11: [0, 3, 7, 10, 14, 17],
  major7b5: [0, 4, 6, 11],
  major7s5: [0, 4, 8, 11],
  minors5: [0, 3, 8],
  diminishedmaj7: [0, 3, 6, 11],
};

const GUIDE_INTERVALS = {
  minor7: [3, 10],
  dominant7: [4, 10],
  major7: [4, 11],
  minor7b5: [3, 10],
  minor6: [3, 9],
  halfdim7: [3, 10],
  dominant7b9: [4, 10],
  minor: [3, 7],
  minorb6: [3, 8],
  major6: [4, 9],
  dominant7b13: [4, 10],
  dominant7s11: [4, 10],
  dominant7s5: [4, 10],
  dominant7s9: [4, 10],
  dominant7alt: [4, 10],
  diminished7: [3, 9],
  dominant9: [4, 10],
  dominant7sus: [5, 10],
  minormaj7: [3, 11],
  minor11: [3, 10],
  major7b5: [4, 11],
  major7s5: [4, 11],
  minors5: [3, 8],
  diminishedmaj7: [3, 11],
};

const AL_FUNCTION = ["iv-7", "♭VII7", "♭IIImaj7", "♭VImaj7", "iiø7", "V7", "i6", "i6"];

/** One chord per bar, intervals from the excerpt’s minor tonic (G on the source chart). */
export const FORM_BARS = AL_FORM.bars.map((spec, index) => ({
  bar: index + 1,
  intervalFromTonic: spec.chords[0].intervalFromTonic,
  quality: spec.chords[0].quality,
  functionLabel: AL_FUNCTION[index],
}));

export const APPLICATIONS = REGISTRY_APPLICATIONS;

export function getKey(id) {
  return KEYS.find((key) => key.id === id) ?? KEYS.find((key) => key.id === DEFAULT_KEY_ID) ?? KEYS[0];
}

export function applicationById(id) {
  return registryApplication(id);
}

export function lickNoun(applicationId) {
  return lickForApplication(applicationId).id === "cmar" ? "cell" : "lick";
}

export function spotStartBars(applicationId) {
  return [...new Set(spotsFor(applicationId).map((spot) => spot.bar))].sort((a, b) => a - b);
}

export function prepareBar(applicationId) {
  const starts = spotStartBars(applicationId);
  const first = starts[0] ?? applicationById(applicationId).phraseStartBar ?? 1;
  return Math.max(1, first - 1);
}

export function cueCaption(bar, applicationId = DEFAULT_APPLICATION_ID) {
  const app = applicationById(applicationId);
  const spots = spotsFor(applicationId);
  const here = spots.find((spot) => spot.bar === bar);
  if (here) {
    if (app.copyKind === "tune") return lickById(here.lickId ?? app.lickId).shortName;
    return "";
  }
  return "";
}

const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];
const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const NATURAL_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MAJOR_SIG_COUNT = {
  C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, "F#": 6, "C#": 7,
  F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7,
};

/**
 * One spelling for every pitch class. Flat-leaning, trombone-friendly, at most
 * six accidentals — except A♭ minor, which Brian wants as seven flats.
 * C♯ and F♯ minor stay sharp; D♭ and G♭ minor would need double flats.
 */
export const MAJOR_SPELLINGS = [
  { pc: 0, id: "C", name: "C", abc: "C", usesFlats: false, sigCount: 0 },
  { pc: 1, id: "Db", name: "D♭", abc: "Db", usesFlats: true, sigCount: -5 },
  { pc: 2, id: "D", name: "D", abc: "D", usesFlats: false, sigCount: 2 },
  { pc: 3, id: "Eb", name: "E♭", abc: "Eb", usesFlats: true, sigCount: -3 },
  { pc: 4, id: "E", name: "E", abc: "E", usesFlats: false, sigCount: 4 },
  { pc: 5, id: "F", name: "F", abc: "F", usesFlats: true, sigCount: -1 },
  { pc: 6, id: "Gb", name: "G♭", abc: "Gb", usesFlats: true, sigCount: -6 },
  { pc: 7, id: "G", name: "G", abc: "G", usesFlats: false, sigCount: 1 },
  { pc: 8, id: "Ab", name: "A♭", abc: "Ab", usesFlats: true, sigCount: -4 },
  { pc: 9, id: "A", name: "A", abc: "A", usesFlats: false, sigCount: 3 },
  { pc: 10, id: "Bb", name: "B♭", abc: "Bb", usesFlats: true, sigCount: -2 },
  { pc: 11, id: "B", name: "B", abc: "B", usesFlats: false, sigCount: 5 },
];

export const MINOR_SPELLINGS = [
  { pc: 0, id: "C", name: "C", short: "Cm", abc: "Cmin", usesFlats: true, sigCount: -3 },
  { pc: 1, id: "C#", name: "C♯", short: "C♯m", abc: "C#min", usesFlats: false, sigCount: 4 },
  { pc: 2, id: "D", name: "D", short: "Dm", abc: "Dmin", usesFlats: true, sigCount: -1 },
  { pc: 3, id: "Eb", name: "E♭", short: "E♭m", abc: "Ebmin", usesFlats: true, sigCount: -6 },
  { pc: 4, id: "E", name: "E", short: "Em", abc: "Emin", usesFlats: false, sigCount: 1 },
  { pc: 5, id: "F", name: "F", short: "Fm", abc: "Fmin", usesFlats: true, sigCount: -4 },
  { pc: 6, id: "F#", name: "F♯", short: "F♯m", abc: "F#min", usesFlats: false, sigCount: 3 },
  { pc: 7, id: "G", name: "G", short: "Gm", abc: "Gmin", usesFlats: true, sigCount: -2 },
  { pc: 8, id: "Ab", name: "A♭", short: "A♭m", abc: "Abmin", usesFlats: true, sigCount: -7 },
  { pc: 9, id: "A", name: "A", short: "Am", abc: "Amin", usesFlats: false, sigCount: 0 },
  { pc: 10, id: "Bb", name: "B♭", short: "B♭m", abc: "Bbmin", usesFlats: true, sigCount: -5 },
  { pc: 11, id: "B", name: "B", short: "Bm", abc: "Bmin", usesFlats: false, sigCount: 2 },
];

export function spellingRow(pc, quality = "minor") {
  const table = quality === "major" ? MAJOR_SPELLINGS : MINOR_SPELLINGS;
  return table.find((row) => row.pc === wrapPc(pc)) ?? table[0];
}

export function keySignatureCount(shownKey) {
  if (Number.isFinite(shownKey?.sigCount)) return shownKey.sigCount;
  const minor = String(shownKey?.abc ?? "").endsWith("min");
  if (Number.isFinite(shownKey?.pc)) return spellingRow(shownKey.pc, minor ? "minor" : "major").sigCount;
  if (minor) {
    const relativePc = wrapPc((shownKey?.pc ?? 0) + 3);
    const relative = KEYS.find((key) => key.pc === relativePc && key.usesFlats === shownKey.usesFlats)
      ?? KEYS.find((key) => key.pc === relativePc)
      ?? shownKey;
    return MAJOR_SIG_COUNT[relative?.abc] ?? 0;
  }
  return MAJOR_SIG_COUNT[shownKey?.abc] ?? 0;
}

export function keySignatureByLetter(shownKey) {
  const n = keySignatureCount(shownKey);
  const map = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  if (n > 0) {
    for (let i = 0; i < n && i < SHARP_ORDER.length; i += 1) map[SHARP_ORDER[i]] = 1;
  } else if (n < 0) {
    for (let i = 0; i < -n && i < FLAT_ORDER.length; i += 1) map[FLAT_ORDER[i]] = -1;
  }
  return map;
}

const ACCIDENTAL_GLYPH = { "-2": "𝄫", "-1": "♭", 0: "", 1: "♯", 2: "𝄪" };

/** Spell a pitch class with the key signature's letters (C♭, F♭) instead of an enharmonic. */
export function spellPitchInKey(pc, shownKey) {
  const target = wrapPc(pc);
  const sig = keySignatureByLetter(shownKey);
  const prefer = shownKey?.usesFlats ? -1 : 1;
  let best = null;
  for (const letter of LETTERS) {
    for (const acc of [-2, -1, 0, 1, 2]) {
      if (wrapPc(NATURAL_PC[letter] + acc) !== target) continue;
      const delta = Math.abs(acc - (sig[letter] ?? 0));
      const cost = delta * 10 + Math.abs(acc) + (acc === prefer || acc === 0 ? 0 : 0.5);
      if (!best || cost < best.cost) best = { letter, acc, cost };
    }
  }
  const name = `${best.letter}${ACCIDENTAL_GLYPH[best.acc] ?? ""}`;
  return { name, letter: best.letter, acc: best.acc };
}

/** Scientific octave of the written letter. `acc` is that letter's accidental, from −2 to 2. */
export function spelledOctave(midi, acc) {
  return Math.floor((midi - acc) / 12) - 1;
}

/** Sounding MIDI for a written letter, accidental, and scientific octave. */
export function midiForSpelledPitch(letter, acc, octave) {
  const pc = NATURAL_PC[String(letter).toUpperCase()];
  return (octave + 1) * 12 + pc + acc;
}

export function newBarState(shownKey) {
  return { sig: keySignatureByLetter(shownKey), written: new Map() };
}

export function wrapPc(pc) {
  return ((pc % 12) + 12) % 12;
}

export function pitchName(pc, usesFlats) {
  return (usesFlats ? FLAT : SHARP)[wrapPc(pc)];
}

export function minorSpelling(key) {
  const row = spellingRow(key.pc, "minor");
  return {
    ...key,
    pc: row.pc,
    usesFlats: row.usesFlats,
    abc: row.abc,
    name: `${row.name} minor`,
    shortName: row.short,
    sigCount: row.sigCount,
  };
}

export function majorSpelling(key) {
  const row = spellingRow(key.pc, "major");
  return {
    ...key,
    pc: row.pc,
    usesFlats: row.usesFlats,
    abc: row.abc,
    name: `${row.name} major`,
    shortName: row.name,
    sigCount: row.sigCount,
  };
}

export function writtenKeyFromConcert(concertKey, semitones = 2) {
  const amount = typeof semitones === "number" ? semitones : writtenSemitones(semitones);
  const writtenPc = wrapPc(concertKey.pc + amount);
  const match = KEYS.find((key) => key.pc === writtenPc) ?? concertKey;
  return { ...match, pc: writtenPc };
}

export function displayKey(concertKey, displayMode, quality = "minor") {
  const shift = writtenSemitones(displayMode);
  const raw = shift ? writtenKeyFromConcert(concertKey, shift) : concertKey;
  return quality === "major" ? majorSpelling(raw) : minorSpelling(raw);
}

export function chordRootPc(concertTonicPc, intervalFromTonic) {
  return wrapPc(concertTonicPc + intervalFromTonic);
}

export function shownPc(concertPc, displayMode) {
  return wrapPc(concertPc + writtenSemitones(displayMode));
}

export function chordDisplayName(concertTonic, intervalFromTonic, quality, displayMode) {
  const concertRoot = chordRootPc(concertTonic.pc, intervalFromTonic);
  const shown = shownPc(concertRoot, displayMode);
  const shownKey = displayKey(concertTonic, displayMode, "minor");
  const usesFlats = displayKey(concertTonic, displayMode, applicationKeyQualityFromTonic(concertTonic)).usesFlats
    ?? shownKey.usesFlats;
  return `${spellChordRoot(shown, shownKey, usesFlats)}${QUALITY_ASCII[quality] ?? QUALITY_ASCII.dominant7}`;
}

function applicationKeyQualityFromTonic() {
  return "minor";
}

function usesFlatsFor(concertKey, displayMode, quality) {
  return displayKey(concertKey, displayMode, quality).usesFlats;
}

export function phraseDurationBeats(applicationId = DEFAULT_APPLICATION_ID) {
  return lickTotalBeats(lickForApplication(applicationId));
}

export function midiForInterval(concertTonicPc, interval, octaveOffset = PHRASE_OCTAVE) {
  return 60 + concertTonicPc + interval + octaveOffset * 12;
}

export function registerWindow(displayMode) {
  const instrument = instrumentFromDisplay(displayMode);
  if (instrument && Number.isFinite(instrument.rangeLow) && Number.isFinite(instrument.rangeHigh)) {
    return { floor: instrument.rangeLow, ceil: instrument.rangeHigh };
  }
  return { floor: REGISTER_FLOOR_MIDI, ceil: REGISTER_CEIL_MIDI };
}

function octaveFitScore(min, max, oct, preferred, floor = REGISTER_FLOOR_MIDI, ceil = REGISTER_CEIL_MIDI) {
  const below = Math.max(0, floor - min);
  const above = Math.max(0, max - ceil);
  // Keep the C3 floor when the span cannot also fit under Bb4.
  return below * 100 + above * 8 + Math.abs(oct - preferred) * 0.25;
}

function candidateOctaves(preferred) {
  return [preferred - 2, preferred - 1, preferred, preferred + 1, preferred + 2];
}

function bestOctaveForNotes(notes, tonicPc, preferred, displayMode) {
  if (!notes.length) return preferred;
  const { floor, ceil } = registerWindow(displayMode);
  let best = preferred;
  let bestScore = Infinity;
  for (const oct of candidateOctaves(preferred)) {
    const midis = notes.map((note) => midiForInterval(tonicPc, note.interval, oct));
    const score = octaveFitScore(Math.min(...midis), Math.max(...midis), oct, preferred, floor, ceil);
    if (score < bestScore) {
      bestScore = score;
      best = oct;
    }
  }
  return best;
}

function preferredLickOctave(lick, tonicPc) {
  const reference = tonicPc + (lick.octaveReferenceInterval ?? 0);
  return lick.octave + (wrapPc(reference) - reference) / 12;
}

export function lickOctaveForKey(lick, keyPc, displayMode) {
  return bestOctaveForNotes(lickNoteElements(lick), keyPc, preferredLickOctave(lick, keyPc), displayMode);
}

export function octaveForSpot(lick, concertTonicPc, spot, elements, displayMode) {
  const notes = (elements ?? lick.elements).filter((el) => el.type === "note");
  const tonic = wrapPc(concertTonicPc + (spot.anchorInterval ?? 0));
  return bestOctaveForNotes(notes, tonic, preferredLickOctave(lick, tonic), displayMode);
}

export function spotOctavesFor(applicationId, concertTonicPc, displayMode) {
  const app = applicationById(applicationId);
  const spots = spotsFor(applicationId);
  return spots.map((spot, index) => {
    const lick = lickById(spot.lickId ?? app.lickId);
    const { elements } = elementsForSpot(app, spot, spots[index + 1]);
    return octaveForSpot(lick, concertTonicPc, spot, elements, displayMode);
  });
}

export function octaveForApplication(applicationId, concertTonicPc, displayMode) {
  const app = applicationById(applicationId);
  const lick = lickForApplication(applicationId);
  const spots = spotsFor(applicationId);
  const notes = [];
  spots.forEach((spot, index) => {
    const { elements } = elementsForSpot(app, spot, spots[index + 1]);
    const tonic = wrapPc(concertTonicPc + (spot.anchorInterval ?? 0));
    for (const el of elements) {
      if (el.type === "note") notes.push({ tonic, interval: el.interval });
    }
  });
  if (!notes.length) return lick.octave;
  const { floor, ceil } = registerWindow(displayMode);
  const preferred = preferredLickOctave(lick, notes[0].tonic);
  let best = preferred;
  let bestScore = Infinity;
  for (const oct of candidateOctaves(preferred)) {
    const midis = notes.map((note) => midiForInterval(note.tonic, note.interval, oct));
    const score = octaveFitScore(Math.min(...midis), Math.max(...midis), oct, preferred, floor, ceil);
    if (score < bestScore) {
      bestScore = score;
      best = oct;
    }
  }
  return best;
}

export function melodyMidiForInterval(
  concertTonicPc,
  interval,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  octaveBase = PHRASE_OCTAVE,
) {
  return midiForInterval(concertTonicPc, interval, melodyOctaveOffset(melodyRegister, octaveBase));
}

export function concertMidiToWritten(midi, displayMode) {
  return midi + writtenSemitones(displayMode);
}

export function spellMidi(midi, usesFlats) {
  const spelled = spellShownMidi(midi, Boolean(usesFlats));
  return { name: spelled.name, octave: spelled.octave, pc: spelled.pc };
}

/**
 * Spell a sounding MIDI on a letter, then take the octave from that letter.
 * C♭4 is MIDI 59 and B♯3 is MIDI 60. A boolean `shownKey` selects only flat or sharp names.
 */
export function spellShownMidi(midi, shownKey, usesFlats = null) {
  const pc = wrapPc(midi);
  const key = shownKey && typeof shownKey === "object" ? shownKey : null;
  const flats = usesFlats == null
    ? Boolean(key ? key.usesFlats : shownKey)
    : Boolean(usesFlats);
  const keyed = Boolean(key) && (usesFlats == null || flats === Boolean(key.usesFlats));
  const spelled = keyed ? spellPitchInKey(pc, key) : null;
  const name = spelled?.name ?? pitchName(pc, flats);
  const letter = spelled?.letter ?? name[0];
  const acc = spelled?.acc ?? accidentalValue(name);
  return { name, letter, acc, octave: spelledOctave(midi, acc), pc };
}

export function lickTonicName(shownKey, event) {
  const offset = wrapPc(event.cellTonicInterval ?? 0);
  return offset === 0
    ? spellPitchInKey(shownKey.pc, shownKey).name
    : spellingRow(shownKey.pc + offset, event.lickKeyQuality ?? "major").name;
}

/** Explicit scale steps preserve a phrase's letters, e.g. F♯ → G in G minor. */
export function spellMelodyMidi(midi, shownKey, event, usesFlats = null) {
  if (!Number.isInteger(event?.diatonicStep) || !Number.isFinite(shownKey?.pc)) {
    return spellShownMidi(midi, shownKey, usesFlats);
  }
  const tonicLetter = lickTonicName(shownKey, event)[0];
  const index = LETTERS.indexOf(tonicLetter) + event.diatonicStep;
  const letter = LETTERS[((index % 7) + 7) % 7];
  const pc = wrapPc(midi);
  const acc = ((pc - NATURAL_PC[letter] + 18) % 12) - 6;
  if (Math.abs(acc) > 2) return spellShownMidi(midi, shownKey, usesFlats);
  return { name: `${letter}${ACCIDENTAL_GLYPH[acc]}`, letter, acc, octave: spelledOctave(midi, acc), pc };
}

export function rhythmLabel(beats) {
  if (Math.abs(beats - 1 / 6) < 1e-6) return "sextuplet sixteenth";
  if (Math.abs(beats - 0.25) < 1e-6) return "sixteenth";
  if (Math.abs(beats - 1 / 3) < 1e-6) return "triplet eighth";
  if (beats === 0.5) return "eighth";
  if (beats === 1) return "quarter";
  if (beats === 2) return "half";
  if (beats === 2.5) return "tied half";
  if (beats === 4) return "whole";
  return `${beats} beats`;
}

export function degreeInI(interval) {
  if (interval === 14) return "9";
  if (interval === 15) return "♭10";
  const normalized = wrapPc(interval);
  const octave = interval >= 12 ? " (8ve)" : interval < 0 ? " (below)" : "";
  return `${DEGREE_FROM_I[normalized]}${octave}`;
}

export function phraseStartBeat(applicationId) {
  const first = spotStartBars(applicationId)[0] ?? applicationById(applicationId).phraseStartBar ?? 1;
  const form = formForApplication(applicationId);
  const meter = formMeterBeats(form);
  return meter ? (first - 1) * meter : barBeatStart(form, first);
}

/** 1-based bar for a beat on this application's form. 4/4 stays floor((beat+ε)/4)+1. */
export function applicationBarNumber(applicationId, beat) {
  if (!(beat >= 0)) return 1;
  const form = formForApplication(applicationId);
  const meter = formMeterBeats(form);
  if (meter) return Math.floor((beat + 1e-9) / meter) + 1;
  return barNumberAtBeat(form, beat);
}

function spotOrigin(applicationId, spot, pickupBeats) {
  const form = formForApplication(applicationId);
  const meter = formMeterBeats(form);
  const barStart = meter ? (spot.bar - 1) * meter : barBeatStart(form, spot.bar);
  return barStart + (spot.beatOffset ?? 0) - (pickupBeats || 0);
}

function timelineFromElements(elements, origin, cellTonicInterval, spotIndex, lickKeyQuality = null) {
  let beat = origin;
  const items = [];
  for (const el of elements) {
    items.push({
      ...el,
      beat,
      interval: el.type === "note" ? el.interval + cellTonicInterval : null,
      cellInterval: el.interval,
      cellTonicInterval,
      lickKeyQuality,
      role: "phrase",
      spotIndex,
    });
    beat += el.beats;
  }
  return items;
}

export function phraseTimeline(applicationId, isolated = false) {
  const app = applicationById(applicationId);
  const lick = lickById(app.lickId);
  if (isolated) {
    if (app.applyLesson && app.spots?.[0]) {
      const spot = app.spots[0];
      const rawPickup = spot.pickupBeats ?? app.pickupBeats ?? 0;
      const pickup = rawPickup > 0 ? rawPickup : 0;
      const anchor = spot.anchorInterval ?? app.cellTonicInterval ?? 0;
      return timelineFromElements(spot.elements, 0 - pickup, anchor, 0, lick.keyQuality);
    }
    const pickup = lick.pickupBeats > 0 ? lick.pickupBeats : 0;
    return timelineFromElements(lick.elements, 0 - pickup, app.cellTonicInterval ?? 0, 0, lick.keyQuality);
  }
  const spots = spotsFor(applicationId);
  const items = [];
  spots.forEach((spot, index) => {
    const { elements, pickupBeats } = elementsForSpot(app, spot, spots[index + 1]);
    const origin = spotOrigin(applicationId, spot, pickupBeats);
    const spotLick = lickById(spot.lickId ?? app.lickId);
    items.push(...timelineFromElements(elements, origin, spot.anchorInterval ?? 0, index, spotLick.keyQuality));
  });
  return items.sort((a, b) => a.beat - b.beat);
}

export function eventMelodyMidi(concertKey, event, melodyRegister, octaveBase) {
  const oct = event.octaveBase ?? octaveBase;
  if (event?.cellInterval == null) {
    return melodyMidiForInterval(concertKey.pc, event.interval, melodyRegister, oct);
  }
  return melodyMidiForInterval(
    wrapPc(concertKey.pc + (event.cellTonicInterval ?? 0)),
    event.cellInterval,
    melodyRegister,
    oct,
  );
}

export function withSpotOctaves(items, applicationId, concertTonicPc, displayMode) {
  const octaves = spotOctavesFor(applicationId, concertTonicPc, displayMode);
  return items.map((item) => ({
    ...item,
    octaveBase: octaves[item.spotIndex ?? 0] ?? octaves[0],
  }));
}

export function phraseEvents(applicationId, isolated = false) {
  return phraseTimeline(applicationId, isolated).filter((el) => el.type === "note");
}

export function modelSolo(applicationId) {
  const app = applicationById(applicationId);
  const lead = (app.leadIn ?? []).map((note) => ({ ...note, role: "lead" }));
  const resolve = (app.resolve ?? []).map((note) => ({ ...note, role: "resolve" }));
  return [...lead, ...phraseEvents(applicationId), ...resolve].sort((a, b) => a.beat - b.beat);
}

export function phraseNotes(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  melodyRegister = DEFAULT_MELODY_REGISTER,
) {
  const quality = applicationKeyQuality(applicationId);
  const shownKey = displayKey(concertKey, displayMode, quality);
  const concertSpell = quality === "major" ? majorSpelling(concertKey) : minorSpelling(concertKey);
  const octaveBase = octaveForApplication(applicationId, concertKey.pc, displayMode);
  const chords = learnChords(concertKey, displayMode, applicationId);
  return withSpotOctaves(phraseEvents(applicationId), applicationId, concertKey.pc, displayMode).map((event, index) => {
    const concertMidi = eventMelodyMidi(concertKey, event, melodyRegister, octaveBase);
    const shownMidi = concertMidiToWritten(concertMidi, displayMode);
    const chord = chordAtEventBeat(chords, event.beat);
    const spelled = spellMelodyMidi(shownMidi, shownKey, event, usesFlatsForChord(shownKey, chord));
    const concertSpelled = spellMelodyMidi(concertMidi, concertSpell, event, usesFlatsForChord(concertSpell, chord));
    return {
      index,
      startBeat: event.beat,
      beats: event.beats,
      interval: event.interval,
      cellInterval: event.cellInterval,
      concertMidi,
      shownMidi,
      shownName: `${spelled.name}${spelled.octave}`,
      concertName: `${concertSpelled.name}${concertSpelled.octave}`,
      degree: degreeInI(event.cellInterval),
      rhythm: rhythmLabel(event.beats),
      role: event.role,
      tuplet: event.tuplet,
      articulation: event.articulation,
      pickup: event.pickup,
      tie: event.tie,
    };
  });
}

/** Conventional major-key accidental family for a pitch class (Db/Gb over C#/F#). */
export function conventionalMajorUsesFlats(pc) {
  const match = KEYS.find((key) => key.pc === wrapPc(pc));
  return Boolean(match?.usesFlats);
}

/** Spell a chord symbol; `spellFrom` keeps a ii–V–I step in one family. */
export function chordSymbolFlats(concertTonic, displayMode, spec, keyQuality = "minor") {
  if (spec?.spellFrom != null) {
    const destShown = shownPc(wrapPc(concertTonic.pc + spec.spellFrom), displayMode);
    return conventionalMajorUsesFlats(destShown);
  }
  const shownKey = displayKey(concertTonic, displayMode, keyQuality);
  if (spec?.usesFlats != null) return Boolean(spec.usesFlats);
  return Boolean(shownKey.usesFlats);
}

function isSilentChord(spec) {
  return Boolean(spec?.nc) || spec?.quality === "nc";
}

function materializeChord(concertKey, displayMode, spec, startBeat, quality) {
  const durationBeats = spec.durationBeats ?? BEATS_PER_BAR;
  if (isSilentChord(spec)) {
    return {
      ...spec,
      nc: true,
      quality: "nc",
      startBeat,
      durationBeats,
      name: "N.C.",
      concertRootPc: null,
    };
  }
  const keyQuality = quality ?? "minor";
  const shownKey = displayKey(concertKey, displayMode, keyQuality);
  const flats = chordSymbolFlats(concertKey, displayMode, spec, keyQuality);
  const name = `${spellChordRoot(
    shownPc(chordRootPc(concertKey.pc, spec.intervalFromTonic), displayMode),
    shownKey,
    flats,
  )}${QUALITY_ASCII[spec.quality] ?? ""}${slashBassName(concertKey, spec, displayMode, { ...shownKey, usesFlats: flats })}`;
  return {
    ...spec,
    startBeat,
    durationBeats,
    name,
    concertRootPc: chordRootPc(concertKey.pc, spec.intervalFromTonic),
  };
}

export function chorusChords(concertKey, displayMode, applicationId) {
  const form = applicationId ? formForApplication(applicationId) : AL_FORM;
  const quality = form.keyQuality ?? "minor";
  const meter = formMeterBeats(form);
  const starts = meter ? null : formBarStarts(form);
  const chords = [];
  form.bars.forEach((barSpec, index) => {
    let beat = meter ? index * meter : (starts[index]?.start ?? index * BEATS_PER_BAR);
    const specs = Array.isArray(barSpec) ? barSpec : (barSpec.chords ?? []);
    for (const spec of specs) {
      chords.push(materializeChord(concertKey, displayMode, spec, beat, quality));
      beat += spec.durationBeats ?? meter ?? BEATS_PER_BAR;
    }
  });
  return chords;
}

export function learnChords(concertKey, displayMode, applicationId = DEFAULT_APPLICATION_ID) {
  const app = applicationById(applicationId);
  const form = formForApplication(applicationId);
  const quality = form.keyQuality ?? "minor";
  if (app.copyKind === "learn" || String(form.id).endsWith("-learn")) {
    return chorusChords(concertKey, displayMode, applicationId);
  }
  const tonic = {
    intervalFromTonic: app.cellTonicInterval,
    quality: "minor6",
    durationBeats: CELL_BEATS,
  };
  return [materializeChord(concertKey, displayMode, tonic, 0, quality)].map((chord) => ({
    ...chord,
    durationBeats: CELL_BEATS,
    bar: 1,
  }));
}

export function chordAtBeat(chords, beat) {
  return [...chords]
    .reverse()
    .find((chord) => beat >= chord.startBeat && beat < chord.startBeat + chord.durationBeats);
}

const ALTERED_FLAT_QUALITIES = new Set(["dominant7b9", "dominant7b13", "dominant7alt"]);

/** Altered dominants (♭9 / ♭13 / alt) spell with flats; otherwise follow the key. */
export function qualityPrefersFlats(quality) {
  return ALTERED_FLAT_QUALITIES.has(quality);
}

export function usesFlatsForChord(shownKey, chord) {
  if (chord?.usesFlats != null) return Boolean(chord.usesFlats);
  if (qualityPrefersFlats(chord?.quality)) return true;
  return Boolean(shownKey?.usesFlats);
}

export function chordAtEventBeat(chords, beat) {
  if (!chords?.length) return null;
  return chordAtBeat(chords, Math.max(0, beat)) ?? chords[0];
}

export function cellTonicSpelling(concertKey, displayMode, applicationId = DEFAULT_APPLICATION_ID) {
  const app = applicationById(applicationId);
  const quality = applicationKeyQuality(applicationId);
  const shownKey = displayKey(concertKey, displayMode, quality);
  const concertPc = wrapPc(concertKey.pc + app.cellTonicInterval);
  const shown = shownPc(concertPc, displayMode);
  const name = spellChordRoot(shown, shownKey, shownKey.usesFlats);
  if (quality === "major") {
    return { name, minorName: `${name} major`, shortName: name, quality };
  }
  return {
    name,
    minorName: `${name} minor`,
    shortName: `${name}m`,
    quality,
  };
}

export function applicationContext(concertKey, displayMode, applicationId = DEFAULT_APPLICATION_ID) {
  const app = applicationById(applicationId);
  const shown = displayKey(concertKey, displayMode, applicationKeyQuality(applicationId));
  const cell = cellTonicSpelling(concertKey, displayMode, applicationId);
  const form = formForApplication(applicationId);
  const chords = chorusChords(concertKey, displayMode, applicationId);
  const startBeat = phraseStartBeat(applicationId);
  const target = chordAtBeat(chords, Math.max(0, startBeat)) ?? chords[0];
  const targetChord = target?.name ?? "";
  const homeChord = chordDisplayName(concertKey, 0, form.keyQuality === "major" ? "major7" : "minor6", displayMode);
  const dominantChord = chordDisplayName(concertKey, 7, "dominant7", displayMode);
  const enterBar = app.phraseStartBar;
  const readyBar = prepareBar(applicationId);
  const lick = lickById(app.lickId);
  const firstSpot = spotsFor(applicationId)[0];
  const spotLick = lickById(firstSpot?.lickId ?? app.lickId);
  const cellName = cell.minorName;
  const noun = lickNoun(app.id);
  const base = {
    id: app.id,
    label: app.label,
    cellName,
    cellShort: cell.shortName,
    targetChord,
    homeChord,
    dominantChord,
    tuneName: shown.name,
    tuneShort: shown.shortName,
    enterBar,
    readyBar,
    formBars: form.bars.length,
    spotLickName: spotLick.shortName,
    formTitle: form.shortTitle ?? form.title,
    lickName: lick.shortName,
    noun,
    placement: `On ${targetChord} · Bar ${enterBar}`,
    shapeOver: `${cellName} over ${targetChord}`,
    listenBlurb: `${cellName} over ${targetChord}. Hear the phrase land in bar ${enterBar}.`,
    helpBlurb: `${cellName} over ${targetChord}. Get ready in bar ${readyBar}. Bring the phrase in on bar ${enterBar}.`,
    freeBlurb: `${cellName} over ${targetChord}. Your line over the form.`,
    learnBlurb: `${lick.shortName} in ${shown.name}. Same intervals in this key.`,
    keysBlurb: `Same ${cellName} shape. Interval meaning stays put; only the door changes.`,
    checkRecallBlurb: `Recall the lick in ${cellName}. The app is not listening.`,
    checkApplyBlurb: `Use the lick over the form in ${shown.name}. No written door unless you reveal it.`,
    entranceQuestion: app.entranceQuestion ?? `Did you find the door on bar ${enterBar}?`,
    afterQuestion: app.afterQuestion ?? `Did you keep playing after bar ${enterBar}?`,
    phraseFunctionLabel: app.phraseFunctionLabel ?? `${targetChord} · ${lick.shortName}`,
    resolvePrompt: `Resolve into ${shown.name}. Keep going.`,
  };

  if (app.copyKind === "cmar-home" || app.copyKind === "cmar-altered") {
    return {
      ...base,
      placement: `On ${targetChord} · Bar ${enterBar}`,
      shapeOver: `${cellName} shape over ${targetChord}`,
      listenBlurb: `${cellName} shape over ${targetChord}. Hear the phrase land in bar ${enterBar}, then become part of the line.`,
      helpBlurb: `${cellName} shape over ${targetChord}. Get ready in bar ${readyBar}. Bring the phrase in on bar ${enterBar}.`,
      freeBlurb: `${cellName} shape over ${targetChord}. Your line over the eight bars.`,
      learnBlurb: `Cry Me a River cell in ${cellName}. Same intervals in this key.`,
      keysBlurb: `Same ${cellName} shape. Interval meaning stays put; only the door changes.`,
      checkRecallBlurb: `Recall the cell in ${cellName}. The app is not listening.`,
      checkApplyBlurb: `Use the cell over the eight bars in ${shown.name}. No written door unless you reveal it.`,
      entranceQuestion: `Did you find the ${cellName} door on bar ${enterBar}?`,
      afterQuestion: app.id === "altered-dominant"
        ? `Did you resolve into ${shown.name} and keep playing?`
        : `Did you keep playing on the second ${homeChord} bar?`,
      phraseFunctionLabel: app.id === "altered-dominant"
        ? `V7 · ${cellName} cell`
        : `i6 · Cry Me a River cell`,
      resolvePrompt: `Resolve into ${shown.name}. Keep going.`,
    };
  }
  return base;
}

export function supportBlurb(concertKey, displayMode, applicationId, supportId) {
  const ctx = applicationContext(concertKey, displayMode, applicationId);
  if (supportId === "help") return ctx.helpBlurb;
  if (supportId === "free") return ctx.freeBlurb;
  return ctx.listenBlurb;
}

export function voicingMidi(rootPc, quality, register = 52) {
  const root = rootPc + 12 * Math.floor((register - rootPc + 12) / 12);
  return (QUALITY_INTERVALS[quality] ?? QUALITY_INTERVALS.dominant7).map((interval) => root + interval);
}

export function guideToneMidi(rootPc, quality, register = 60) {
  const root = rootPc + 12 * Math.floor((register - rootPc + 12) / 12);
  return (GUIDE_INTERVALS[quality] ?? GUIDE_INTERVALS.dominant7).map((interval) => root + interval);
}

export function walkingBassMidi(rootPc, quality, beatInChord, nextRootPc) {
  const qualityIntervals = QUALITY_INTERVALS[quality] ?? QUALITY_INTERVALS.minor7;
  const root = 36 + wrapPc(rootPc);
  const fifth = root + qualityIntervals[2];
  const third = root + qualityIntervals[1];
  if (beatInChord === 0) return root;
  if (beatInChord === 1) return fifth;
  if (beatInChord === 2) return third;
  const target = 36 + wrapPc(nextRootPc ?? rootPc);
  const below = target - 1;
  return below >= 28 ? below : target + 2;
}

export function variationElements(variationId, applicationId = DEFAULT_APPLICATION_ID) {
  const app = applicationById(applicationId);
  const shifted = lickForApplication(applicationId).elements.map((el) => (
    el.type === "note" ? { ...el, interval: el.interval + app.cellTonicInterval } : { ...el }
  ));
  if (variationId === "sequence-down") {
    return shifted.map((el) => (el.type === "note" ? { ...el, interval: el.interval - 2 } : el));
  }
  return shifted;
}

export function swingRatio(tempo) {
  const minTempo = 50;
  const maxTempo = 280;
  const clamped = Math.min(Math.max(tempo, minTempo), maxTempo);
  const slowRatio = 0.72;
  const fastRatio = 0.54;
  const t = Math.log(clamped / minTempo) / Math.log(maxTempo / minTempo);
  return slowRatio - (slowRatio - fastRatio) * t;
}

export function beatsToSeconds(beats, tempo, swingEnabled) {
  const beatDur = 60 / tempo;
  if (!swingEnabled) return beats * beatDur;
  const ratio = swingRatio(tempo);
  const whole = Math.floor(beats + 1e-9);
  const frac = beats - whole;
  let extra = 0;
  if (frac <= 0.5) extra = (frac / 0.5) * ratio * beatDur;
  else extra = ratio * beatDur + ((frac - 0.5) / 0.5) * (1 - ratio) * beatDur;
  return whole * beatDur + extra;
}

export function eventUsesSwing(event, swingEnabled) {
  const melody = event.type === "note" || event.type === "melody";
  return swingEnabled && event.swing !== false && !event.tuplet && (melody || event.beat >= 0);
}

function almost(a, b, eps = 1e-6) {
  return Math.abs(a - b) < eps;
}

function accidentalValue(name) {
  if (String(name).includes("𝄪")) return 2;
  if (String(name).includes("𝄫")) return -2;
  if (String(name).includes("♯")) return 1;
  if (String(name).includes("♭")) return -1;
  return 0;
}

function abcAccidentalPrefix(acc) {
  if (acc === 2) return "^^";
  if (acc === 1) return "^";
  if (acc === -1) return "_";
  if (acc === -2) return "__";
  return "=";
}

/** Chord roots and melody notes use the key's letters. A forced family (ii–V, ♭9) stays generic. */
export function spellChordRoot(pc, shownKey, flats = null) {
  const forced = flats != null && Boolean(flats) !== Boolean(shownKey?.usesFlats);
  if (!forced && shownKey && Number.isFinite(shownKey.pc)) return spellPitchInKey(pc, shownKey).name;
  return pitchName(pc, flats != null ? flats : Boolean(shownKey?.usesFlats));
}

function abcOctaveLetter(letter, octave) {
  if (octave <= 3) return `${letter}${",".repeat(4 - octave)}`;
  if (octave === 4) return letter;
  if (octave === 5) return letter.toLowerCase();
  return `${letter.toLowerCase()}${"'".repeat(octave - 5)}`;
}

function abcSpellingContext(shownKey, usesFlats) {
  if (typeof usesFlats === "boolean" && usesFlats !== Boolean(shownKey?.usesFlats)) return usesFlats;
  return shownKey;
}

function abcNote(midi, shownKey, barState, spelled = spellShownMidi(midi, shownKey)) {
  const { letter, acc, octave } = spelled;
  if (!barState) {
    const prefix = acc === 0 ? "" : abcAccidentalPrefix(acc);
    return `${prefix}${abcOctaveLetter(letter, octave)}`;
  }
  const sig = barState.sig?.[letter] ?? 0;
  const current = barState.written.has(letter) ? barState.written.get(letter) : sig;
  let prefix = "";
  if (acc !== current) {
    prefix = abcAccidentalPrefix(acc);
    barState.written.set(letter, acc);
  }
  return `${prefix}${abcOctaveLetter(letter, octave)}`;
}

function abcDuration(beats) {
  const units = beats / 0.5;
  if (almost(units, 1)) return "";
  if (almost(units, 0.5)) return "/2";
  if (almost(units, 2)) return "2";
  if (almost(units, 3)) return "3";
  if (almost(units, 4)) return "4";
  if (almost(units, 5)) return "5";
  if (almost(units, 6)) return "6";
  if (almost(units, 8)) return "8";
  if (almost(units, 0)) return "";
  const rounded = Math.round(units);
  if (almost(units, rounded)) return String(rounded);
  return String(Math.round(units * 2) / 2);
}

function abcArticulation(item) {
  if (item.articulation === "staccato") return ".";
  if (item.articulation === "tenuto") return "!tenuto!";
  return "";
}

/**
 * Split a jazz-chord root into letter + accidental so the accidental stays
 * full-size with the letter (B♭, F♯) instead of joining the superscript quality.
 */
export function jazzChordRootParts(text) {
  const match = String(text).match(/^([A-G])([♭♯b#])(.*)$/u);
  if (!match) return null;
  const accidental = match[2] === "b" ? "♭" : match[2] === "#" ? "♯" : match[2];
  return { letter: match[1], accidental, rest: match[3] };
}

function slashBassName(concertTonic, spec, displayMode, shownKey) {
  if (spec?.slashIntervalFromTonic == null) return "";
  const concertPc = chordRootPc(concertTonic.pc, spec.slashIntervalFromTonic);
  return `/${spellChordRoot(shownPc(concertPc, displayMode), shownKey, shownKey.usesFlats)}`;
}

function nameFromLetterInterval(shownPc, tonicLetter, letterInterval) {
  const base = LETTERS.indexOf(tonicLetter);
  if (base < 0 || !Number.isInteger(letterInterval)) return null;
  const letter = LETTERS[((base + letterInterval) % 7 + 7) % 7];
  let delta = (wrapPc(shownPc) - NATURAL_PC[letter] + 12) % 12;
  if (delta >= 10) delta -= 12;
  else if (delta > 2) return null;
  return `${letter}${ACCIDENTAL_GLYPH[delta] ?? ""}`;
}

/**
 * Spell one chart degree. `spec.letter` is the written letter counted from
 * `spec.tonicLetter` (0 = tonic letter), so Cb stays Cb and still transposes.
 * Without a letter, spelling matches chordSymbolName's root.
 */
export function spellChartDegree(concertTonic, intervalFromTonic, displayMode, keyQuality = "minor", spec = null) {
  const shown = shownPc(chordRootPc(concertTonic.pc, intervalFromTonic), displayMode);
  const shownKey = displayKey(concertTonic, displayMode, keyQuality);
  const flats = chordSymbolFlats(concertTonic, displayMode, spec ?? {}, keyQuality);
  if (spec?.tonicLetter != null && spec.letter != null) {
    const named = nameFromLetterInterval(shown, spec.tonicLetter, spec.letter);
    if (named) return named;
  }
  return spellChordRoot(shown, shownKey, flats);
}

export function chordSymbolName(concertTonic, intervalFromTonic, quality, displayMode, keyQuality = "minor", slashIntervalFromTonic = null, forceFlats = null, spellFrom = null) {
  if (quality === "nc") return "N.C.";
  const concertRoot = chordRootPc(concertTonic.pc, intervalFromTonic);
  const shown = shownPc(concertRoot, displayMode);
  const shownKey = displayKey(concertTonic, displayMode, keyQuality);
  const flats = chordSymbolFlats(concertTonic, displayMode, { usesFlats: forceFlats, spellFrom }, keyQuality);
  const root = spellChordRoot(shown, shownKey, flats);
  const slash = slashBassName(concertTonic, { slashIntervalFromTonic }, displayMode, { ...shownKey, usesFlats: flats });
  return `${root}${QUALITY_ABC[quality] ?? ""}${slash}`;
}

function abcChordName(concertKey, chord, displayMode, keyQuality) {
  return chordSymbolName(
    concertKey,
    chord.intervalFromTonic,
    chord.quality,
    displayMode,
    keyQuality,
    chord.slashIntervalFromTonic,
    chord.usesFlats,
    chord.spellFrom,
  );
}

function atBeatBoundary(beat) {
  return Math.abs(beat - Math.round(beat)) < 1e-6;
}

function afterNoteSpacing(beat) {
  if (Math.abs(beat % 4) < 1e-6) return " | ";
  if (atBeatBoundary(beat)) return " ";
  return "";
}

function beatInBar(beat) {
  return ((beat % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR;
}

/** 4/4 rest grouping: whole rest only for a full empty bar; never a rest that hides beat 3. */
export function restBeatsForSpan(startBeat, durationBeats) {
  const chunks = [];
  let t = startBeat;
  let left = durationBeats;
  while (left > 1e-6) {
    const at = beatInBar(t);
    const onBeat = Math.abs(at - Math.round(at)) < 1e-6;
    if (!onBeat) {
      const toBeat = Math.min(left, Math.ceil(at - 1e-9) - at);
      chunks.push(toBeat);
      t += toBeat;
      left -= toBeat;
      continue;
    }
    if (at < 1e-6 && left >= BEATS_PER_BAR - 1e-6) {
      chunks.push(BEATS_PER_BAR);
      t += BEATS_PER_BAR;
      left -= BEATS_PER_BAR;
      continue;
    }
    const toMidOrBar = at < 2 - 1e-6 ? 2 - at : BEATS_PER_BAR - at;
    const cap = Math.min(left, toMidOrBar);
    const chunk = cap >= 2 - 1e-6 ? 2
      : cap >= 1 - 1e-6 ? 1
      : cap >= 0.5 - 1e-6 ? 0.5
      : cap >= 0.25 - 1e-6 ? 0.25
      : cap;
    chunks.push(chunk);
    t += chunk;
    left -= chunk;
  }
  return chunks;
}

function restAbc(startBeat, durationBeats) {
  return restBeatsForSpan(startBeat, durationBeats)
    .map((beats) => `z${abcDuration(beats)}`)
    .join("");
}

export function tupletWrittenBeats(item) {
  return item.beats * 3 / 2;
}

function noteToAbcBody(item, concertKey, displayMode, melodyRegister, octaveBase, durationBeats, tieOut = false, keyQuality = "minor", barState = null, usesFlatsOverride = null) {
  const shownKey = displayKey(concertKey, displayMode, keyQuality);
  const concertMidi = eventMelodyMidi(concertKey, item, melodyRegister, octaveBase);
  const shownMidi = concertMidiToWritten(concertMidi, displayMode);
  const pitch = abcNote(
    shownMidi,
    abcSpellingContext(shownKey, usesFlatsOverride),
    barState,
    spellMelodyMidi(shownMidi, shownKey, item, usesFlatsOverride),
  );
  const dur = item.tuplet ? abcDuration(tupletWrittenBeats(item)) : abcDuration(durationBeats);
  return `${abcArticulation(item)}${pitch}${dur}${tieOut ? "-" : ""}`;
}

/** True when ABC uses the up-bow / down-bow shorthands `u` / `v` in front of a note. */
export function abcHasBareBowing(abc) {
  const body = String(abc)
    .replace(/"[^"]*"/g, " ")
    .replace(/![\w]+!/g, " ");
  return /(^|[^A-Ga-g])[uv][.=_^]*[A-Ga-g]/.test(body);
}

export function phraseMeasureCount(applicationId = DEFAULT_APPLICATION_ID) {
  const lick = lickForApplication(applicationId);
  const app = applicationById(applicationId);
  const learnBeats = learnBeatsFor(applicationId);
  const bars = Math.max(1, Math.ceil((Number(learnBeats) || BEATS_PER_BAR) / BEATS_PER_BAR));
  const pickupBeats = app.applyLesson ? (Number(app.pickupBeats) || 0) : (Number(lick.pickupBeats) || 0);
  const pickup = pickupBeats > 1e-6 ? 1 : 0;
  return bars + pickup;
}

function tokenDurationBeats(token) {
  const tuplet = token.match(/^\((\d+)(?::(\d+))?(?::\d+)?(.*)$/);
  if (tuplet) {
    const p = Number(tuplet[1]);
    const q = Number(tuplet[2] || (p === 3 ? 2 : p === 6 ? 4 : 2));
    const inner = tuplet[3].match(/[zZ](?:\d+|\/\d+)?|[uv]?[.=_^]*[A-Ga-g][,']*(?:\d+|\/\d+)?/g) ?? [];
    const written = inner.reduce((sum, part) => {
      const marked = part.match(/(\d+|\/\d+)$/);
      if (!marked) return sum + 0.5;
      return sum + (marked[1].startsWith("/") ? 0.5 / Number(marked[1].slice(1) || 2) : Number(marked[1]) * 0.5);
    }, 0);
    return written * (q / p);
  }
  const rest = token.match(/^[yzx](\d+)?/i);
  if (rest) return (rest[1] ? Number(rest[1]) : 1) * 0.5;
  const notes = token.match(/[uv]?[.=_^]*[A-Ga-g][,']*(?:\d+|\/\d+)?/g) ?? [];
  if (!notes.length) return 0;
  let beats = 0;
  for (const note of notes) {
    const marked = note.match(/(\d+|\/\d+)$/);
    if (!marked) {
      beats += 0.5;
      continue;
    }
    if (marked[1].startsWith("/")) beats += 0.5 / Number(marked[1].slice(1) || 2);
    else beats += Number(marked[1]) * 0.5;
  }
  return beats;
}

export function beamGroupsCrossBeat3(abc) {
  const measures = String(abc)
    .split("\n")
    .filter((line) => line.includes("|"))
    .join(" ")
    .replace(/"[^"]*"/g, " ")
    .replace(/![\w]+!/g, " ")
    .replace(/yy/g, " ")
    .split("|");
  for (const raw of measures) {
    const measure = raw.replace(/[\[\]]/g, " ").trim();
    if (!measure) continue;
    let beat = 0;
    for (const token of measure.split(/\s+/).filter(Boolean)) {
      const notes = token.match(/[uv]?[.=_^]*[A-Ga-g][,']*(?:\d+|\/\d+)?/g) ?? [];
      const dur = tokenDurationBeats(token);
      const start = beat;
      const end = beat + dur;
      if (notes.length > 1 && start < 2 - 1e-6 && end > 2 + 1e-6) return true;
      beat = end;
    }
  }
  return false;
}

function flatsForItem(ctx, item) {
  return usesFlatsForChord(ctx.shownKey, chordAtEventBeat(ctx.chords, item?.beat));
}

function renderSlice(items, start, end, ctx) {
  const covering = items
    .filter((item) => item.beat < end - 1e-6 && item.beat + item.beats > start + 1e-6)
    .sort((a, b) => a.beat - b.beat);
  let abc = "";
  let cursor = start;
  let i = 0;
  if (!ctx.barState) ctx.barState = newBarState(ctx.shownKey);
  while (i < covering.length) {
    const item = covering[i];
    const iStart = Math.max(item.beat, start);
    if (iStart > cursor + 1e-6) {
      abc += restAbc(cursor, iStart - cursor);
      cursor = iStart;
    }
    if (item.tuplet === 3) {
      const group = [];
      while (i < covering.length && covering[i].tuplet === 3 && group.length < 3) {
        group.push(covering[i]);
        i += 1;
      }
      abc += "(3";
      for (const note of group) {
        abc += noteToAbcBody(note, ctx.concertKey, ctx.displayMode, ctx.melodyRegister, ctx.octaveBase, tupletWrittenBeats(note), false, ctx.quality, ctx.barState, flatsForItem(ctx, note));
      }
      cursor = group[group.length - 1].beat + group[group.length - 1].beats;
      if (almost(cursor % 4, 0) && cursor > start + 1e-6 && cursor < end - 1e-6) {
        abc += " | ";
        ctx.barState = newBarState(ctx.shownKey);
      } else if (atBeatBoundary(cursor)) abc += " ";
      continue;
    }
    if (item.tuplet === 6) {
      const group = [];
      let total = 0;
      while (i < covering.length && covering[i].tuplet === 6 && total < (item.tupletSpanBeats ?? 1) - 1e-6) {
        group.push(covering[i]);
        total += covering[i].beats;
        i += 1;
      }
      abc += `(6:4:${group.length}`;
      for (const el of group) {
        if (el.type === "rest") abc += `z${abcDuration(tupletWrittenBeats(el))}`;
        else abc += noteToAbcBody(el, ctx.concertKey, ctx.displayMode, ctx.melodyRegister, ctx.octaveBase, tupletWrittenBeats(el), false, ctx.quality, ctx.barState, flatsForItem(ctx, el));
      }
      cursor = group[group.length - 1].beat + group[group.length - 1].beats;
      if (almost(cursor % 4, 0) && cursor > start + 1e-6 && cursor < end - 1e-6) {
        abc += " | ";
        ctx.barState = newBarState(ctx.shownKey);
      } else if (atBeatBoundary(cursor)) abc += " ";
      continue;
    }
    const iEnd = Math.min(item.beat + item.beats, end);
    const dur = iEnd - iStart;
    const tieOut = item.type === "note" && item.beat + item.beats > end + 1e-6;
    if (item.type === "rest") abc += restAbc(iStart, dur);
    else {
      abc += noteToAbcBody(item, ctx.concertKey, ctx.displayMode, ctx.melodyRegister, ctx.octaveBase, dur, tieOut, ctx.quality, ctx.barState, flatsForItem(ctx, item));
    }
    cursor = iEnd;
    if (almost(cursor % 4, 0) && cursor > start + 1e-6 && cursor < end - 1e-6) {
      abc += " | ";
      ctx.barState = newBarState(ctx.shownKey);
    } else if (atBeatBoundary(cursor)) abc += " ";
    i += 1;
  }
  if (end > cursor + 1e-6) {
    const leftover = end - cursor;
    const toBar = (4 - (cursor % 4)) % 4;
    if (toBar > 1e-6 && leftover > toBar + 1e-6) {
      abc += restAbc(cursor, toBar);
      cursor += toBar;
      abc += " | ";
      ctx.barState = newBarState(ctx.shownKey);
    }
    abc += restAbc(cursor, end - cursor);
  }
  return abc;
}

export function abcClef(clef = DEFAULT_CLEF) {
  return clef === "bass" ? "bass" : "treble";
}

function abcKeyLine(shownKey, clef = DEFAULT_CLEF) {
  return `K:${shownKey.abc} clef=${abcClef(clef)}`;
}

function barCueAnnotation(barNumber, applicationId, showCues) {
  if (!showCues) return "";
  const cue = cueCaption(barNumber, applicationId);
  return cue ? `"_${cue}"` : "";
}

function barAdvance(bar, barCount, barsPerLine = 4) {
  if (bar === barCount - 1) return " |]\n";
  if ((bar + 1) % barsPerLine === 0) return " |\n";
  return " | ";
}

function slashGlyph(clef, eighthUnit = false) {
  if (eighthUnit) return clef === "treble" ? "B2" : "D,2";
  return clef === "treble" ? "B" : "D,";
}

function renderSlashBeats(durationBeats, clef, eighthUnit = true) {
  const glyph = slashGlyph(clef, eighthUnit);
  const n = Math.max(1, Math.round(durationBeats));
  return Array.from({ length: n }, () => glyph).join(" ");
}

function formContext(concertKey, displayMode, applicationId, melodyRegister, clef = DEFAULT_CLEF) {
  const quality = applicationKeyQuality(applicationId);
  const shownKey = displayKey(concertKey, displayMode, quality);
  return {
    concertKey,
    displayMode,
    applicationId,
    melodyRegister,
    clef,
    octaveBase: octaveForApplication(applicationId, concertKey.pc, displayMode),
    quality,
    shownKey,
    barState: newBarState(shownKey),
  };
}

function notesForMode(applicationId, mode, isolated = false) {
  if (mode === "model") return modelSolo(applicationId).map((note) => ({ ...note, type: "note" }));
  const items = isolated ? phraseTimeline(applicationId, true) : phraseTimeline(applicationId, false);
  if (mode === "landing" && !isolated) return items.filter((item) => item.type === "note");
  return items;
}

function sectionAnnotation(form, barNumber) {
  const label = form.sections?.find((section) => section.startBar === barNumber)?.label;
  return label ? `"^${label}"` : "";
}

function barHasPhrase(applicationId, barNumber) {
  return phraseSpanBars(applicationId).includes(barNumber);
}

function chartBarBounds(form, index) {
  const meter = formMeterBeats(form);
  if (meter) return { barStart: index * meter, barEnd: (index + 1) * meter };
  const row = formBarStarts(form)[index];
  const barStart = row?.start ?? index * BEATS_PER_BAR;
  const beats = row?.beats > 0 ? row.beats : BEATS_PER_BAR;
  return { barStart, barEnd: barStart + beats };
}

function meterSignature(form) {
  const meter = formMeterBeats(form);
  return meter && Number.isInteger(meter) && meter !== 4 ? `${meter}/4` : "4/4";
}

function renderFormAbc({
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  mode = "model",
  showCues = false,
  barsPerLine = 4,
  isolated = false,
}) {
  const ctx = formContext(concertKey, displayMode, applicationId, melodyRegister, clef);
  const form = isolated && mode === "phrase"
    ? formForApplication(applicationId)
    : formForApplication(applicationId);
  const chords = chorusChords(concertKey, displayMode, applicationId);
  ctx.chords = chords;
  const barCount = isolated && mode === "phrase"
    ? Math.max(form.bars.length, Math.ceil(learnBeatsFor(applicationId) / BEATS_PER_BAR))
    : form.bars.length;
  const items = notesForMode(applicationId, mode === "phrase" ? "landing" : mode, isolated || mode === "phrase");
  const eighth = true;
  let abc = `X:1\nM:${meterSignature(form)}\nL:1/8\n${abcKeyLine(ctx.shownKey, clef)}\n`;

  const pickupNotes = items.filter((item) => item.type === "note" && item.beat < -1e-6);
  if (pickupNotes.length) {
    ctx.barState = newBarState(ctx.shownKey);
    abc += renderSlice(items, pickupNotes[0].beat, 0, ctx);
    abc += " |";
  }

  for (let bar = 0; bar < barCount; bar += 1) {
    ctx.barState = newBarState(ctx.shownKey);
    const { barStart, barEnd } = chartBarBounds(form, bar);
    const barChords = chords.filter((chord) => (
      chord.startBeat < barEnd - 1e-6 && chord.startBeat + chord.durationBeats > barStart + 1e-6
    ));
    const useNotes = mode === "model" || mode === "phrase" || mode === "landing";
    if (!barChords.length) {
      if (useNotes) abc += renderSlice(items, barStart, barEnd, ctx);
      else abc += renderSlashBeats(barEnd - barStart, clef, eighth);
      abc += barAdvance(bar, barCount, barsPerLine);
      continue;
    }
    abc += sectionAnnotation(form, bar + 1);
    for (const [index, chord] of barChords.entries()) {
      const sliceStart = Math.max(barStart, chord.startBeat);
      const sliceEnd = Math.min(barEnd, chord.startBeat + chord.durationBeats);
      abc += `"${abcChordName(concertKey, chord, displayMode, ctx.quality)}"`;
      if (index === 0) abc += barCueAnnotation(bar + 1, applicationId, showCues);
      abc += "yy";
      if (useNotes) abc += renderSlice(items, sliceStart, sliceEnd, ctx);
      else abc += renderSlashBeats(sliceEnd - sliceStart, clef, eighth);
    }
    abc += barAdvance(bar, barCount, barsPerLine);
  }
  return abc;
}

export function phraseABC(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  options = {},
) {
  const ctx = formContext(concertKey, displayMode, applicationId, melodyRegister, clef);
  const items = phraseTimeline(applicationId, true);
  const length = learnBeatsFor(applicationId);
  const chords = learnChords(concertKey, displayMode, applicationId);
  ctx.chords = chords;
  const barCount = Math.max(1, Math.ceil(length / BEATS_PER_BAR));
  let abc = `X:1\nM:4/4\nL:1/8\n${abcKeyLine(ctx.shownKey, clef)}\n`;

  const pickupNotes = items.filter((item) => item.type === "note" && item.beat < -1e-6);
  const barsPerLine = options.barsPerLine
    ?? Math.min(5, Math.max(2, barCount + (pickupNotes.length ? 1 : 0)));
  if (pickupNotes.length) {
    ctx.barState = newBarState(ctx.shownKey);
    abc += renderSlice(items, pickupNotes[0].beat, 0, ctx);
    abc += " |";
  }

  for (let bar = 0; bar < barCount; bar += 1) {
    ctx.barState = newBarState(ctx.shownKey);
    const barStart = bar * BEATS_PER_BAR;
    const barEnd = Math.min(length, barStart + BEATS_PER_BAR);
    const barChords = chords.filter((chord) => (
      chord.startBeat < barEnd - 1e-6 && chord.startBeat + chord.durationBeats > barStart + 1e-6
    ));
    if (!barChords.length) {
      abc += renderSlice(items, barStart, barEnd, ctx);
    } else {
      for (const chord of barChords) {
        const sliceStart = Math.max(barStart, chord.startBeat);
        const sliceEnd = Math.min(barEnd, chord.startBeat + chord.durationBeats);
        abc += `"${abcChordName(concertKey, chord, displayMode, ctx.quality)}"yy`;
        abc += renderSlice(items, sliceStart, sliceEnd, ctx);
      }
    }
    abc += barAdvance(bar, barCount, barsPerLine);
  }
  return abc;
}

export function modelABC(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  options = {},
) {
  return renderFormAbc({
    concertKey,
    displayMode,
    applicationId,
    clef,
    melodyRegister,
    mode: "model",
    showCues: Boolean(options.showCues),
    barsPerLine: options.barsPerLine ?? 4,
  });
}

export function slashABC(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  options = {},
) {
  const shownKey = displayKey(concertKey, displayMode, applicationKeyQuality(applicationId));
  const chords = chorusChords(concertKey, displayMode, applicationId);
  const form = formForApplication(applicationId);
  const showCues = Boolean(options.showCues);
  const barsPerLine = options.barsPerLine ?? 4;
  const slashPitch = slashGlyph(clef, false);
  const barCount = form.bars.length;
  let abc = `X:1\nM:${meterSignature(form)}\nL:1/4\n${abcKeyLine(shownKey, clef)}\n`;
  for (let bar = 0; bar < barCount; bar += 1) {
    const { barStart, barEnd } = chartBarBounds(form, bar);
    const barChords = chords.filter((chord) => (
      chord.startBeat < barEnd - 1e-6 && chord.startBeat + chord.durationBeats > barStart + 1e-6
    ));
    for (const [index, chord] of barChords.entries()) {
      abc += `"${abcChordName(concertKey, chord, displayMode, shownKey.name.includes("minor") ? "minor" : "major")}"`;
      if (index === 0) abc += barCueAnnotation(bar + 1, applicationId, showCues);
      abc += "yy";
      const n = Math.max(1, Math.round(Math.min(chord.durationBeats, barEnd - Math.max(barStart, chord.startBeat))));
      abc += Array.from({ length: n }, () => slashPitch).join(" ");
      if (index < barChords.length - 1) abc += " ";
    }
    abc += barAdvance(bar, barCount, barsPerLine);
  }
  return abc;
}

export function landingABC(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  options = {},
) {
  return renderFormAbc({
    concertKey,
    displayMode,
    applicationId,
    clef,
    melodyRegister,
    mode: "landing",
    showCues: Boolean(options.showCues),
    barsPerLine: options.barsPerLine ?? 4,
  });
}

export function chorusStaffABC({
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  mode = "model",
  showCues = false,
  barsPerLine = 4,
}) {
  if (mode === "slash") {
    return slashABC(concertKey, displayMode, applicationId, clef, { showCues, barsPerLine });
  }
  if (mode === "landing") {
    return landingABC(concertKey, displayMode, applicationId, clef, melodyRegister, { showCues, barsPerLine });
  }
  return modelABC(concertKey, displayMode, applicationId, clef, melodyRegister, { showCues, barsPerLine });
}

export function chartABC(concertKey, displayMode, clef = DEFAULT_CLEF, applicationId = DEFAULT_APPLICATION_ID) {
  const shownKey = displayKey(concertKey, displayMode, applicationKeyQuality(applicationId));
  const chords = chorusChords(concertKey, displayMode, applicationId);
  const form = formForApplication(applicationId);
  let abc = `X:1\nT:${form.title}\nM:${meterSignature(form)}\nL:1/1\n${abcKeyLine(shownKey, clef)}\n`;
  const barCount = form.bars.length;
  for (let bar = 0; bar < barCount; bar += 1) {
    const { barStart, barEnd } = chartBarBounds(form, bar);
    const chord = chords.find((item) => item.startBeat >= barStart - 1e-6 && item.startBeat < barEnd);
    if (chord) abc += `"${abcChordName(concertKey, chord, displayMode, shownKey.name.includes("minor") ? "minor" : "major")}"`;
    abc += "x";
    abc += bar === barCount - 1 ? " |]\n" : " | ";
  }
  return abc;
}

export function scheduleChorus({
  concertKey,
  displayMode,
  includeModel,
  includeGuides,
  includeClick,
  includeCue,
  variationId,
  stage,
  lengthBeats,
  applicationId = DEFAULT_APPLICATION_ID,
  modelScope = "phrase",
  melodyRegister = DEFAULT_MELODY_REGISTER,
}) {
  const events = [];
  const app = applicationById(applicationId);
  const isolated = stage === "learn";
  const structural = formForApplication(applicationId);
  const meter = formMeterBeats(structural);
  const length = lengthBeats ?? (isolated ? learnBeatsFor(applicationId) : formBeatsFor(applicationId));
  const form = isolated ? learnChords(concertKey, displayMode, applicationId) : chorusChords(concertKey, displayMode, applicationId);
  const phraseStart = isolated ? 0 : phraseStartBeat(applicationId);
  const cuesOn = includeCue ?? false;
  const octaveBase = octaveForApplication(applicationId, concertKey.pc, displayMode);
  const melodySource = isolated || modelScope === "phrase"
    ? withSpotOctaves(phraseEvents(applicationId, isolated), applicationId, concertKey.pc, displayMode)
    : withSpotOctaves(modelSolo(applicationId), applicationId, concertKey.pc, displayMode);

  for (const chord of form) {
    if (isSilentChord(chord)) continue;
    if (chord.startBeat >= 0 && chord.startBeat < length) {
      events.push({
        type: "chord",
        beat: chord.startBeat,
        midis: voicingMidi(chord.concertRootPc, chord.quality),
        durationBeats: Math.min(chord.durationBeats, length - chord.startBeat),
        name: chord.name,
      });
    }
  }

  for (let beat = 0; beat < length; beat += 1) {
    if (includeClick) {
      const strong = meter
        ? beat % meter === 0
        : formBarStarts(structural).some((row) => Math.abs(row.start - beat) < 1e-6);
      events.push({ type: "click", beat, strong });
    }
    const activeChord = chordAtBeat(form, beat);
    if (activeChord && !isSilentChord(activeChord)) {
      const next = chordAtBeat(form, beat + 1) ?? activeChord;
      const beatInChord = beat - activeChord.startBeat;
      events.push({
        type: "bass",
        beat,
        midi: walkingBassMidi(activeChord.concertRootPc, activeChord.quality, beatInChord, next.concertRootPc),
        durationBeats: 1,
      });
    }
  }

  if (includeGuides && !isolated) {
    const skipBars = new Set(phraseSpanBars(applicationId));
    for (const chord of form) {
      if (isSilentChord(chord)) continue;
      const bar = meter
        ? Math.floor(chord.startBeat / meter) + 1
        : barNumberAtBeat(structural, chord.startBeat);
      if (skipBars.has(bar)) continue;
      events.push({
        type: "guide",
        beat: chord.startBeat,
        midis: guideToneMidi(chord.concertRootPc, chord.quality),
        durationBeats: Math.min(1, chord.durationBeats),
      });
    }
  }

  if (cuesOn) {
    for (const bar of spotStartBars(applicationId)) {
      const start = meter ? (bar - 1) * meter : barBeatStart(structural, bar);
      if (start > 0 && start < length) {
        events.push({ type: "cue", beat: start - 1, kind: "warning" });
        events.push({ type: "cue", beat: start, kind: "downbeat" });
      }
    }
  }

  if (includeModel && variationId !== "skip") {
    const source = melodySource;
    for (const note of source) {
      if (note.beat < length) {
        events.push({
          type: "melody",
          beat: note.beat,
          midi: eventMelodyMidi(concertKey, note, melodyRegister, octaveBase),
          durationBeats: note.beats,
          role: note.role,
          swing: note.tuplet ? false : note.swing,
        });
      }
    }
  }

  events.push({ type: "end", beat: length });
  return events.sort((a, b) => a.beat - b.beat || a.type.localeCompare(b.type));
}

export { LICKS, FORMS, usesFlatsFor, ALTERED_FLAT_QUALITIES };
