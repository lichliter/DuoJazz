/**
 * iReal-style chart grids and the licks-for-tune index.
 */

import { getKey, displayKey, chordSymbolName, spellChartDegree, wrapPc } from "./music.js";
import { instrumentOrDefault, writtenSemitones } from "./instruments.js";
import { TUNES, tuneById, tuneFormId } from "./tunes.js";
import { MODULES, applicationById, formById } from "./registry.js";
import { TWELVE_KEY_IDS, visibleModuleLessons } from "./session.js";

/** Key picker labels from the shared spelling table (minor: C♯m and F♯m, not D♭m and G♭m). */
export function chartKeyChoices(quality = "minor", instrumentId = "piano") {
  const mode = quality === "major" ? "major" : "minor";
  return TWELVE_KEY_IDS.map((id) => ({
    id,
    label: displayKey(getKey(id), instrumentId, mode).shortName,
  }));
}

const BARS_PER_ROW = 4;

const TUNE_CHART_META = {
  "nows-time": { composer: "Charlie Parker", style: "blues" },
  four: { composer: "Miles Davis", style: "swing" },
  "tune-up": { composer: "Miles Davis", style: "swing" },
  "st-thomas": { composer: "Sonny Rollins", style: "calypso" },
  attya: { composer: "Jerome Kern", style: "swing" },
  "autumn-leaves": { composer: "Joseph Kosma", style: "swing" },
  "so-what": { composer: "Miles Davis", style: "modal" },
  "another-you": { composer: "Harry Warren", style: "swing" },
  recordame: { composer: "Joe Henderson", style: "bossa" },
  nutville: { composer: "Horace Silver", style: "latin" },
};

export function chartTuneList(tunes = TUNES) {
  return tunes.map((tune) => chartTuneRow(tune));
}

export function chartTuneRow(tune) {
  const meta = TUNE_CHART_META[tune.id] ?? {};
  const concert = getKey(tune.key);
  const quality = tune.keyQuality === "major" ? "major" : "minor";
  const named = displayKey(concert, "concert", quality);
  return {
    id: tune.id,
    title: tune.title,
    composer: tune.composer ?? meta.composer ?? "",
    style: tune.style ?? tune.feel ?? meta.style ?? "",
    key: tune.keyLabel || named.shortName,
    keyId: tune.key,
    keyQuality: quality,
  };
}

const SUFFIX_GLYPHS = [
  ["maj", "△"],
  ["min", "−"],
  ["^", "△"],
  ["-", "−"],
  ["b", "♭"],
  ["#", "♯"],
  ["o", "°"],
  ["h", "ø"],
];

/** iReal quality text (`-7`, `^7`, `h7`) drawn with the chart's jazz glyphs. */
export function irealSuffixSymbol(suffix) {
  let text = String(suffix ?? "");
  for (const [from, to] of SUFFIX_GLYPHS) text = text.replaceAll(from, to);
  return text;
}

function renderChartChord(chord, concertTonic, displayMode, keyQuality, tonicLetter) {
  const beats = chord?.durationBeats ?? 4;
  const alt = chord?.alt
    ? renderChartChord(chord.alt, concertTonic, displayMode, keyQuality, tonicLetter)
    : null;
  const altName = alt ? { alt: { name: alt.name } } : null;
  if (chord?.quality === "nc" || chord?.nc) return { beats, name: "N.C.", ...altName };
  const lettered = Boolean(tonicLetter) && chord?.rootLetter != null && chord?.suffix != null;
  if (lettered || chord?.suffix != null) {
    const root = spellChartDegree(concertTonic, chord.intervalFromTonic, displayMode, keyQuality, {
      tonicLetter: lettered ? tonicLetter : null,
      letter: lettered ? chord.rootLetter : null,
      usesFlats: chord.usesFlats,
      spellFrom: chord.spellFrom,
    });
    const slash = chord.slashIntervalFromTonic == null ? "" : `/${spellChartDegree(
      concertTonic,
      chord.slashIntervalFromTonic,
      displayMode,
      keyQuality,
      {
        tonicLetter: lettered ? tonicLetter : null,
        letter: lettered ? chord.slashLetter : null,
        usesFlats: chord.slashUsesFlats ?? chord.usesFlats,
        spellFrom: chord.spellFrom,
      },
    )}`;
    return { beats, name: `${root}${irealSuffixSymbol(chord.suffix)}${slash}`, ...altName };
  }
  return {
    beats,
    name: chordSymbolName(
      concertTonic,
      chord.intervalFromTonic,
      chord.quality,
      displayMode,
      keyQuality,
      chord.slashIntervalFromTonic,
      chord.usesFlats,
      chord.spellFrom,
    ),
    ...altName,
  };
}

export function chartBarChords(bar, concertTonic, displayMode, keyQuality, tonicLetter = null) {
  const chords = Array.isArray(bar) ? bar : (bar?.chords ?? []);
  return chords.map((chord) => renderChartChord(chord, concertTonic, displayMode, keyQuality, tonicLetter));
}

function barChords(bar) {
  return Array.isArray(bar) ? bar : (bar?.chords ?? []);
}

function chartTonicLetter(source, concertTonic, instrument, quality) {
  if (!source?.tonicLetter) return null;
  const written = displayKey(concertTonic, instrument.id, quality);
  const home = getKey(source.key);
  if (wrapPc(concertTonic.pc) !== wrapPc(home.pc) || writtenSemitones(instrument.id) % 12 !== 0) {
    return written.shortName[0];
  }
  return source.tonicLetter;
}

export function chartGrid(tune, {
  instrumentId = "piano",
  concertKeyId = null,
  barsPerRow = BARS_PER_ROW,
} = {}) {
  const source = typeof tune === "string" ? tuneById(tune) : tune;
  const instrument = instrumentOrDefault(instrumentId);
  const quality = source.keyQuality === "major" ? "major" : "minor";
  const concertTonic = getKey(concertKeyId ?? source.key);
  const written = displayKey(concertTonic, instrument.id, quality);
  const tonicLetter = chartTonicLetter(source, concertTonic, instrument, quality);
  const homeWritten = wrapPc(concertTonic.pc) === wrapPc(getKey(source.key).pc)
    && writtenSemitones(instrument.id) % 12 === 0;
  const rows = [];
  let barNumber = 1;
  for (const section of source.sections ?? []) {
    const count = section.bars.length;
    section.bars.forEach((bar, index) => {
      const col = (barNumber - 1) % barsPerRow;
      if (col === 0) rows.push({ bars: [] });
      const row = rows.at(-1);
      const meta = Array.isArray(bar) ? null : bar;
      const cell = {
        number: barNumber,
        sectionLabel: meta?.sectionLabel ?? (index === 0 ? (section.label ?? null) : null),
        repeatStart: Boolean(meta?.repeatStart) || (Boolean(section.repeatStart) && index === 0),
        repeatEnd: Boolean(meta?.repeatEnd) || (Boolean(section.repeatEnd) && index === count - 1),
        chords: chartBarChords(barChords(bar), concertTonic, instrument.id, quality, tonicLetter),
      };
      if (meta?.ending != null) cell.ending = meta.ending;
      if (meta?.timeSignature) cell.timeSignature = meta.timeSignature;
      if (meta?.segno) cell.segno = true;
      if (meta?.coda) cell.coda = true;
      if (meta?.fermata) cell.fermata = true;
      if (meta?.finalBar) cell.finalBar = true;
      if (meta?.doubleStart) cell.doubleStart = true;
      if (meta?.doubleEnd) cell.doubleEnd = true;
      if (meta?.playerEnd) cell.playerEnd = true;
      if (meta?.repeatCount) cell.repeatCount = meta.repeatCount;
      if (meta?.navigation) cell.navigation = meta.navigation;
      if (meta?.comments?.length) cell.comments = meta.comments;
      if (meta?.alternates?.length) {
        cell.alternates = chartBarChords(meta.alternates, concertTonic, instrument.id, quality, tonicLetter)
          .map((chord) => chord.name);
      }
      row.bars.push(cell);
      barNumber += 1;
    });
  }
  const timeSignature = rows.flatMap((row) => row.bars).find((bar) => bar.timeSignature)?.timeSignature ?? null;
  return {
    tuneId: source.id,
    title: source.title,
    composer: chartTuneRow(source).composer,
    style: chartTuneRow(source).style,
    instrumentId: instrument.id,
    concertKeyId: concertTonic.id,
    writtenKey: homeWritten && source.keyLabel ? source.keyLabel : written.shortName,
    writtenKeyName: homeWritten && source.keyName ? source.keyName : written.name,
    ...(timeSignature ? { timeSignature } : {}),
    barsPerRow,
    barCount: barNumber - 1,
    sections: rows.flatMap((row) => row.bars)
      .filter((bar) => bar.sectionLabel)
      .map((bar) => ({ label: bar.sectionLabel, startBar: bar.number })),
    rows,
  };
}

export function licksForTune(tuneId, modules = MODULES) {
  const rows = [];
  for (const module of modules) {
    for (const lesson of visibleModuleLessons(module)) {
      if (!lessonUsesTune(lesson, tuneId)) continue;
      rows.push({
        lessonId: lesson.id,
        moduleId: module.id,
        moduleNumber: module.number,
        moduleName: module.name,
        bars: lesson.context,
        label: `Module ${module.number} · ${module.name}`,
        detail: lesson.context,
      });
    }
  }
  return rows;
}

function lessonUsesTune(lesson, tuneId) {
  if (lesson.tuneId === tuneId) return true;
  const app = applicationById(lesson.applicationId);
  if (!app) return false;
  if (app.tuneId === tuneId) return true;
  if (app.formId === tuneFormId(tuneId)) return true;
  const form = formById(app.formId);
  return form?.tuneId === tuneId || form?.id === tuneFormId(tuneId);
}
