/**
 * MEI generator for Verovio. Same musical input as music.js ABC, different drawing language.
 * Lesson data, spots, and audio are unchanged.
 */

import { reconcileApplyChords } from "./application-harmony.js";
import {
  BEATS_PER_BAR,
  DEFAULT_APPLICATION_ID,
  DEFAULT_CLEF,
  DEFAULT_MELODY_REGISTER,
  applicationById,
  applicationKeyQuality,
  chordSymbolName,
  chordAtEventBeat,
  chorusChords,
  concertMidiToWritten,
  cueCaption,
  displayKey,
  eventMelodyMidi,
  formForApplication,
  keySignatureCount,
  learnBeatsFor,
  learnChords,
  formBarStarts,
  formMeterBeats,
  lickTonicName,
  wrapPc,
  modelSolo,
  newBarState,
  octaveForApplication,
  phraseMeasureCount,
  phraseTimeline,
  restBeatsForSpan,
  spellMelodyMidi,
  tupletWrittenBeats,
  usesFlatsForChord,
  withSpotOctaves,
} from "./music.js";

function almost(a, b, eps = 1e-6) {
  return Math.abs(a - b) < eps;
}

function beatInBar(beat) {
  return ((beat % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR;
}

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function meiKeysig(shownKey) {
  const n = keySignatureCount(shownKey);
  if (!n) return "0";
  return n > 0 ? `${n}s` : `${-n}f`;
}

function meiClef(clef) {
  return clef === "bass"
    ? { shape: "F", line: "4" }
    : { shape: "G", line: "2" };
}

function meiDur(beats) {
  const table = [
    [4, "1", 0],
    [3, "2", 1],
    [2, "2", 0],
    [1.5, "4", 1],
    [1, "4", 0],
    [0.75, "8", 1],
    [0.5, "8", 0],
    [0.375, "16", 1],
    [0.25, "16", 0],
    [0.125, "32", 0],
  ];
  for (const [value, dur, dots] of table) {
    if (almost(beats, value)) return { dur, dots };
  }
  if (almost(beats, 0.5 / 3) || almost(beats, 1 / 6)) return { dur: "16", dots: 0 };
  if (almost(beats, 1 / 3) || almost(beats, 0.5)) return { dur: "8", dots: 0 };
  const nearest = table.reduce((best, row) => (
    Math.abs(row[0] - beats) < Math.abs(best[0] - beats) ? row : best
  ));
  return { dur: nearest[1], dots: nearest[2] };
}

function durAttrs(beats) {
  const { dur, dots } = meiDur(beats);
  return dots ? `dur="${dur}" dots="${dots}"` : `dur="${dur}"`;
}

export function meiDurAttrs(beats) {
  return durAttrs(beats);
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
    ids: { n: 0, h: 0, d: 0, t: 0 },
  };
}

function nextId(ctx, prefix) {
  ctx.ids[prefix] = (ctx.ids[prefix] ?? 0) + 1;
  return `${prefix}${ctx.ids[prefix]}`;
}

function notesForMode(applicationId, mode, isolated = false) {
  if (mode === "model") return modelSolo(applicationId).map((note) => ({ ...note, type: "note" }));
  const items = phraseTimeline(applicationId, isolated || mode === "phrase");
  if (mode === "landing" && !isolated) return items.filter((item) => item.type === "note");
  return items;
}

function pitchedItems(applicationId, mode, isolated, concertTonicPc, displayMode) {
  return withSpotOctaves(notesForMode(applicationId, mode, isolated), applicationId, concertTonicPc, displayMode);
}

function notePitchAttrs(item, ctx) {
  const concertMidi = eventMelodyMidi(ctx.concertKey, item, ctx.melodyRegister, ctx.octaveBase);
  const shownMidi = concertMidiToWritten(concertMidi, ctx.displayMode);
  const chord = chordAtEventBeat(ctx.chords, item.beat);
  const flats = usesFlatsForChord(ctx.shownKey, chord);
  const spelled = spellMelodyMidi(shownMidi, ctx.shownKey, item, flats);
  const letter = spelled.letter;
  const acc = spelled.acc;
  const oct = spelled.octave;
  const pitch = `${letter}${oct}`;
  const sig = ctx.barState.sig?.[letter] ?? 0;
  const current = ctx.barState.written.get(pitch) ?? sig;
  let accid = "";
  if (acc !== current) {
    accid = acc === 2 ? "ss" : acc === 1 ? "s" : acc === -1 ? "f" : acc === -2 ? "ff" : "n";
    ctx.barState.written.set(pitch, acc);
  }
  return {
    pname: letter.toLowerCase(),
    oct,
    accid,
    name: spelled.name,
  };
}

function articAttr(item) {
  if (item.articulation === "staccato") return "stacc";
  if (item.articulation === "tenuto") return "ten";
  return "";
}

function noteXml(item, ctx, beats, tie = "") {
  const id = nextId(ctx, "n");
  const lickCue = ctx.lickCues?.get(item);
  if (lickCue) {
    ctx.lickCues.delete(item);
    ctx.measureLickCues.push(`<dir xml:id="lick-reference-${id}" type="lick-reference" place="below" staff="1" startid="#${id}">${esc(lickCue)}</dir>`);
  }
  const pitch = notePitchAttrs(item, ctx);
  const artic = articAttr(item);
  const accid = pitch.accid ? ` accid="${pitch.accid}"` : "";
  const tieAttr = tie ? ` tie="${tie}"` : "";
  const articulation = artic ? `<artic artic="${artic}"/>` : "";
  const noteName = ctx.showNoteNames && tie !== "t" && tie !== "m"
    ? `<verse n="1"><syl>${esc(pitch.name)}</syl></verse>`
    : "";
  return {
    id,
    beats,
    beamable: beats < 1 - 1e-6 && !item.tuplet,
    tuplet: Boolean(item.tuplet),
    pname: pitch.pname,
    oct: pitch.oct,
    xml: `<note xml:id="${id}" pname="${pitch.pname}" oct="${pitch.oct}" ${durAttrs(beats)}${accid}${tieAttr}>${articulation}${noteName}</note>`,
  };
}

function restXml(beats) {
  return {
    beats,
    beamable: false,
    tuplet: false,
    xml: `<rest ${durAttrs(beats)}/>`,
  };
}

function mRestXml() {
  return { beats: 4, beamable: false, tuplet: false, mRest: true, xml: "<mRest/>" };
}

function slashXml(ctx, beats = 1) {
  const id = nextId(ctx, "n");
  const pitch = ctx.clef === "treble" ? 'pname="b" oct="4"' : 'pname="d" oct="3"';
  return {
    id,
    beats,
    beamable: false,
    slash: true,
    xml: `<note xml:id="${id}" type="slash" ${pitch} ${durAttrs(beats)} loc="0" head.shape="slash" stem.visible="false"/>`,
  };
}

function restTokens(startBeat, durationBeats, slash, ctx) {
  if (slash) {
    const n = Math.max(1, Math.round(durationBeats));
    return Array.from({ length: n }, () => slashXml(ctx, durationBeats / n));
  }
  const chunks = restBeatsForSpan(startBeat, durationBeats);
  if (chunks.length === 1 && almost(chunks[0], 4) && almost(beatInBar(startBeat), 0)) {
    return [mRestXml()];
  }
  return chunks.map((beats) => restXml(beats));
}

function coveringItems(items, start, end) {
  return items
    .filter((item) => item.beat < end - 1e-6 && item.beat + item.beats > start + 1e-6)
    .sort((a, b) => a.beat - b.beat);
}

function sliceTokens(items, start, end, ctx, slashRests) {
  const covering = coveringItems(items, start, end);
  const tokens = [];
  let cursor = start;
  let i = 0;
  while (i < covering.length) {
    const item = covering[i];
    const iStart = Math.max(item.beat, start);
    if (iStart > cursor + 1e-6) {
      // Rests lead into the lick. Slashes start only once a note in this bar has finished.
      const noteAlready = covering.some((note) => note.type === "note" && note.beat + note.beats <= cursor + 1e-6);
      tokens.push(...restTokens(cursor, iStart - cursor, Boolean(slashRests && noteAlready), ctx));
      cursor = iStart;
    }
    if (item.tuplet === 3) {
      const group = [];
      while (i < covering.length && covering[i].tuplet === 3 && group.length < 3) {
        group.push(covering[i]);
        i += 1;
      }
      tokens.push({
        type: "tuplet",
        beats: group.reduce((sum, note) => sum + note.beats, 0),
        notes: group.map((note) => noteXml(note, ctx, tupletWrittenBeats(note))),
      });
      cursor = group[group.length - 1].beat + group[group.length - 1].beats;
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
      tokens.push({
        type: "tuplet",
        num: 6,
        numbase: 4,
        bracket: true,
        beats: total,
        items: group.map((el) => {
          const written = tupletWrittenBeats(el);
          return el.type === "rest" ? { rest: true, ...restXml(written) } : noteXml(el, ctx, written);
        }),
      });
      cursor = group[group.length - 1].beat + group[group.length - 1].beats;
      continue;
    }
    const iEnd = Math.min(item.beat + item.beats, end);
    const dur = iEnd - iStart;
    const tieOut = item.type === "note" && item.beat + item.beats > end + 1e-6;
    const tieIn = item.type === "note" && item.beat < start - 1e-6;
    const tie = tieIn && tieOut ? "m" : tieOut ? "i" : tieIn ? "t" : "";
    if (item.type === "rest") {
      const laterNote = covering.some((note) => note.type === "note" && note.beat >= iStart - 1e-6);
      tokens.push(...restTokens(iStart, dur, slashRests && !laterNote, ctx));
    }
    else tokens.push(noteXml(item, ctx, dur, tie));
    cursor = iEnd;
    i += 1;
  }
  if (end > cursor + 1e-6) {
    const laterNote = covering.some((note) => note.type === "note" && note.beat >= cursor - 1e-6);
    tokens.push(...restTokens(cursor, end - cursor, slashRests && !laterNote, ctx));
  }
  return tokens;
}

const DIATONIC = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 };

function stemDirForNotes(notes, clef) {
  const middle = clef === "treble" ? 4 * 7 + DIATONIC.b : 3 * 7 + DIATONIC.d;
  let extreme = 0;
  for (const note of notes) {
    if (!note?.pname || note.oct == null) continue;
    const step = note.oct * 7 + (DIATONIC[note.pname] ?? 0);
    const delta = step - middle;
    if (Math.abs(delta) > Math.abs(extreme) || (Math.abs(delta) === Math.abs(extreme) && delta > extreme)) {
      extreme = delta;
    }
  }
  return extreme < 0 ? "up" : "down";
}

function withStemDir(xml, dir) {
  if (!xml || xml.includes("stem.dir=")) return xml;
  return xml.replace("<note ", `<note stem.dir="${dir}" `);
}

function withBreaksec(xml, breaksec) {
  if (!xml || !breaksec || xml.includes("breaksec=")) return xml;
  return xml.replace("<note ", `<note breaksec="${breaksec}" `);
}

function beamableNote(token) {
  return Boolean(token?.beamable) && token.beats < 1 - 1e-6;
}

function eighthLevel(token) {
  return token.beats >= 0.5 - 1e-6;
}

function subEighth(token) {
  return token.beats < 0.5 - 1e-6;
}

function halfBoundary(pos) {
  const inBar = beatInBar(pos);
  const halfEnd = inBar < 2 - 1e-6 ? 2 : 4;
  return pos + (halfEnd - inBar);
}

function emitBeam(notes, clef, out) {
  if (notes.length >= 2) {
    const dir = stemDirForNotes(notes, clef);
    const inner = notes.map((note) => withStemDir(note.xml, dir)).join("");
    out.push(`<beam stem.dir="${dir}">${inner}</beam>`);
  } else if (notes.length === 1) {
    out.push(notes[0].xml);
  }
}

function emitBeatGroups(run, start, clef, out) {
  let at = start;
  let slice = [];
  let sliceStart = start;
  const flush = () => {
    emitBeam(slice, clef, out);
    slice = [];
  };
  for (const note of run) {
    if (slice.length && Math.floor(at + 1e-6) !== Math.floor(sliceStart + 1e-6)) {
      flush();
      sliceStart = at;
    }
    slice.push(note);
    at += note.beats;
  }
  flush();
}

function emitHalfBarGroup(run, start, clef, out) {
  const dir = stemDirForNotes(run, clef);
  let at = start;
  const inner = run.map((note, index) => {
    const next = run[index + 1];
    const nextAt = at + note.beats;
    const breaksec = next && subEighth(note) && subEighth(next)
      && Math.floor(at + 1e-6) !== Math.floor(nextAt + 1e-6)
      ? 1
      : 0;
    const xml = withBreaksec(withStemDir(note.xml, dir), breaksec);
    at = nextAt;
    return xml;
  }).join("");
  out.push(`<beam stem.dir="${dir}">${inner}</beam>`);
}

function emitLayer(tokens, clef = "bass", origin = 0) {
  const out = [];
  let i = 0;
  let cursor = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token.type === "tuplet") {
      if (token.items) {
        const dir = stemDirForNotes(token.items.filter((el) => !el.rest), clef);
        let inner = "";
        let beam = [];
        const flush = () => {
          if (beam.length >= 2) inner += `<beam stem.dir="${dir}">${beam.map((note) => withStemDir(note.xml, dir)).join("")}</beam>`;
          else if (beam.length === 1) inner += beam[0].xml;
          beam = [];
        };
        for (const el of token.items) {
          if (el.rest) { flush(); inner += el.xml; }
          else beam.push(el);
        }
        flush();
        out.push(`<tuplet num="${token.num}" numbase="${token.numbase}" bracket.visible="${token.bracket ? "true" : "false"}">${inner}</tuplet>`);
      } else {
        const dir = stemDirForNotes(token.notes, clef);
        const inner = token.notes.map((note) => withStemDir(note.xml, dir)).join("");
        out.push(`<tuplet num="3" numbase="2" bracket.visible="false"><beam stem.dir="${dir}">${inner}</beam></tuplet>`);
      }
      cursor += token.beats;
      i += 1;
      continue;
    }
    if (beamableNote(token)) {
      const start = origin + cursor;
      const limit = halfBoundary(start);
      if (start + token.beats > limit + 1e-6) {
        out.push(token.xml);
        cursor += token.beats;
        i += 1;
        continue;
      }
      const run = [];
      while (i < tokens.length && beamableNote(tokens[i])) {
        const at = origin + cursor + run.reduce((sum, note) => sum + note.beats, 0);
        if (at + tokens[i].beats > limit + 1e-6) break;
        run.push(tokens[i]);
        i += 1;
      }
      if (run.length < 2) out.push(run[0].xml);
      else if (run.some(eighthLevel)) emitHalfBarGroup(run, start, clef, out);
      else emitBeatGroups(run, start, clef, out);
      cursor += run.reduce((sum, note) => sum + note.beats, 0);
      continue;
    }
    out.push(token.xml);
    cursor += token.beats;
    i += 1;
  }
  return out.join("");
}

export function groupLayerTokens(tokens, clef = "bass", origin = 0) {
  return emitLayer(tokens, clef, origin);
}

function meiChordText(name) {
  return String(name)
    .replace(/[\s\u00A0\u2000-\u200B\u202F\u205F\u3000]+/g, "")
    .replaceAll("♭", "b")
    .replaceAll("♯", "#")
    .replaceAll("°", "o")
    .replaceAll("ø", "h")
    .replaceAll("△", "M")
    .replaceAll("Δ", "M")
    .replaceAll("−", "-");
}

function literalRend(text) {
  const name = meiChordText(text);
  return `<rend fontfam="sans-serif" fontname="Noto Sans" fontweight="bold">${esc(name)}</rend>`;
}

export function wrapCueLines(text, width = 16) {
  const value = String(text).trim();
  const words = value.split(/\s+/).filter(Boolean);
  if (words.length < 2 || value.length <= width) return esc(value);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.map(esc).join("<lb/>");
}

function harmXml(ctx, chord, tstamp) {
  const id = nextId(ctx, "h");
  const rawName = chordSymbolName(
    ctx.concertKey,
    chord.intervalFromTonic,
    chord.quality,
    ctx.displayMode,
    ctx.quality,
    chord.slashIntervalFromTonic,
    chord.usesFlats,
    chord.spellFrom,
  );
  const name = chord.displayRoot
    ? rawName.replace(/^[A-G][♭♯b#]?/u, chord.displayRoot)
    : rawName;
  return `<harm xml:id="${id}" place="above" staff="1" tstamp="${tstamp}">${literalRend(name)}</harm>`;
}

function dirXml(ctx, text, tstamp) {
  const id = nextId(ctx, "d");
  return `<dir xml:id="${id}" type="cue" place="below" staff="1" tstamp="${tstamp}" vgrp="1">${wrapCueLines(text)}</dir>`;
}

function sectionXml(ctx, label) {
  if (!label) return "";
  const id = nextId(ctx, "d");
  return `<dir xml:id="${id}" type="section" place="above" staff="1" tstamp="1">${wrapCueLines(label)}</dir>`;
}

function beatGridLayer() {
  return `<layer n="2">${'<space dur="4"/>'.repeat(BEATS_PER_BAR)}</layer>`;
}

function tstampAt(beat, barStart) {
  const at = beat - barStart + 1;
  return Number.isInteger(at) || almost(at, Math.round(at)) ? String(Math.round(at)) : String(Math.round(at * 100) / 100);
}

function measureXml({
  n,
  ctx,
  tokens,
  chords,
  barStart,
  cue,
  section,
  metcon = true,
  rightBar = "single",
}) {
  const inBar = beatInBar(barStart);
  const origin = barStart < -1e-6 || almost(inBar, 0) ? inBar : 0;
  const layer = emitLayer(tokens, ctx.clef, origin);
  const harms = chords.map((chord) => harmXml(ctx, chord, tstampAt(chord.startBeat, barStart)));
  const dirs = [];
  if (section) dirs.push(sectionXml(ctx, section));
  if (cue) dirs.push(dirXml(ctx, cue, "1"));
  if (ctx.measureLickCues) dirs.push(...ctx.measureLickCues.splice(0));
  const right = rightBar === "end" ? ' right="end"' : "";
  const meter = metcon ? "" : ' metcon="false"';
  const grid = metcon ? beatGridLayer() : "";
  return `<measure n="${n}"${meter}${right}><staff n="1"><layer n="1">${layer}</layer>${grid}</staff>${harms.join("")}${dirs.join("")}</measure>`;
}

function staffDefXml(ctx) {
  const clef = meiClef(ctx.clef);
  const count = Number.isInteger(ctx.meterCount) && ctx.meterCount > 0 ? ctx.meterCount : 4;
  return `<staffDef n="1" lines="5" clef.shape="${clef.shape}" clef.line="${clef.line}" keysig="${meiKeysig(ctx.shownKey)}" meter.count="${count}" meter.unit="4"/>`;
}

function measureBounds(form, bar, isolatedCell, applicationId) {
  if (isolatedCell) {
    const barStart = bar * BEATS_PER_BAR;
    return { barStart, barEnd: Math.min(learnBeatsFor(applicationId), barStart + BEATS_PER_BAR) };
  }
  const meter = formMeterBeats(form);
  if (meter) return { barStart: bar * meter, barEnd: (bar + 1) * meter };
  const row = formBarStarts(form)[bar];
  const barStart = row?.start ?? bar * BEATS_PER_BAR;
  const beats = row?.beats > 0 ? row.beats : BEATS_PER_BAR;
  return { barStart, barEnd: barStart + beats };
}

function wrapScore(ctx, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.0">
  <meiHead><fileDesc><titleStmt><title>DuoJazz</title></titleStmt><pubStmt/></fileDesc></meiHead>
  <music><body><mdiv><score>
    <scoreDef>
      <staffGrp>${staffDefXml(ctx)}</staffGrp>
    </scoreDef>
    <section>${body}</section>
  </score></mdiv></body></music>
</mei>
`;
}

function barAdvanceBreak(bar, barCount, barsPerLine) {
  if (bar === barCount - 1) return false;
  return (bar + 1) % barsPerLine === 0;
}

function sectionLabel(form, barNumber) {
  return form.sections?.find((section) => section.startBar === barNumber)?.label ?? "";
}

function renderFormMei({
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  mode = "model",
  showCues = false,
  showNoteNames = false,
  barsPerLine = 4,
  isolated = false,
}) {
  const ctx = formContext(concertKey, displayMode, applicationId, melodyRegister, clef);
  ctx.showNoteNames = showNoteNames;
  const form = formForApplication(applicationId);
  const isolatedCell = isolated && (mode === "phrase" || mode === "chords");
  const app = applicationById(applicationId);
  const rawChords = isolatedCell
    ? learnChords(concertKey, displayMode, applicationId)
    : chorusChords(concertKey, displayMode, applicationId);
  const chords = isolatedCell && app?.applyLesson
    ? reconcileApplyChords(rawChords, { application: app, concertKey, displayMode })
    : rawChords;
  ctx.chords = chords;
  const barCount = isolatedCell
    ? Math.max(1, Math.ceil(learnBeatsFor(applicationId) / BEATS_PER_BAR))
    : form.bars.length;
  const items = pitchedItems(
    applicationId,
    mode === "phrase" || mode === "chords" ? "landing" : mode,
    isolated || mode === "phrase" || mode === "chords",
    concertKey.pc,
    displayMode,
  );
  const slashRests = mode === "landing" || mode === "slash";
  const slashAll = mode === "slash";
  const measures = [];
  const { showLickReference, lickReferenceOffset } = applicationById(applicationId);
  if (showLickReference && (mode === "phrase" || (!isolated && (mode === "landing" || mode === "model")))) {
    ctx.lickCues = new Map();
    ctx.measureLickCues = [];
    const seen = new Set();
    for (const item of items) {
      if (item.type !== "note" || item.role !== "phrase" || seen.has(item.spotIndex)) continue;
      seen.add(item.spotIndex);
      const cueItem = lickReferenceOffset
        ? { ...item, cellTonicInterval: wrapPc((item.cellTonicInterval ?? 0) + lickReferenceOffset) }
        : item;
      const root = lickTonicName(ctx.shownKey, cueItem);
      ctx.lickCues.set(item, `Think ${root}`);
    }
  }

  const pickupNotes = mode === "chords"
    ? []
    : items.filter((item) => item.type === "note" && item.beat < -1e-6);
  if (pickupNotes.length) {
    ctx.barState = newBarState(ctx.shownKey);
    const start = pickupNotes[0].beat;
    const tokens = slashAll
      ? restTokens(start, -start, true, ctx)
      : sliceTokens(items, start, 0, ctx, slashRests);
    measures.push(measureXml({
      n: 0,
      ctx,
      tokens,
      chords: [],
      barStart: start,
      metcon: false,
    }));
  }

  const useNotes = mode === "model" || mode === "phrase" || mode === "landing";
  const meterCount = isolatedCell ? 4 : formMeterBeats(form);
  ctx.meterCount = Number.isInteger(meterCount) && meterCount > 0 ? meterCount : 4;
  for (let bar = 0; bar < barCount; bar += 1) {
    ctx.barState = newBarState(ctx.shownKey);
    const { barStart, barEnd } = measureBounds(form, bar, isolatedCell, applicationId);
    const barChords = chords.filter((chord) => (
      chord.startBeat < barEnd - 1e-6 && chord.startBeat + chord.durationBeats > barStart + 1e-6
    ));
    let tokens;
    if (mode === "chords") {
      tokens = [{ beats: barEnd - barStart, beamable: false, xml: `<space ${durAttrs(barEnd - barStart)}/>` }];
    } else if (slashAll) {
      tokens = restTokens(barStart, barEnd - barStart, true, ctx);
    } else if (useNotes) {
      tokens = sliceTokens(items, barStart, barEnd, ctx, slashRests);
    } else {
      tokens = restTokens(barStart, barEnd - barStart, true, ctx);
    }
    const cue = showCues ? cueCaption(bar + 1, applicationId) : "";
    const last = bar === barCount - 1;
    measures.push(measureXml({
      n: bar + 1,
      ctx,
      tokens,
      chords: barChords,
      barStart,
      cue,
      section: isolated ? "" : sectionLabel(form, bar + 1),
      metcon: almost(barEnd - barStart, 4),
      rightBar: last ? "end" : "single",
    }));
    if (barAdvanceBreak(bar, barCount, barsPerLine)) measures.push("<sb/>");
  }
  return wrapScore(ctx, measures.join(""));
}

export function phraseMEI(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  options = {},
) {
  const barCount = phraseMeasureCount(applicationId);
  const barsPerLine = options.barsPerLine ?? Math.min(5, Math.max(2, barCount));
  return renderFormMei({
    concertKey,
    displayMode,
    applicationId,
    clef,
    melodyRegister,
    mode: "phrase",
    showCues: false,
    showNoteNames: options.showNoteNames,
    barsPerLine,
    isolated: true,
  });
}

export function modelMEI(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  options = {},
) {
  return renderFormMei({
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

export function slashMEI(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  options = {},
) {
  return renderFormMei({
    concertKey,
    displayMode,
    applicationId,
    clef,
    melodyRegister: DEFAULT_MELODY_REGISTER,
    mode: "slash",
    showCues: Boolean(options.showCues),
    barsPerLine: options.barsPerLine ?? 4,
  });
}

export function landingMEI(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  melodyRegister = DEFAULT_MELODY_REGISTER,
  options = {},
) {
  return renderFormMei({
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

export function chordsOnlyMEI(
  concertKey,
  displayMode,
  applicationId = DEFAULT_APPLICATION_ID,
  clef = DEFAULT_CLEF,
  options = {},
) {
  const isolated = Boolean(options.isolated);
  const barCount = isolated
    ? Math.max(1, Math.ceil(learnBeatsFor(applicationId) / BEATS_PER_BAR))
    : undefined;
  return renderFormMei({
    concertKey,
    displayMode,
    applicationId,
    clef,
    melodyRegister: DEFAULT_MELODY_REGISTER,
    mode: "chords",
    showCues: false,
    barsPerLine: options.barsPerLine ?? (isolated ? Math.min(5, Math.max(2, barCount ?? 2)) : 4),
    isolated,
  });
}

export function chorusStaffMEI({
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
  if (mode === "chords") {
    return chordsOnlyMEI(concertKey, displayMode, applicationId, clef, { barsPerLine, isolated });
  }
  if (mode === "slash") {
    return slashMEI(concertKey, displayMode, applicationId, clef, { showCues, barsPerLine });
  }
  if (mode === "landing") {
    return landingMEI(concertKey, displayMode, applicationId, clef, melodyRegister, { showCues, barsPerLine });
  }
  return modelMEI(concertKey, displayMode, applicationId, clef, melodyRegister, { showCues, barsPerLine });
}

export function meiHasBowing(mei) {
  return /artic="(?:upbow|dnbow|bow)"/.test(String(mei));
}

function meiTagBeats(tag) {
  if (tag.startsWith("<mRest")) return 4;
  const dur = Number(tag.match(/\bdur="(\d+)"/)?.[1] ?? 0);
  if (!dur) return 0;
  const dots = Number(tag.match(/\bdots="(\d+)"/)?.[1] ?? 0);
  let beats = 4 / dur;
  if (dots) beats += beats / 2;
  return beats;
}

function layerBeamCrossesBeat3(layer) {
  const tags = layer.matchAll(/<beam\b[^>]*>|<\/beam>|<tuplet\b[^>]*>|<\/tuplet>|<note\b[^>]*\/?>|<rest\b[^>]*\/?>|<space\b[^>]*\/?>|<mRest\/>/g);
  const beams = [];
  const scales = [];
  let beat = 0;
  for (const match of tags) {
    const tag = match[0];
    if (tag.startsWith("<tuplet")) {
      const num = Number(tag.match(/\bnum="(\d+)"/)?.[1] ?? 3);
      const numbase = Number(tag.match(/\bnumbase="(\d+)"/)?.[1] ?? 2);
      scales.push(num ? numbase / num : 1);
      continue;
    }
    if (tag === "</tuplet>") {
      scales.pop();
      continue;
    }
    if (tag.startsWith("<beam")) {
      beams.push(beat);
      continue;
    }
    if (tag === "</beam>") {
      const start = beams.pop();
      if (start == null) continue;
      const inBar = beatInBar(start);
      const boundary = start + ((inBar < 2 - 1e-6 ? 2 : 4) - inBar);
      if (start < boundary - 1e-6 && beat > boundary + 1e-6) return true;
      continue;
    }
    const scale = scales.reduce((factor, item) => factor * item, 1);
    beat += meiTagBeats(tag) * scale;
  }
  return false;
}

export function meiBeamGroupsCrossBeat3(mei) {
  const measures = String(mei).matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/g);
  for (const measure of measures) {
    const layer = measure[1].match(/<layer n="1">([\s\S]*?)<\/layer>/);
    if (layer && layerBeamCrossesBeat3(layer[1])) return true;
  }
  return false;
}

export function countSystemBreaks(mei) {
  return (String(mei).match(/<sb\/>/g) ?? []).length;
}

export function countMeasures(mei) {
  return (String(mei).match(/<measure\b/g) ?? []).length;
}

/**
 * Group rendered MEI melody note `xml:id`s in logical phrase order, keeping tied
 * noteheads under one index and skipping slash accompaniment heads.
 */
export function meiNoteIdGroups(mei) {
  const groups = [];
  for (const match of String(mei ?? "").matchAll(/<note\b([^>]*)>/g)) {
    const attrs = match[1];
    if (/\btype="slash"/.test(attrs)) continue;
    const id = attrs.match(/\bxml:id="([^"]+)"/)?.[1];
    if (!id) continue;
    const tie = attrs.match(/\btie="([^"]+)"/)?.[1] ?? "";
    if ((tie === "t" || tie === "m") && groups.length) {
      groups[groups.length - 1].push(id);
    } else {
      groups.push([id]);
    }
  }
  return groups;
}
