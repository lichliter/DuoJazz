/**
 * Decode a public iReal Pro playlist into DuoJazz chart tunes.
 *
 * The Jazz 1460 forum thread is https://forums.irealpro.com/threads/jazz-1460-standards.12753/
 * That page's main playlist link is named Jazz 1460, and the thread text says to
 * replace Jazz 1410 with it. A saved copy of the page also links Jazz New 50 and
 * the individual songs. This importer selects Jazz 1460 or Jazz 1400 only when
 * that name is the single standards playlist in the file. Pass --playlist NAME
 * for any other link, including an unnamed legacy irealbook URL. It does not
 * take the first link, and it does not stamp a local file with the forum URL.
 *
 * Compare a saved forum page to catalog/ireal-tunes.js without rewriting it:
 *
 *   node tools/import-ireal.mjs <jazz-1460-forum.html> --playlist "Jazz 1460" --source-url https://forums.irealpro.com/threads/jazz-1460-standards.12753/ --fetched 2026-12-02 --check catalog/ireal-tunes.js
 *
 * Unscramble is the published obfusc50 permutation (50-character blocks; positions
 * 0–4 swap with 45–49 and 10–23 swap with 26–39; a tail of 50 or 51 characters
 * stays put). Kcl, LZ, and XyQ are the export spellings from ireal-renderer
 * be5bee0 (src/ireal-renderer.js, the LZ / XyQ / Kcl replacements): "| x",
 * " |" (one empty cell and a barline), and three empty cells.
 *
 * Repeat barlines and endings stay marked. One-bar and two-bar glyphs (x, r, Kcl)
 * are stored as the bars they stand for. D.C./D.S. text is not flattened into
 * a playback path. Y spacers and s/l chord sizes are layout and are dropped.
 * A literal space occupies one cell. XyQ occupies three. A comma does not.
 * Empty cells after a chord belong to that chord, and the chord's length
 * is its share of the bar on a half-beat grid. iReal's player will not sound
 * a chord shorter than one beat, and a bar made only of empty cells is not
 * stored. A quality typed between asterisks is kept as that written suffix.
 * Declared keys are the playlist's key field: Tune Up
 * is filed in Bb while the changes open on Em7. A source spelling that
 * disagrees with the app's default name for that pitch class is kept on
 * the home chart (F# major, G#- minor, C#, Cb, D#-, A#-, Db-, Gb-, and the
 * other single-accidental enharmonic spellings). G#- is still stored as the
 * Ab pitch class, with tonic letter G. Roots in the public protocol use one
 * accidental; double-flat roots are not in this playlist. The live
 * practice-tune list is not modified.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { displayKey, getKey } from "../js/music.js";
import { qualityForIrealSuffix } from "./ireal-suffixes.mjs";

const FORUM_THREAD = "https://forums.irealpro.com/threads/jazz-1460-standards.12753/";
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const STANDARDS_PLAYLISTS = ["Jazz 1460", "Jazz 1400"];

const PREFIX = "1r34LbKcu7";

const NOTE_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTER_INDEX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const KEY_IDS = {
  C: "C",
  "B#": "C",
  "C#": "C#",
  Db: "Db",
  D: "D",
  "D#": "Eb",
  Eb: "Eb",
  E: "E",
  Fb: "E",
  F: "F",
  "E#": "F",
  "F#": "F#",
  Gb: "Gb",
  G: "G",
  "G#": "Ab",
  Ab: "Ab",
  A: "A",
  "A#": "Bb",
  Bb: "Bb",
  B: "B",
  Cb: "B",
};

const QUARTER_BEATS = {
  "2/4": 2,
  "3/4": 3,
  "4/4": 4,
  "5/4": 5,
  "6/4": 6,
  "7/4": 7,
  "2/2": 4,
  "3/2": 6,
  "3/8": 1.5,
  "5/8": 2.5,
  "6/8": 3,
  "7/8": 3.5,
  "9/8": 4.5,
  "12/8": 6,
};

const NAVIGATION = new Set([
  "D.C. al Coda",
  "D.C. al Fine",
  "D.C. al 1st End.",
  "D.C. al 2nd End.",
  "D.C. al 3rd End.",
  "D.S. al Coda",
  "D.S. al Fine",
  "D.S. al 1st End.",
  "D.S. al 2nd End.",
  "D.S. al 3rd End.",
  "Fine",
]);

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

export function unscramble(scrambled) {
  let source = String(scrambled ?? "");
  let decoded = "";
  while (source.length > 50) {
    const block = source.slice(0, 50);
    source = source.slice(50);
    decoded += source.length < 2 ? block : obfusc50(block);
  }
  return decoded + source;
}

function obfusc50(block) {
  const next = block.split("");
  for (let index = 0; index < 5; index += 1) {
    next[49 - index] = block[index];
    next[index] = block[49 - index];
  }
  for (let index = 10; index < 24; index += 1) {
    next[49 - index] = block[index];
    next[index] = block[49 - index];
  }
  return next.join("");
}

/**
 * Expand the export tokens to the cells ireal-renderer substitutes.
 * https://github.com/daumling/ireal-renderer/blob/be5bee0b37afd2ee5c31efbf0deadd34c5d88d2e/src/ireal-renderer.js#L495-L504
 * LZ is one empty cell plus a barline, XyQ is three empty cells, and Kcl is
 * a barline, an empty cell, and a one-bar repeat. The tokens do not occur
 * inside each other's replacements, so one pass of each is the renderer's scan.
 */
export function prepareMusic(music) {
  return String(music ?? "")
    .replaceAll("Kcl", "| x")
    .replaceAll("LZ", " |")
    .replaceAll("XyQ", "   ");
}

function parseSpelled(note) {
  const letter = note[0];
  const acc = note[1] === "#" ? 1 : note[1] === "b" ? -1 : 0;
  return {
    letter,
    acc,
    pc: (NOTE_PC[letter] + acc + 12) % 12,
    index: LETTER_INDEX[letter],
  };
}

function printedKey(name, minor) {
  const note = name.replaceAll("#", "♯").replaceAll("b", "♭");
  return minor
    ? { keyLabel: `${note}m`, keyName: `${note} minor` }
    : { keyLabel: note, keyName: `${note} major` };
}

export function keyInfo(raw) {
  const text = String(raw ?? "C");
  const minor = text.endsWith("-");
  const name = minor ? text.slice(0, -1) : text;
  const spelled = parseSpelled(name);
  const id = KEY_IDS[name];
  if (!id || spelled.index == null) {
    return {
      id: "C",
      quality: "major",
      tonicPc: 0,
      tonicLetter: "C",
      tonicIndex: 0,
      keyLabel: null,
      keyName: null,
      problem: `unknown key ${text}`,
    };
  }
  const quality = minor ? "minor" : "major";
  const printed = printedKey(name, minor);
  const named = displayKey(getKey(id), "concert", quality);
  const override = printed.keyLabel !== named.shortName || printed.keyName !== named.name;
  return {
    id,
    quality,
    tonicPc: spelled.pc,
    tonicLetter: spelled.letter,
    tonicIndex: spelled.index,
    keyLabel: override ? printed.keyLabel : null,
    keyName: override ? printed.keyName : null,
    problem: null,
  };
}

function relativeToKey(note, key) {
  const spelled = parseSpelled(note);
  return {
    interval: (spelled.pc - key.tonicPc + 12) % 12,
    rootLetter: (spelled.index - key.tonicIndex + 7) % 7,
    usesFlats: spelled.acc < 0 ? true : spelled.acc > 0 ? false : null,
  };
}

function readNoteAt(text, index) {
  const letter = text[index];
  if (!letter || !/[A-G]/.test(letter)) return null;
  let note = letter;
  let next = index + 1;
  if (text[next] === "#" || text[next] === "b") {
    note += text[next];
    next += 1;
  }
  return { note, index: next };
}

function readQuality(text, index) {
  let quality = "";
  let cursor = index;
  while (cursor < text.length) {
    const rest = text.slice(cursor);
    const word = ["sus", "alt", "add", "maj", "min"].find((token) => rest.startsWith(token));
    if (word) {
      quality += word;
      cursor += word.length;
      continue;
    }
    const mark = text[cursor];
    if ("+-^oh#b0123456789ø°Δ∆".includes(mark)) {
      quality += mark;
      cursor += 1;
      continue;
    }
    if (mark === "(") {
      const close = text.indexOf(")", cursor + 1);
      if (close < 0) break;
      const inner = text.slice(cursor + 1, close);
      if (/^[A-GW]/.test(inner)) break;
      quality += text.slice(cursor, close + 1);
      cursor = close + 1;
      continue;
    }
    break;
  }
  return { quality, index: cursor };
}

function skipStar(text, index) {
  if (text[index] !== "*") return { comment: null, index };
  const end = text.indexOf("*", index + 1);
  if (end < 0) return { comment: null, index };
  return { comment: text.slice(index + 1, end), index: end + 1 };
}

/** A hand-typed quality is wrapped in asterisks (`C*-^*`, `C*7us*`). */
function readCustomSuffix(text, index) {
  const starred = skipStar(text, index);
  if (starred.comment == null || starred.index === index) return null;
  if (!starred.comment || starred.comment.length > 12 || /[\s|[\]{}<>]/.test(starred.comment)) return null;
  return { suffix: starred.comment, index: starred.index };
}

function readChordAt(text, index) {
  if (text[index] === "W") {
    let cursor = index + 1;
    const starred = skipStar(text, cursor);
    cursor = starred.index;
    let bass = null;
    if (text[cursor] === "/") {
      const note = readNoteAt(text, cursor + 1);
      if (note) {
        bass = note.note;
        cursor = note.index;
      }
    }
    let alt = null;
    if (text[cursor] === "(") {
      const close = text.indexOf(")", cursor + 1);
      const inner = close < 0 ? "" : text.slice(cursor + 1, close);
      if (/^[A-G]/.test(inner)) {
        alt = readChordAt(inner, 0)?.chord ?? null;
        cursor = close + 1;
      }
    }
    return { chord: { root: "W", quality: "", bass, alt, comment: starred.comment }, index: cursor };
  }
  const note = readNoteAt(text, index);
  if (!note) return null;
  let cursor = note.index;
  const custom = readCustomSuffix(text, cursor);
  let qualityText = "";
  let starred = { comment: null };
  if (custom) {
    qualityText = custom.suffix;
    cursor = custom.index;
  } else {
    starred = skipStar(text, cursor);
    cursor = starred.index;
    const quality = readQuality(text, cursor);
    qualityText = quality.quality;
    cursor = quality.index;
  }
  const after = skipStar(text, cursor);
  cursor = after.index;
  let bass = null;
  if (text[cursor] === "/") {
    const bassNote = readNoteAt(text, cursor + 1);
    if (bassNote) {
      bass = bassNote.note;
      cursor = bassNote.index;
    }
  }
  let alt = null;
  if (text[cursor] === "(") {
    const close = text.indexOf(")", cursor + 1);
    const inner = close < 0 ? "" : text.slice(cursor + 1, close);
    if (/^[A-G]/.test(inner)) {
      alt = readChordAt(inner, 0)?.chord ?? null;
      cursor = close + 1;
    }
  }
  const comment = [starred.comment, after.comment].filter(Boolean).join(" ") || null;
  return {
    chord: { root: note.note, quality: qualityText, bass, alt, comment },
    index: cursor,
  };
}

function meterFromCode(code) {
  if (code === "12") return "12/8";
  if (!/^\d\d$/.test(code)) return null;
  return `${Number(code[0])}/${code[1]}`;
}

function quarterBeats(meter) {
  return QUARTER_BEATS[meter] ?? 4;
}

function assignDurations(weights, beats) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!total) return weights.map(() => beats);
  const units = Math.round(beats * 2);
  const raw = weights.map((weight) => (units * weight) / total);
  const floors = raw.map((value) => Math.floor(value + 1e-9));
  let left = units - floors.reduce((sum, value) => sum + value, 0);
  const rank = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value + 1e-9) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);
  const chosen = floors.slice();
  for (let index = 0; index < rank.length && left > 0; index += 1) {
    chosen[rank[index].index] += 1;
    left -= 1;
  }
  const durations = chosen.map((value) => value / 2);
  if (durations.every((value) => value >= 1 - 1e-9)) return durations;
  return withoutShortSounds(chosen);
}

/**
 * iReal will not sound a chord shorter than one beat. Lift a short share by
 * taking half-beats from a longer chord. When the bar cannot give every chord
 * a beat, the last chords stay on the chart and are not given playback time.
 */
function withoutShortSounds(units) {
  const minimum = 2;
  const next = units.slice();
  const total = next.reduce((sum, value) => sum + value, 0);
  for (let step = 0; step < total; step += 1) {
    const short = next.findIndex((value) => value < minimum);
    if (short < 0) return next.map((value) => value / 2);
    let donor = -1;
    for (let index = 0; index < next.length; index += 1) {
      if (next[index] > minimum && (donor < 0 || next[index] > next[donor])) donor = index;
    }
    if (donor < 0) break;
    next[donor] -= 1;
    next[short] += 1;
  }
  let keep = next.length;
  while (keep > 0 && keep * minimum > total) keep -= 1;
  if (keep <= 0) return units.map((value) => value / 2);
  const base = Math.floor(total / keep);
  let extra = total - base * keep;
  const rebuilt = [];
  for (let index = 0; index < keep; index += 1) {
    rebuilt.push((base + (extra > 0 ? 1 : 0)) / 2);
    if (extra > 0) extra -= 1;
  }
  while (rebuilt.length < units.length) rebuilt.push(0);
  return rebuilt;
}

function realize(raw, key, previous) {
  if (!raw) return null;
  if (raw.root === "W") {
    if (!previous) return { quality: "nc" };
    const next = { ...previous };
    delete next.durationBeats;
    if (raw.bass) {
      const bass = relativeToKey(raw.bass, key);
      next.slashIntervalFromTonic = bass.interval;
      next.slashLetter = bass.rootLetter;
      if (bass.usesFlats != null) next.slashUsesFlats = bass.usesFlats;
    }
    if (raw.alt) next.alt = realize(raw.alt, key, previous);
    return next;
  }
  const root = relativeToKey(raw.root, key);
  const chord = {
    intervalFromTonic: root.interval,
    rootLetter: root.rootLetter,
    suffix: raw.quality ?? "",
  };
  const quality = qualityForIrealSuffix(chord.suffix);
  if (quality) chord.quality = quality;
  if (root.usesFlats != null) chord.usesFlats = root.usesFlats;
  if (raw.bass) {
    const bass = relativeToKey(raw.bass, key);
    chord.slashIntervalFromTonic = bass.interval;
    chord.slashLetter = bass.rootLetter;
    if (bass.usesFlats != null) chord.slashUsesFlats = bass.usesFlats;
  }
  if (raw.alt) chord.alt = realize(raw.alt, key, chord);
  if (raw.comment) chord.comment = raw.comment;
  return chord;
}

function newBar() {
  return { cells: [], pendingAlts: [] };
}

function barHasMusic(bar) {
  return bar.cells.some((cell) => cell.type !== "blank");
}

function metaOf(bar) {
  const meta = {};
  if (bar.sectionLabel) meta.sectionLabel = bar.sectionLabel;
  if (bar.repeatStart) meta.repeatStart = true;
  if (bar.repeatEnd) meta.repeatEnd = true;
  if (bar.ending != null) meta.ending = bar.ending;
  if (bar.timeSignature) meta.timeSignature = bar.timeSignature;
  if (bar.segno) meta.segno = true;
  if (bar.coda) meta.coda = true;
  if (bar.fermata) meta.fermata = true;
  if (bar.finalBar) meta.finalBar = true;
  if (bar.doubleStart) meta.doubleStart = true;
  if (bar.doubleEnd) meta.doubleEnd = true;
  if (bar.playerEnd) meta.playerEnd = true;
  if (bar.repeatCount) meta.repeatCount = bar.repeatCount;
  if (bar.navigation) meta.navigation = bar.navigation;
  if (bar.comments?.length) meta.comments = bar.comments.slice();
  return meta;
}

function cloneChords(chords) {
  return JSON.parse(JSON.stringify(chords));
}

function lastChord(emitted) {
  const chords = emitted.at(-1)?.chords;
  return chords?.at(-1) ?? null;
}

function withDurations(chords, weights, beats) {
  const durations = assignDurations(weights, beats);
  return chords.map((chord, index) => ({ ...chord, durationBeats: durations[index] }));
}

function groupsFrom(cells, key, previous) {
  const groups = [];
  let cursor = previous;
  for (const cell of cells) {
    if (cell.type === "blank") {
      if (groups.length) groups.at(-1).weight += 1;
      continue;
    }
    let chord = null;
    if (cell.type === "nc") chord = { quality: "nc" };
    else if (cell.type === "slash") chord = cursor ? { ...cursor } : { quality: "nc" };
    else chord = realize(cell.chord, key, cursor);
    if (chord?.durationBeats) delete chord.durationBeats;
    groups.push({ chord, weight: 1 });
    if (chord?.quality !== "nc") cursor = chord;
  }
  return { groups, previous: cursor };
}

function attachAlternates(meta, alts, key, previous) {
  const realized = alts.map((raw) => realize(raw, key, previous)).filter(Boolean);
  if (realized.length) meta.alternates = realized;
  return meta;
}

export function parseChart(music, key) {
  const text = prepareMusic(music);
  const problems = [];
  const emitted = [];
  let bar = newBar();
  let meter = "4/4";
  let previous = null;

  function pushBuilt(meta, chords) {
    if (!chords.length) return;
    emitted.push({ ...meta, chords });
    previous = chords.at(-1) ?? previous;
  }

  function emitNormal() {
    let playable = [];
    let started = false;
    for (const cell of bar.cells) {
      if (!started && cell.type === "blank") continue;
      started = true;
      playable.push(cell);
    }
    const musical = playable.some((cell) => cell.type !== "blank");
    if (!musical) return false;
    const repeat1 = playable.every((cell) => cell.type === "repeat1" || cell.type === "blank")
      && playable.some((cell) => cell.type === "repeat1");
    const repeat2 = playable.every((cell) => cell.type === "repeat2" || cell.type === "blank")
      && playable.some((cell) => cell.type === "repeat2");
    if (repeat1) {
      const prev = emitted.at(-1);
      if (!prev) problems.push("one-bar repeat with no previous bar");
      else {
        const meta = attachAlternates(metaOf(bar), bar.pendingAlts, key, lastChord(emitted));
        pushBuilt(meta, cloneChords(prev.chords));
      }
      return true;
    }
    if (repeat2) {
      const first = emitted.at(-2);
      const second = emitted.at(-1);
      if (!first || !second) problems.push("two-bar repeat with no previous bars");
      else {
        const meta = attachAlternates(metaOf(bar), bar.pendingAlts, key, lastChord(emitted));
        const opening = { ...meta };
        delete opening.repeatEnd;
        delete opening.finalBar;
        delete opening.doubleEnd;
        pushBuilt(opening, cloneChords(first.chords));
        const closing = {};
        if (meta.repeatEnd) closing.repeatEnd = true;
        if (meta.finalBar) closing.finalBar = true;
        if (meta.doubleEnd) closing.doubleEnd = true;
        pushBuilt(closing, cloneChords(second.chords));
      }
      return true;
    }
    const built = groupsFrom(playable, key, previous);
    const beats = quarterBeats(bar.timeSignature || meter);
    const chords = withDurations(
      built.groups.map((group) => group.chord),
      built.groups.map((group) => group.weight),
      beats,
    );
    const meta = attachAlternates(metaOf(bar), bar.pendingAlts, key, built.previous);
    pushBuilt(meta, chords);
    return true;
  }

  function flush() {
    emitNormal();
    bar = newBar();
  }

  for (let index = 0; index < text.length; index += 1) {
    const mark = text[index];
    if (mark === "," || mark === '"') continue;
    if (mark === " ") {
      bar.cells.push({ type: "blank" });
      continue;
    }
    if (mark === "{") {
      if (barHasMusic(bar)) flush();
      bar.repeatStart = true;
      continue;
    }
    if (mark === "[") {
      if (barHasMusic(bar)) flush();
      bar.doubleStart = true;
      continue;
    }
    if (mark === "}" || mark === "]" || mark === "Z") {
      if (mark === "}") bar.repeatEnd = true;
      if (mark === "]") bar.doubleEnd = true;
      if (mark === "Z") bar.finalBar = true;
      if (barHasMusic(bar)) flush();
      else if (emitted.length) {
        const last = emitted.at(-1);
        if (mark === "}") last.repeatEnd = true;
        if (mark === "]") last.doubleEnd = true;
        if (mark === "Z") last.finalBar = true;
      }
      continue;
    }
    if (mark === "|") {
      if (barHasMusic(bar)) flush();
      continue;
    }
    if (mark === "Y") continue;
    if (mark === "s" || mark === "l") continue;
    if (mark === "f") {
      bar.fermata = true;
      continue;
    }
    if (mark === "S") {
      bar.segno = true;
      continue;
    }
    if (mark === "Q") {
      bar.coda = true;
      continue;
    }
    if (mark === "U") {
      bar.playerEnd = true;
      continue;
    }
    if (mark === "x") {
      bar.cells.push({ type: "repeat1" });
      continue;
    }
    if (mark === "r") {
      bar.cells.push({ type: "repeat2" });
      continue;
    }
    if (mark === "n") {
      bar.cells.push({ type: "nc" });
      continue;
    }
    if (mark === "p") {
      bar.cells.push({ type: "slash" });
      continue;
    }
    if (mark === "T" && /\d\d/.test(text.slice(index + 1, index + 3))) {
      const nextMeter = meterFromCode(text.slice(index + 1, index + 3));
      index += 2;
      if (!nextMeter || QUARTER_BEATS[nextMeter] == null) problems.push(`unknown time ${text.slice(index - 2, index + 1)}`);
      else {
        meter = nextMeter;
        bar.timeSignature = nextMeter;
      }
      continue;
    }
    if (mark === "*" && /[A-Za-z]/.test(text[index + 1] ?? "")) {
      bar.sectionLabel = text[index + 1];
      index += 1;
      continue;
    }
    if (mark === "N" && /[0-3]/.test(text[index + 1] ?? "")) {
      bar.ending = Number(text[index + 1]);
      index += 1;
      continue;
    }
    if (mark === "<") {
      const close = text.indexOf(">", index + 1);
      if (close < 0) {
        problems.push("unclosed staff text");
        break;
      }
      addStaff(bar, text.slice(index + 1, close));
      index = close;
      continue;
    }
    if (mark === "(") {
      const close = text.indexOf(")", index + 1);
      const inner = close < 0 ? "" : text.slice(index + 1, close);
      if (/^[A-G]/.test(inner)) {
        const read = readChordAt(inner, 0);
        if (read?.chord) bar.pendingAlts.push(read.chord);
        index = close;
        continue;
      }
    }
    if (mark === "W" || /[A-G]/.test(mark)) {
      const read = readChordAt(text, index);
      if (!read) {
        problems.push(`unparsed '${mark}' near ${text.slice(index, index + 12)}`);
        continue;
      }
      if (bar.pendingAlts.length && !read.chord.alt) read.chord.alt = bar.pendingAlts.shift();
      bar.cells.push({ type: "chord", chord: read.chord });
      index = read.index - 1;
      continue;
    }
    problems.push(`unparsed '${mark}' near ${text.slice(Math.max(0, index - 6), index + 10)}`);
  }
  if (barHasMusic(bar)) flush();
  if (key.problem) problems.unshift(key.problem);
  return { bars: emitted, problems, meter };
}

function addStaff(bar, raw) {
  const text = String(raw).replace(/^\*\d{2}/, "").trim();
  if (!/[A-Za-z0-9]/.test(text)) return;
  const repeat = /^(\d+)\s*x$/i.exec(text);
  if (repeat) {
    bar.repeatCount = Number(repeat[1]);
    return;
  }
  if (NAVIGATION.has(text)) {
    bar.navigation = bar.navigation ? `${bar.navigation}; ${text}` : text;
    return;
  }
  (bar.comments ??= []).push(text);
}

function displayTitle(raw) {
  const match = /^(.*), (A|An|The)$/.exec(String(raw ?? "").trim());
  return match ? `${match[2]} ${match[1]}` : String(raw ?? "").trim();
}

function displayComposer(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const parts = text.split(/\s+/);
  if (parts.length === 2 && !parts.some((part) => part.includes(",") || part.includes("-"))) {
    return `${parts[1]} ${parts[0]}`;
  }
  return text;
}

export function slugTitle(title) {
  return String(title ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function parsePlainSong(parts) {
  const title = parts[0] ?? "";
  const composer = parts[1] ?? "";
  let style = parts[2] ?? "";
  let key = parts[3] || "C";
  let time = "";
  let musicParts = parts.slice(4);
  if (parts[2] === "" && parts.length >= 6) {
    style = parts[3] ?? "";
    key = parts[4] || "C";
    time = parts[5] ?? "";
    musicParts = parts.slice(6);
  } else if (/^(?:n|\d\d)$/.test(parts[4] ?? "") && parts.length >= 6) {
    time = parts[4];
    musicParts = parts.slice(5);
  }
  let music = musicParts.join("=");
  if (/^\d\d$/.test(time) && !music.includes(`T${time}`)) music = `T${time}${music}`;
  return {
    title,
    composer,
    style: style.trim(),
    key,
    transpose: "",
    music,
    groove: "",
    bpm: "",
    repeats: "",
  };
}

function parseSongFields(chunk) {
  const parts = chunk.split("=");
  const musicIndex = parts.findIndex((part) => part.startsWith(PREFIX));
  if (musicIndex === 6) {
    return {
      title: parts[0] ?? "",
      composer: parts[1] ?? "",
      style: (parts[3] ?? "").trim(),
      key: parts[4] || "C",
      transpose: parts[5] ?? "",
      music: unscramble(parts[6].slice(PREFIX.length)),
      groove: parts[7] ?? "",
      bpm: parts[8] ?? "",
      repeats: parts[9] ?? "",
    };
  }
  if (musicIndex >= 0) {
    return {
      title: parts[0] ?? "",
      composer: parts[1] ?? "",
      style: (parts[Math.max(0, musicIndex - 3)] ?? "").trim(),
      key: parts[musicIndex - 2] || "C",
      transpose: parts[musicIndex - 1] ?? "",
      music: unscramble(parts[musicIndex].slice(PREFIX.length)),
      groove: parts[musicIndex + 1] ?? "",
      bpm: parts[musicIndex + 2] ?? "",
      repeats: parts[musicIndex + 3] ?? "",
      fieldProblem: `music field at ${musicIndex}`,
    };
  }
  return parsePlainSong(parts);
}

export function decodePlaylistLink(url) {
  let body;
  try {
    body = decodeURIComponent(String(url).replace(/^ireal(?:b|book):\/\//, ""));
  } catch {
    return { name: "", songs: [], decoded: null, error: "invalid percent-encoding" };
  }
  return decodePlaylistBody(body);
}

export function decodePlaylistBody(body) {
  const text = String(body ?? "");
  const chunks = text.split("===");
  let name = "";
  while (chunks.length > 1 && !chunks.at(-1).includes("=")) {
    const tail = chunks.pop().trim();
    if (tail) name = tail;
  }
  const songs = chunks.filter((chunk) => chunk.trim()).map((chunk) => parseSongFields(chunk));
  return { name, songs, decoded: text.length ? text : null };
}

export function playlistsFromText(text) {
  const raw = String(text ?? "");
  const urls = [...raw.matchAll(/ireal(?:b|book):\/\/[^"'\s<]+/g)].map((match) => match[0]);
  if (urls.length) return urls.map(decodePlaylistLink);
  const trimmed = raw.trim();
  if (!trimmed || /<(?:!doctype|html|body|head|div|a|p)\b/i.test(trimmed)) return [];
  if (!trimmed.includes("=") && !trimmed.includes(PREFIX)) return [];
  return [decodePlaylistBody(trimmed)];
}

export function selectPlaylist(playlists, { name } = {}) {
  const lists = (playlists ?? []).filter((item) => item && !item.error && item.songs?.length);
  if (name != null && name !== "") {
    const matches = lists.filter((item) => item.name === name);
    if (matches.length === 1) return { playlist: matches[0] };
    if (matches.length > 1) return { error: `ambiguous playlist named ${name}` };
    if (lists.length === 1 && !lists[0].name) return { playlist: { ...lists[0], name } };
    const found = [...new Set(lists.map((item) => item.name).filter(Boolean))];
    return { error: found.length ? `no playlist named ${name} (found ${found.join(", ")})` : `no playlist named ${name}` };
  }
  const standards = lists.filter((item) => STANDARDS_PLAYLISTS.includes(item.name));
  const names = [...new Set(standards.map((item) => item.name))];
  if (names.length === 1 && standards.length === 1) return { playlist: standards[0] };
  if (standards.length > 1) {
    return { error: `ambiguous playlist (${standards.map((item) => item.name).join(", ")}); pass --playlist NAME` };
  }
  if (!lists.length) return { error: "no iReal playlist in input" };
  const found = [...new Set(lists.map((item) => item.name).filter(Boolean))];
  return {
    error: found.length
      ? `no Jazz 1400 or Jazz 1460 playlist (found ${found.join(", ")}); pass --playlist NAME`
      : "no Jazz 1400 or Jazz 1460 playlist; pass --playlist NAME",
  };
}

export function rejectionReason(playlist, tunes) {
  if (!tunes?.length) return "playlist has no songs";
  const broken = tunes.filter((tune) => tune.problems?.length);
  if (broken.length) return `${broken.length} songs did not parse cleanly`;
  const expected = /^Jazz (1400|1460)$/.exec(playlist?.name ?? "");
  if (expected && tunes.length !== Number(expected[1])) {
    const noun = tunes.length === 1 ? "song" : "songs";
    return `${playlist.name} has ${tunes.length} ${noun}`;
  }
  if (tunes.some((tune) => !tune.sections?.some((section) => section.bars?.length))) return "a song has no bars";
  return null;
}

function checksumOf(body) {
  if (typeof body !== "string" || body.length === 0) return null;
  const decodedSha256 = sha256(body);
  if (decodedSha256 === EMPTY_SHA256) return null;
  return { decodedBytes: Buffer.byteLength(body), decodedSha256 };
}

export function compileSong(song, playlistName = "Jazz 1460") {
  const key = keyInfo(song.key);
  const parsed = parseChart(song.music, key);
  const problems = [...parsed.problems];
  if (song.fieldProblem) problems.push(song.fieldProblem);
  const tune = {
    title: displayTitle(song.title),
    composer: displayComposer(song.composer),
    style: song.style || "",
    key: key.id,
    keyQuality: key.quality,
    tonicLetter: key.tonicLetter,
    ...(key.keyLabel ? { keyLabel: key.keyLabel, keyName: key.keyName } : {}),
    source: `iReal Pro ${playlistName}`,
    sections: [{ bars: parsed.bars }],
  };
  const transpose = Number(song.transpose);
  if (Number.isFinite(transpose) && transpose !== 0) tune.transpose = transpose;
  const bpm = Number(song.bpm);
  if (Number.isFinite(bpm) && bpm > 0) tune.bpm = bpm;
  if (song.groove) tune.groove = song.groove;
  if (problems.length) tune.problems = problems;
  return tune;
}

export function compilePlaylist(playlist) {
  const used = new Set();
  return playlist.songs.map((song) => {
    const tune = compileSong(song, playlist.name || "Jazz 1460");
    let id = slugTitle(tune.title) || "tune";
    if (used.has(id)) {
      let suffix = 2;
      while (used.has(`${id}-${suffix}`)) suffix += 1;
      id = `${id}-${suffix}`;
    }
    used.add(id);
    tune.id = id;
    return tune;
  });
}

export function fingerprintTunes(tunes) {
  const canonical = tunes.map((tune) => {
    const { problems, ...rest } = tune;
    return rest;
  });
  return sha256(JSON.stringify(canonical));
}

function corpusBanner({ playlist, source }) {
  const lines = [
    "/**",
    " * Compiled iReal Pro charts for DuoJazz. Generated by tools/import-ireal.mjs.",
    " *",
    ` * Source: ${source.url}`,
    ` * Playlist: ${playlist.name} (${playlist.songs.length} songs)`,
    ` * Decoded playlist body: ${source.decodedBytes} bytes, sha256 ${source.decodedSha256}`,
    ` * Fetched: ${source.fetched}`,
  ];
  if (source.url === FORUM_THREAD && playlist.name === "Jazz 1460") {
    lines.push(
      " *",
      " * The forum thread says to replace Jazz 1410 with this playlist. The same page",
      " * also links Jazz New 50; those titles are already in Jazz 1460, and this file",
      " * is only the Jazz 1460 link.",
      " *",
      " * Compare a saved copy of that page to this file without rewriting it:",
      " *",
      ` *   node tools/import-ireal.mjs <jazz-1460-forum.html> --playlist "Jazz 1460" --source-url ${FORUM_THREAD} --fetched ${source.fetched} --check catalog/ireal-tunes.js`,
    );
  }
  lines.push(
    " *",
    " * Limitations:",
    " * - Chord symbols only. iReal charts in this playlist have no melody or lyrics.",
    " * - Repeat barlines and numbered endings stay marked. One-bar and two-bar",
    " *   glyphs (x, r, and the export token Kcl) are stored as the bars they stand for.",
    " *   D.C./D.S. text is kept and not flattened into a playback path.",
    " * - Y spacers and s/l chord width are layout and are omitted.",
    " * - Kcl, LZ, and XyQ expand to \"| x\", \" |\", and three spaces. A literal",
    " *   space is one cell. A comma is not. Empty cells after a chord belong",
    " *   to that chord. A bar of only empty cells is layout and is not stored.",
    " *   Durations are each chord's share of its bar, on a half-beat grid.",
    " *   iReal will not play a chord shorter than one beat.",
    " * - A quality typed between asterisks is stored as that suffix. A suffix",
    " *   outside the shared table does not receive a practice quality.",
    " * - The key field is the playlist's declared key. Some charts (Tune Up, filed",
    " *   in Bb) do not open on that tonic. Home concert pitch keeps a source",
    " *   spelling that disagrees with the default name (F# major stays F♯,",
    " *   G#- stays G♯ minor, and the same for C#, Cb, D#-, A#-, Db-, and Gb-).",
    " * - G#- is the app's Ab pitch class, with tonic letter G.",
    " * - The live practice list, localStorage, and grading are unchanged.",
    " */",
  );
  return `${lines.join("\n")}\n`;
}

export function renderCatalog({ playlist, tunes, source }) {
  const problems = tunes.reduce((sum, tune) => sum + (tune.problems?.length ?? 0), 0);
  const corpus = {
    playlist: playlist.name,
    tuneCount: tunes.length,
    sourceUrl: source.url,
    decodedBytes: source.decodedBytes,
    decodedSha256: source.decodedSha256,
    contentSha256: fingerprintTunes(tunes),
    fetched: source.fetched,
    problemCount: problems,
    ...(source.url === FORUM_THREAD && playlist.name === "Jazz 1460"
      ? { lineage: "The forum thread says to replace Jazz 1410 with this Jazz 1460 playlist." }
      : {}),
  };
  const lines = tunes.map((tune) => JSON.stringify(tune));
  return `${corpusBanner({ playlist, source })}export const CORPUS = ${JSON.stringify(corpus, null, 2)};

export const COMPILED_TUNES = [
${lines.join(",\n")}
];
`;
}

export function jazz1460FromText(text, source = {}) {
  const playlists = playlistsFromText(text);
  const selected = selectPlaylist(playlists, { name: source.playlist ?? null });
  if (selected.error) return { playlists, playlist: null, tunes: [], catalog: null, error: selected.error };
  const playlist = selected.playlist;
  const tunes = compilePlaylist(playlist);
  const sum = checksumOf(playlist.decoded);
  const reason = rejectionReason(playlist, tunes) || (sum ? null : "playlist body is empty");
  const record = {
    url: source.url || "",
    fetched: source.fetched || "",
    decodedBytes: sum?.decodedBytes ?? 0,
    decodedSha256: sum?.decodedSha256 ?? "",
  };
  return {
    playlists,
    playlist,
    tunes,
    error: reason,
    catalog: reason ? null : renderCatalog({ playlist, tunes, source: record }),
  };
}

export function countChartSymbols(tunes) {
  let bars = 0;
  let primary = 0;
  let inlineAlts = 0;
  let barAlts = 0;
  let problems = 0;
  const messages = new Map();
  for (const tune of tunes) {
    for (const problem of tune.problems ?? []) {
      problems += 1;
      const key = problem.slice(0, 80);
      messages.set(key, (messages.get(key) ?? 0) + 1);
    }
    for (const bar of tune.sections.flatMap((section) => section.bars)) {
      bars += 1;
      primary += bar.chords.length;
      for (const chord of bar.chords) if (chord.alt) inlineAlts += 1;
      barAlts += bar.alternates?.length ?? 0;
    }
  }
  return { bars, primary, inlineAlts, barAlts, problems, messages };
}

function printStats(tunes) {
  const counts = countChartSymbols(tunes);
  console.log(`tunes ${tunes.length} bars ${counts.bars} primary ${counts.primary} inline-alts ${counts.inlineAlts} bar-alts ${counts.barAlts} problems ${counts.problems}`);
  for (const [message, count] of [...counts.messages.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) {
    console.log(`  ${count} ${message}`);
  }
}

function dumpTunes(tunes, title) {
  const found = tunes.filter((tune) => tune.title.toLowerCase().includes(title.toLowerCase()));
  for (const tune of found) {
    console.log(`\n# ${tune.title} [${tune.key}${tune.keyQuality === "minor" ? "-" : ""}] ${tune.composer} / ${tune.style}`);
    for (const bar of tune.sections[0].bars) {
      const names = bar.chords.map((chord) => `${chord.suffix || chord.quality || "NC"}${chord.slashIntervalFromTonic != null ? "/bass" : ""}${chord.alt ? `(alt ${chord.alt.suffix})` : ""}`).join(" ");
      const flags = [
        bar.sectionLabel ? `*${bar.sectionLabel}` : "",
        bar.timeSignature ?? "",
        bar.repeatStart ? "{" : "",
        bar.repeatEnd ? "}" : "",
        bar.ending != null ? `N${bar.ending}` : "",
        bar.segno ? "S" : "",
        bar.coda ? "Q" : "",
        bar.navigation ? `<${bar.navigation}>` : "",
        bar.alternates?.length ? `alts:${bar.alternates.length}` : "",
      ].filter(Boolean).join(" ");
      console.log(`${String(bar.chords.reduce((sum, chord) => sum + chord.durationBeats, 0)).padStart(4)} ${flags} ${names}`);
    }
    if (tune.problems?.length) console.log("PROBLEMS", tune.problems);
  }
}

function parseArgs(argv) {
  const options = { playlist: null, sourceUrl: null, fetched: null, dump: null, check: false, files: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--check") {
      options.check = true;
      continue;
    }
    if (arg === "--playlist" || arg === "--source-url" || arg === "--fetched" || arg === "--dump") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) return { error: `${arg} needs a value` };
      index += 1;
      if (arg === "--playlist") options.playlist = value;
      if (arg === "--source-url") options.sourceUrl = value;
      if (arg === "--fetched") options.fetched = value;
      if (arg === "--dump") options.dump = value;
      continue;
    }
    if (arg.startsWith("--")) return { error: `unknown option ${arg}` };
    options.files.push(arg);
  }
  return { options };
}

function sourceStamp(inputPath, options) {
  const url = options.sourceUrl || pathToFileURL(resolve(inputPath)).href;
  let fetched = options.fetched;
  if (!fetched) {
    try {
      fetched = statSync(inputPath).mtime.toISOString().slice(0, 10);
    } catch (error) {
      return { error: `cannot stat ${inputPath}: ${error.message}` };
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fetched)) return { error: "--fetched must be YYYY-MM-DD" };
  return { url, fetched };
}

function writeCatalog(outPath, catalog) {
  mkdirSync(dirname(outPath), { recursive: true });
  const temporary = `${outPath}.${process.pid}.tmp`;
  writeFileSync(temporary, catalog);
  renameSync(temporary, outPath);
}

function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error) {
    console.error(parsed.error);
    process.exitCode = 1;
    return;
  }
  const { options } = parsed;
  const inputPath = options.files[0];
  const outPath = options.files[1] ?? (options.check ? "catalog/ireal-tunes.js" : "");
  if (!inputPath || (!options.dump && !options.check && !outPath)) {
    console.error('Usage: node tools/import-ireal.mjs <forum.html|playlist.txt> <catalog.js> [--playlist NAME] [--source-url URL] [--fetched YYYY-MM-DD] [--check] [--dump TITLE]');
    process.exitCode = 1;
    return;
  }
  let text;
  try {
    text = readFileSync(inputPath, "utf8");
  } catch (error) {
    console.error(`cannot read ${inputPath}: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  const stamp = options.dump ? { url: options.sourceUrl || "", fetched: options.fetched || "" } : sourceStamp(inputPath, options);
  if (stamp.error) {
    console.error(stamp.error);
    process.exitCode = 1;
    return;
  }
  const built = jazz1460FromText(text, { playlist: options.playlist, url: stamp.url, fetched: stamp.fetched });
  if (built.tunes?.length) printStats(built.tunes);
  if (built.error) {
    console.error(built.error);
    process.exitCode = 1;
    return;
  }
  if (options.dump) {
    dumpTunes(built.tunes, options.dump);
    return;
  }
  if (options.check) {
    let recorded = "";
    try {
      recorded = readFileSync(outPath, "utf8").match(/"contentSha256": "([0-9a-f]{64})"/)?.[1] ?? "";
    } catch (error) {
      console.error(`cannot read ${outPath}: ${error.message}`);
      process.exitCode = 1;
      return;
    }
    const digest = fingerprintTunes(built.tunes);
    console.log(`contentSha256 ${digest}`);
    console.log(`recorded     ${recorded || "missing"}`);
    if (recorded !== digest) {
      console.error("digest does not match");
      process.exitCode = 1;
      return;
    }
    console.log("digest matches");
    return;
  }
  writeCatalog(outPath, built.catalog);
  console.log(`wrote ${outPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
