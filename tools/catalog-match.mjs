/**
 * Opt-in iReal catalog coverage. Not imported by the live registry or app startup.
 * Scans compiled charts against workbook, extended, custom, and classic practice variants.
 * Placements reuse practice-catalog timing, then reject clashes the family check would keep.
 */

import { chordToneIntervals } from "../js/chord-tones.js";
import { extendedApplicationDefinitions } from "../js/extended-applications.js";
import { chordFamily, variantSoundEnd } from "../js/practice-catalog.js";
import { workbookApplicationDefinitions } from "../js/workbook-applications.js";
import { qualityForIrealSuffix } from "./ireal-suffixes.mjs";

const EPS = 1e-6;
const BEATS_PER_BAR = 4;

/** Qualities whose symbol states an alteration. Family matching does not accept these. */
export const EXPLICITLY_ALTERED_QUALITIES = Object.freeze([
  "dominant7alt",
  "dominant7b9",
  "dominant7s9",
  "dominant7b13",
  "dominant7s5",
  "dominant7s11",
  "major7b5",
  "minorb6",
  "minormaj7",
]);

/** Canonical chart qualities. Raw symbols such as "7alt" are unsupported, not aliased. */
export const SUPPORTED_QUALITIES = Object.freeze([
  "minor7",
  "dominant7",
  "major",
  "major7",
  "minor7b5",
  "minor6",
  "halfdim7",
  "dominant7b9",
  "minor",
  "minorb6",
  "major6",
  "dominant7b13",
  "dominant7s11",
  "dominant7s5",
  "dominant7s9",
  "dominant7alt",
  "diminished7",
  "dominant9",
  "dominant7sus",
  "minormaj7",
  "minor11",
  "major7b5",
]);

const ALTERED = new Set(EXPLICITLY_ALTERED_QUALITIES);
const SUPPORTED = new Set(SUPPORTED_QUALITIES);

export const COVERAGE_RULES = Object.freeze({
  beatsPerBar: BEATS_PER_BAR,
  anticipatoryPickup: "A pickup that starts and ends inside one chord, and finishes at the entrance, is kept. A chord change anywhere from the first sounding pickup note through its last note, including between two pickup notes, is rejected. A note held from a different chord into the entrance is rejected.",
  altered: "An explicitly altered or unsupported quality matches only when that variant's qualities allowlist names it. Plain family matching accepts the unaltered family only.",
  heldNotes: "A sounding note that continues into a chord the pattern does not accept is a held-note clash. The window through the last note, including rests inside it, must fit the stated pattern.",
  meter: "Each bar keeps its own quarter-note length, including 3/4 and other meters. A lick matches there when its sounding beats fit that bar and any following bars that are actually adjacent. One odd bar does not drop the rest of the tune. 4/4 and cut time (2/2) are both four quarters.",
  navigation: "A placement cannot cross from one numbered ending into another, out of an ending after its repeat, through D.C./D.S./Fine, past a final bar, or into a coda from the bar before it. The repeat body is not spliced onto a later ending.",
  suffix: "The written suffix must be the canonical spelling of the stored quality. Unlisted suffixes such as ^7#11, 13, or 69 are not folded into a broad quality. A slash bass that is not a chord tone or a written extension of that quality is not a plain inversion.",
  alternates: "chord.alt is an alternate change and is not scanned.",
  durations: "Several chords in one bar must each carry a duration. A single chord with no duration fills the tune meter, then a bar meter, and otherwise a 4-beat bar, which is the live chart convention. A bar meter replaces the tune meter for that bar and the bars after it. Missing splits are not invented.",
  repeats: "The linear bar list is scanned once. Repeats, D.S., and codas are not expanded.",
  slash: "Matching uses the chord root. Slash bass is not a separate harmony.",
  noFallback: "There is no nearest-chord or nearest-quality placement.",
});

const pc = (n) => ((n % 12) + 12) % 12;

function roundBeat(value) {
  return Math.round(value * 1000) / 1000;
}

function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function isExplicitlyAlteredQuality(quality) {
  return ALTERED.has(quality);
}

export function isSupportedQuality(quality) {
  return SUPPORTED.has(quality);
}

export function locateBeat(beat, beatsPerBar = BEATS_PER_BAR) {
  const barIndex = Math.floor((beat + 1e-9) / beatsPerBar);
  const beatOffset = roundBeat(beat - barIndex * beatsPerBar);
  return { bar: barIndex + 1, beat: roundBeat(beatOffset + 1), beatOffset };
}

export function readMeter(value) {
  if (value == null || value === "") return null;
  if (typeof value === "string") {
    const text = value.trim().replace(/-/g, "/");
    const match = /^(\d+)\s*\/\s*(\d+)$/.exec(text);
    if (!match) return { count: null, unit: null, text };
    return { count: Number(match[1]), unit: Number(match[2]), text: `${match[1]}/${match[2]}` };
  }
  if (typeof value === "object") {
    const count = finiteNumber(value.count ?? value.beats ?? value.numerator ?? value.beatsPerBar);
    const unit = finiteNumber(value.unit ?? value.beatUnit ?? value.denominator);
    if (count == null) return { count: null, unit: null, text: "unreadable" };
    const text = unit == null ? String(count) : `${count}/${unit}`;
    return { count, unit, text };
  }
  return { count: null, unit: null, text: String(value) };
}

/** Quarter-note length of one bar. 4/4 and 2/2 are both four quarters. */
function meterQuarterBeats(meter) {
  if (!meter || meter.count == null) return null;
  const unit = meter.unit ?? 4;
  if (!unit) return null;
  return meter.count * (4 / unit);
}

function meterRejects(meter) {
  if (!meter) return null;
  if (meter.count == null) return meter.text || "unreadable";
  const quarters = meterQuarterBeats(meter);
  if (quarters != null && Math.abs(quarters - BEATS_PER_BAR) < 1e-4) return null;
  return meter.text || `${meter.count}/${meter.unit ?? "?"}`;
}

function chordDuration(chord) {
  if (!chord || typeof chord !== "object") return { ok: false };
  if ("durationBeats" in chord || "beats" in chord || "duration" in chord) {
    const value = finiteNumber(chord.durationBeats ?? chord.beats ?? chord.duration);
    return value == null ? { ok: false } : { ok: true, beats: value };
  }
  return { ok: true, beats: null };
}

function chordRoot(chord) {
  if (!chord || typeof chord !== "object") return null;
  if ("intervalFromTonic" in chord) return finiteNumber(chord.intervalFromTonic);
  if ("root" in chord) return finiteNumber(chord.root);
  return null;
}

function barChords(bar) {
  if (Array.isArray(bar)) return { chords: bar, meter: null, beatsPerBar: null };
  if (bar && typeof bar === "object" && Array.isArray(bar.chords)) {
    return {
      chords: bar.chords,
      meter: bar.meter ?? bar.timeSignature ?? null,
      beatsPerBar: finiteNumber(bar.beatsPerBar ?? bar.beats),
    };
  }
  return null;
}

function tuneBarSource(tune) {
  const fromSections = Array.isArray(tune.sections)
    ? tune.sections.flatMap((section) => section?.bars ?? [])
    : null;
  if (fromSections?.length) return fromSections;
  if (Array.isArray(tune.bars) && tune.bars.length) return tune.bars;
  return fromSections ?? (Array.isArray(tune.bars) ? tune.bars : []);
}

function skip(tune, reason, detail, meter = null) {
  return {
    ok: false,
    id: tune?.id == null ? "(missing id)" : String(tune.id),
    title: tune?.title == null ? "" : String(tune.title),
    reason,
    detail,
    meter,
  };
}

function suffixDecision(chord) {
  if (!chord || !("suffix" in chord) || chord.suffix == null) return null;
  const suffix = String(chord.suffix);
  const canonical = qualityForIrealSuffix(suffix);
  if (canonical && canonical === chord.quality) return null;
  if (!suffix && (chord.quality === "major" || chord.quality === "minor")) return null;
  return { ok: false, reason: "suffix-clash", detail: suffix || "(empty)" };
}

/** Tensions named by a quality id or written suffix, beyond the 4-note horn arpeggio. */
function extensionIntervals(symbol) {
  const extra = new Set();
  if (typeof symbol !== "string" || !symbol) return extra;
  if (symbol.includes("alt")) {
    extra.add(1);
    extra.add(3);
    extra.add(6);
    extra.add(8);
    return extra;
  }
  if (symbol.includes("b9")) extra.add(1);
  else if (symbol.includes("#9") || symbol.includes("s9")) extra.add(3);
  else if (symbol.includes("9")) extra.add(2);

  if (symbol.includes("#11") || symbol.includes("s11")) extra.add(6);
  else if (symbol.includes("11")) {
    extra.add(2);
    extra.add(5);
  }

  if (symbol.includes("b13")) extra.add(8);
  else if (symbol.includes("13")) {
    extra.add(2);
    extra.add(9);
    if (symbol.includes("minor") || symbol.startsWith("-")) extra.add(5);
  }

  if (symbol.includes("sus")) extra.add(5);
  if (symbol.includes("b6")) extra.add(8);
  else if (symbol.includes("6") && !symbol.includes("13")) extra.add(9);
  return extra;
}

/** Quality-specific chord tones aligned with DuoJazz's backing voicings (`js/music.js`). */
const SLASH_BASE_INTERVALS = {
  minor7: [0, 3, 7, 10],
  dominant7: [0, 4, 7, 10],
  major7: [0, 4, 7, 11],
  minor7b5: [0, 3, 6, 10],
  minor6: [0, 3, 7, 9],
  halfdim7: [0, 3, 6, 10],
  dominant7b9: [0, 4, 7, 10, 1],
  minor: [0, 3, 7],
  minorb6: [0, 3, 7, 8],
  major6: [0, 4, 7, 9],
  major: [0, 4, 7],
  dominant7b13: [0, 4, 8, 10],
  dominant7s11: [0, 4, 6, 10],
  dominant7s5: [0, 4, 8, 10],
  dominant7s9: [0, 4, 7, 10, 3],
  dominant7alt: [0, 4, 6, 8, 10, 1, 3],
  diminished7: [0, 3, 6, 9],
  dominant9: [0, 4, 7, 10, 2],
  dominant7sus: [0, 5, 7, 10],
  minormaj7: [0, 3, 7, 11],
  minor11: [0, 3, 7, 10, 2, 5],
  major7b5: [0, 4, 6, 11],
};

function bassIsChordTone(quality, bass, suffix) {
  const tones = new Set();
  if (typeof quality === "string" && quality) {
    const specific = SLASH_BASE_INTERVALS[quality];
    if (specific) {
      for (const interval of specific) tones.add(pc(interval));
    } else {
      try {
        for (const interval of chordToneIntervals(quality)) tones.add(pc(interval));
      } catch {
        // Horn exercises do not define this quality. Written extensions may still apply.
      }
      for (const interval of extensionIntervals(quality)) tones.add(interval);
    }
  }
  for (const interval of extensionIntervals(suffix)) tones.add(interval);
  return tones.has(pc(bass));
}

function writtenDecision(expected, actual, anchor) {
  if (!actual) return { ok: false, reason: "insufficient-duration" };
  const suffix = suffixDecision(actual);
  if (suffix) return suffix;
  const decision = chordDecision(expected, actual, anchor);
  if (!decision.ok) return decision;
  if (actual.slashIntervalFromTonic == null || !Number.isFinite(actual.intervalFromTonic)) return { ok: true };
  const bass = pc(actual.slashIntervalFromTonic - actual.intervalFromTonic);
  if (bassIsChordTone(actual.quality, bass, actual.suffix)) return { ok: true };
  return { ok: false, reason: "slash-bass", detail: `bass ${bass} under ${actual.quality}` };
}

function readBarRecord(bar, inheritedBeats, inheritedMeter = null) {
  const read = barChords(bar);
  if (!read) {
    const rawMeter = bar && typeof bar === "object" ? (bar.meter ?? bar.timeSignature ?? null) : null;
    const rawBeats = bar && typeof bar === "object" ? finiteNumber(bar.beatsPerBar ?? bar.beats) : null;
    const meter = readMeter(rawMeter);
    const meterBeats = meterQuarterBeats(meter);
    const declared = rawBeats ?? (meterBeats != null ? meterBeats : inheritedBeats);
    return { ok: false, reason: "unreadable", declared, meter: meter?.text ?? null };
  }
  const meter = readMeter(read.meter);
  const meterBeats = meterQuarterBeats(meter);
  const declared = read.beatsPerBar ?? (meterBeats != null ? meterBeats : inheritedBeats);
  const usedInherited = read.beatsPerBar == null && meterBeats == null && inheritedBeats != null;
  const declaredMeter = meter?.text ?? null;
  if (!read.chords.length) return { ok: false, reason: "empty-bar", declared, meter: declaredMeter };
  const chords = [];
  let unspecified = 0;
  for (const chord of read.chords) {
    const duration = chordDuration(chord);
    if (!duration.ok) return { ok: false, reason: "missing-duration", declared, meter: declaredMeter };
    if (duration.beats == null) unspecified += 1;
    const root = chordRoot(chord);
    chords.push({
      intervalFromTonic: root,
      quality: typeof chord?.quality === "string" ? chord.quality : "",
      durationBeats: duration.beats,
      missingRoot: root == null,
      ...(chord && "suffix" in chord ? { suffix: chord.suffix } : {}),
      ...(chord?.slashIntervalFromTonic != null ? { slashIntervalFromTonic: chord.slashIntervalFromTonic } : {}),
    });
  }
  let stampedMeter = null;
  if (unspecified) {
    const fill = declared ?? BEATS_PER_BAR;
    if (chords.length === 1 && fill > EPS) {
      chords[0].durationBeats = fill;
      if (!meter?.text && usedInherited) stampedMeter = inheritedMeter;
    } else return { ok: false, reason: "missing-duration", declared, meter: declaredMeter };
  }
  const total = chords.reduce((sum, chord) => sum + chord.durationBeats, 0);
  if (!(total > EPS)) return { ok: false, reason: "empty-bar", declared, meter: declaredMeter };
  return {
    ok: true,
    beats: total,
    meter: meter?.text ?? stampedMeter ?? null,
    chords,
    meta: {
      ending: bar?.ending ?? null,
      repeatEnd: Boolean(bar?.repeatEnd),
      navigation: bar?.navigation || null,
      coda: Boolean(bar?.coda),
      finalBar: Boolean(bar?.finalBar),
      playerEnd: Boolean(bar?.playerEnd),
    },
  };
}

/** Numbered endings stay active through the bar that repeats, then stop. */
function assignEndingRegions(records) {
  let region = null;
  let carry = false;
  return records.map((record) => {
    if (!record.ok) {
      carry = false;
      region = null;
      return { ...record, endingRegion: null };
    }
    if (record.meta.ending != null) {
      region = record.meta.ending;
      carry = true;
    } else if (!carry) region = null;
    const endingRegion = region;
    if (record.meta.repeatEnd) carry = false;
    return { ...record, endingRegion };
  });
}

function boundaryReason(left, right) {
  if (!left?.ok || !right?.ok) return "unreadable";
  if (left.endingRegion != null && left.endingRegion !== right.endingRegion) return "ending";
  if (left.meta.navigation || left.meta.finalBar || left.meta.playerEnd) return "navigation";
  if (right.meta.coda && !left.meta.coda) return "navigation";
  return null;
}

/**
 * Bar-addressed chart. Durations stay in quarter beats, so a 3/4 bar is three quarters.
 * Blocks are beats a sounding window must not cross.
 */
export function buildChart(barRecords) {
  const regions = assignEndingRegions(barRecords);
  const bars = [];
  const barSpans = [];
  const blocks = [];
  let cursor = 0;
  regions.forEach((record, index) => {
    const next = regions[index + 1];
    if (!record.ok) {
      const gap = record.declared ?? BEATS_PER_BAR;
      const reason = record.reason === "missing-duration" ? "missing-duration" : "unreadable";
      blocks.push({ beat: cursor, reason });
      barSpans.push({ number: index + 1, start: cursor, end: cursor + gap, beats: gap });
      cursor += gap;
      blocks.push({ beat: cursor, reason });
      return;
    }
    const start = cursor;
    const end = start + record.beats;
    const reason = next ? boundaryReason(record, next) : null;
    if (reason) blocks.push({ beat: end, reason });
    barSpans.push({ number: index + 1, start, end, beats: record.beats });
    bars.push({
      number: index + 1,
      start,
      end,
      beats: record.beats,
      meter: record.meter,
      endingRegion: record.endingRegion,
      navigation: record.meta.navigation,
      coda: record.meta.coda,
      chords: record.chords.map((chord) => ({
        ...chord,
        intervalFromTonic: chord.intervalFromTonic ?? 0,
      })),
    });
    cursor = end;
  });
  const events = bars.flatMap((bar, barIndex) => {
    let beat = bar.start;
    return bar.chords.map((chord) => {
      const event = { ...chord, beat, end: beat + chord.durationBeats, barIndex };
      beat = event.end;
      return event;
    });
  });
  return { bars, barSpans, blocks, events, beats: cursor };
}

function sourceBarNumber(bar, fallback) {
  const value = bar?.number ?? bar?.barNumber;
  return Number.isFinite(value) ? value : fallback;
}

export function locateInChart(chart, beat) {
  const bars = chart?.barSpans?.length ? chart.barSpans : (chart?.bars ?? []);
  if (!bars.length) return { bar: 1, beat: 1, beatOffset: 0 };
  if (beat < bars[0].start - EPS) {
    const length = bars[0].beats || BEATS_PER_BAR;
    const barIndex = Math.floor((beat - bars[0].start) / length);
    const start = bars[0].start + barIndex * length;
    const beatOffset = roundBeat(beat - start);
    return { bar: sourceBarNumber(bars[0], 1) + barIndex, beat: roundBeat(beatOffset + 1), beatOffset };
  }
  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index];
    if (beat < bar.end - EPS) {
      const beatOffset = roundBeat(beat - bar.start);
      return { bar: sourceBarNumber(bar, index + 1), beat: roundBeat(beatOffset + 1), beatOffset };
    }
  }
  const last = bars.at(-1);
  const extra = roundBeat(beat - last.end);
  const lastNumber = sourceBarNumber(last, bars.length);
  if (extra <= EPS) {
    const beatOffset = roundBeat(beat - last.start);
    return { bar: lastNumber, beat: roundBeat(beatOffset + 1), beatOffset };
  }
  return { bar: lastNumber + 1, beat: roundBeat(extra + 1), beatOffset: extra };
}

/** Same meter inheritance as a compiled tune: form meter, then each bar's own meter. */
function compileBarRecords(source, meterValue = null) {
  const tuneMeter = readMeter(meterValue ?? null);
  const tuneQuarters = meterQuarterBeats(tuneMeter);
  let inherited = tuneQuarters;
  let inheritedMeter = tuneQuarters != null ? tuneMeter.text : null;
  const records = [];
  for (const bar of source ?? []) {
    const record = readBarRecord(bar, inherited, inheritedMeter);
    if (record.meter) {
      const quarters = meterQuarterBeats(readMeter(record.meter));
      if (quarters != null) {
        inherited = quarters;
        inheritedMeter = record.meter;
      }
    }
    records.push(record);
  }
  return records;
}

function chartFromPracticeForm(form) {
  if (form?.chart?.events) return form.chart;
  return buildChart(compileBarRecords(form?.bars ?? [], form?.meter ?? form?.timeSignature ?? null));
}

function boundaryInside(chart, start, end) {
  return chart.blocks.find((block) => start < block.beat - EPS && end > block.beat + EPS) ?? null;
}

/**
 * Turn one compiled tune into a bar-addressed chart.
 * A tune meter of 3/4, or a 3/4 bar, stays three quarters and does not discard the other bars.
 * Does not invent roots, quality aliases, repeat expansions, or bar splits.
 */
export function normalizeCompiledTune(tune) {
  if (!tune || typeof tune !== "object") return skip(tune, "unreadable", "tune is not an object");
  const source = tuneBarSource(tune);
  if (!source.length) return skip(tune, "empty-chart", "no bars");
  const records = compileBarRecords(source, tune.meter ?? tune.timeSignature ?? null);
  const timed = records.filter((record) => record.ok);
  if (!timed.length) {
    const reason = records.some((record) => record.reason === "missing-duration") ? "missing-duration" : "unreadable";
    return skip(tune, reason, "no timed bars");
  }
  const chart = buildChart(records);
  const meters = [...new Set(chart.bars.map((bar) => bar.meter).filter(Boolean))];
  return {
    ok: true,
    id: tune.id == null ? "(missing id)" : String(tune.id),
    title: tune.title == null ? "" : String(tune.title),
    meter: meters.length ? meters.join(", ") : null,
    otherMeterBars: chart.bars.filter((bar) => Math.abs(bar.beats - BEATS_PER_BAR) > 1e-4).length,
    form: {
      id: tune.id == null ? "compiled" : String(tune.id),
      bars: chart.bars.map((bar) => ({ chords: bar.chords })),
      chart,
    },
  };
}

export function soundingSpans(variant) {
  const pickupBeats = variant?.pickupBeats ?? 0;
  let beat = -pickupBeats;
  const spans = [];
  for (const element of variant?.elements ?? []) {
    const beats = element?.beats ?? 0;
    if (element?.type === "note") spans.push({ start: beat, end: beat + beats });
    beat += beats;
  }
  return spans;
}

function variantProblem(variant) {
  if (!variant?.pattern?.length) return "missing-pattern";
  for (const item of variant.pattern) {
    if (!Number.isFinite(item?.root) || typeof item?.family !== "string" || !item.family) return "invalid-pattern";
    if (!Number.isFinite(item.beats) || item.beats <= 0) return "invalid-pattern";
    if (item.qualities != null && !Array.isArray(item.qualities)) return "invalid-pattern";
  }
  if (!Number.isFinite(variant.pickupBeats ?? 0) || (variant.pickupBeats ?? 0) < 0) return "invalid-pattern";
  if (variantSoundEnd(variant) <= EPS) return "empty-phrase";
  return null;
}

function familyOf(quality) {
  return typeof quality === "string" && quality ? chordFamily(quality) : "";
}

/** Stricter than practice-catalog family matching: alterations need an allowlist entry. */
export function qualityDecision(expected, quality) {
  if (expected.qualities?.includes(quality)) return { ok: true };
  if (!isSupportedQuality(quality)) return { ok: false, reason: "unsupported-quality" };
  if (isExplicitlyAlteredQuality(quality)) return { ok: false, reason: "altered-quality" };
  if (expected.qualities) return { ok: false, reason: "quality-clash" };
  if (familyOf(quality) === expected.family) return { ok: true };
  return { ok: false, reason: "quality-clash" };
}

function chordDecision(expected, actual, anchor) {
  if (!actual) return { ok: false, reason: "insufficient-duration" };
  if (actual.missingRoot || !Number.isFinite(actual.intervalFromTonic)) return { ok: false, reason: "missing-root" };
  if (pc(actual.intervalFromTonic) !== pc(anchor + expected.root)) return { ok: false, reason: "root-clash" };
  return qualityDecision(expected, actual.quality);
}

/** Same root and the same written quality: one held chord, not a new entrance. */
function sameHeldChord(previous, event) {
  if (!previous || previous.missingRoot || event.missingRoot) return false;
  if (previous.quality !== event.quality || (previous.suffix ?? null) !== (event.suffix ?? null)) return false;
  if ((previous.slashIntervalFromTonic ?? null) !== (event.slashIntervalFromTonic ?? null)) return false;
  return pc(previous.intervalFromTonic) === pc(event.intervalFromTonic);
}

function chordCovering(timeline, beat, startIndex = 0) {
  let index = startIndex;
  while (index < timeline.length && timeline[index].end <= beat + EPS) index += 1;
  const actual = index < timeline.length && timeline[index].beat <= beat + EPS ? timeline[index] : null;
  return { actual, index };
}

function distinctChords(chords) {
  const unique = [];
  for (const chord of chords) {
    const root = Number.isFinite(chord.intervalFromTonic) ? pc(chord.intervalFromTonic) : null;
    const slash = chord.slashIntervalFromTonic ?? null;
    if (!unique.some((item) => item.root === root && item.quality === chord.quality && item.suffix === chord.suffix && item.slash === slash)) {
      unique.push({
        root,
        quality: chord.quality,
        suffix: chord.suffix,
        slash,
        intervalFromTonic: chord.intervalFromTonic,
        slashIntervalFromTonic: chord.slashIntervalFromTonic,
        missingRoot: chord.missingRoot,
      });
    }
  }
  return unique;
}

function chordsTouching(timeline, start, end) {
  return timeline.filter((event) => event.beat < end - EPS && event.end > start + EPS);
}

function patternSlot(pattern, position, needed) {
  let cursor = 0;
  for (const expected of pattern) {
    const coveredUntil = Math.min(cursor + expected.beats, needed);
    if (position < coveredUntil - EPS) return expected;
    cursor += expected.beats;
    if (cursor >= needed - EPS) return null;
  }
  return null;
}

function holdingNote(spans, position) {
  return spans.find((span) => span.start < position - EPS && span.end > position + EPS) ?? null;
}

function placementFrom(chart, variant, event, anchor) {
  const entrance = locateInChart(chart, event.beat);
  const points = soundingSpans(variant);
  const landingRel = points.length ? points[points.length - 1].start : 0;
  const releaseRel = points.length ? points[points.length - 1].end : 0;
  const landing = locateInChart(chart, event.beat + landingRel);
  const release = locateInChart(chart, event.beat + releaseRel);
  return {
    bar: entrance.bar,
    beatOffset: entrance.beatOffset,
    entranceBeat: entrance.beat,
    landingBar: landing.bar,
    landingBeat: landing.beat,
    landingBeatOffset: landing.beatOffset,
    releaseBar: release.bar,
    releaseBeat: release.beat,
    releaseBeatOffset: release.beatOffset,
    anchorInterval: anchor,
    pickupBeats: variant.pickupBeats ?? 0,
    variantId: variant.id ?? "original",
  };
}

function rejectionAt(chart, reason, event, anchorBeat, detail, extra = {}) {
  const entrance = locateInChart(chart, event.beat);
  const at = locateInChart(chart, event.beat + anchorBeat);
  return {
    reason,
    bar: entrance.bar,
    beat: entrance.beat,
    beatOffset: entrance.beatOffset,
    atBar: at.bar,
    atBeat: at.beat,
    detail,
    ...extra,
  };
}

/** One window from the first sounding pickup note through the last, so a change between notes counts. */
function inspectPickups(timeline, entranceEvent, spans) {
  const pickups = spans.filter((span) => span.start < -EPS);
  if (!pickups.length) return null;
  const entranceBeat = entranceEvent.beat;
  const start = Math.min(...pickups.map((span) => span.start));
  const lastEnd = Math.max(...pickups.map((span) => span.end));
  const preEnd = Math.min(lastEnd, 0);
  if (!(preEnd > start + EPS)) return null;
  const chords = distinctChords(chordsTouching(timeline, entranceBeat + start, entranceBeat + preEnd));
  if (chords.length > 1) {
    return {
      reason: "pickup-across-change",
      at: start,
      detail: chords.map((chord) => chord.quality || "missing").join(" → "),
    };
  }
  if (pickups.some((span) => span.end > EPS) && chords.length === 1) {
    const actual = chords[0];
    if (!sameHeldChord(actual, entranceEvent)) {
      return {
        reason: "pickup-held-across-change",
        at: start,
        detail: `${actual.quality || "missing"} → ${entranceEvent.quality || "missing"}`,
      };
    }
  }
  return null;
}

function separatedByBlock(chart, previous, event) {
  if (!previous) return false;
  return chart.blocks.some((block) => previous.beat < block.beat - EPS && block.beat <= event.beat + EPS);
}

/**
 * Audit one variant against a chart or a practice form.
 * Landing bars use each bar's real start, including meters other than 4/4.
 */
export function auditVariant(form, variant) {
  const problem = variantProblem(variant);
  if (problem) return { matches: [], rejections: [{ reason: problem, bar: null, beat: null, detail: problem }] };
  const chart = chartFromPracticeForm(form);
  const timeline = chart.events;
  const needed = variantSoundEnd(variant);
  const spans = soundingSpans(variant);
  const pickupBeats = variant.pickupBeats ?? 0;
  const matches = [];
  const rejections = [];
  let lastEnd = -Infinity;

  for (const [index, event] of timeline.entries()) {
    const first = variant.pattern[0];
    const previous = timeline[index - 1];
    if (variant.pattern.length === 1 && sameHeldChord(previous, event) && !separatedByBlock(chart, previous, event)) continue;
    if (event.beat - pickupBeats < lastEnd - EPS) continue;
    const anchor = event.intervalFromTonic - first.root;
    const crossed = boundaryInside(chart, event.beat - pickupBeats, event.beat + needed);
    if (crossed) {
      rejections.push(rejectionAt(chart, crossed.reason, event, 0, crossed.reason));
      continue;
    }
    const pickupHit = inspectPickups(timeline, event, spans);
    if (pickupHit) {
      rejections.push(rejectionAt(chart, pickupHit.reason, event, Math.max(pickupHit.at, 0), pickupHit.detail));
      continue;
    }

    let position = 0;
    let timelineIndex = index;
    let failed = null;
    for (const expected of variant.pattern) {
      const end = Math.min(position + expected.beats, needed);
      for (let cursor = position; cursor < end - EPS;) {
        const covered = chordCovering(timeline, event.beat + cursor, timelineIndex);
        timelineIndex = covered.index;
        const slot = patternSlot(variant.pattern, cursor, needed);
        if (!slot) {
          failed = rejectionAt(chart, "insufficient-duration", event, cursor, `pattern ends before ${roundBeat(needed)} sounding beats`);
          break;
        }
        const decision = writtenDecision(slot, covered.actual, anchor);
        if (!decision.ok) {
          const structural = decision.reason === "suffix-clash" || decision.reason === "slash-bass" || decision.reason === "insufficient-duration";
          const held = !structural && holdingNote(spans, cursor);
          const reason = held ? "held-across-change" : decision.reason;
          const quality = covered.actual?.quality || covered.actual?.suffix || "none";
          const detail = decision.detail
            ?? (decision.reason === "insufficient-duration"
              ? `no chord at ${roundBeat(cursor)} beats after the entrance`
              : `${quality} at ${roundBeat(cursor)} beats, wanted ${slot.family}`);
          failed = rejectionAt(chart, reason, event, cursor, detail, { quality });
          break;
        }
        const next = Math.min(end, covered.actual.end - event.beat);
        if (next <= cursor + EPS) {
          failed = rejectionAt(chart, "insufficient-duration", event, cursor, "chord duration did not advance");
          break;
        }
        cursor = next;
      }
      if (failed) break;
      position += expected.beats;
      if (position >= needed - EPS) break;
    }
    if (!failed && position < needed - EPS) {
      failed = rejectionAt(chart, "insufficient-duration", event, position, `pattern covers ${roundBeat(position)} of ${roundBeat(needed)} sounding beats`);
    }
    if (failed) {
      rejections.push(failed);
      continue;
    }
    const lastSound = spans.at(-1);
    const landingAt = lastSound ? event.beat + lastSound.start : NaN;
    const releaseAt = lastSound ? event.beat + lastSound.end : NaN;
    if (!lastSound || !Number.isFinite(landingAt) || !Number.isFinite(releaseAt) || landingAt >= chart.beats - EPS || releaseAt > chart.beats + EPS) {
      rejections.push(rejectionAt(chart, "insufficient-duration", event, Math.max(lastSound?.start ?? 0, 0), "release beyond the chart"));
      continue;
    }
    matches.push(placementFrom(chart, variant, event, anchor));
    lastEnd = event.beat + needed;
  }
  return { matches, rejections };
}

function exampleOrder(a, b) {
  return String(a.title).localeCompare(String(b.title)) || a.bar - b.bar || a.beatOffset - b.beatOffset;
}

function keepExample(examples, spot, limit) {
  if (limit == null) {
    examples.push(spot);
    return;
  }
  if (limit <= 0) return;
  if (examples.length < limit) {
    examples.push(spot);
    examples.sort(exampleOrder);
    return;
  }
  if (exampleOrder(spot, examples[examples.length - 1]) >= 0) return;
  examples[examples.length - 1] = spot;
  examples.sort(exampleOrder);
}

function addRejection(counts, examples, rejection, tune, limit) {
  const reason = rejection.reason;
  counts[reason] = (counts[reason] ?? 0) + 1;
  const kept = examples.reduce((sum, item) => sum + (item.reason === reason ? 1 : 0), 0);
  if (kept >= limit) return;
  examples.push({
    reason,
    tuneId: tune.id,
    title: tune.title,
    bar: rejection.bar,
    beat: rejection.beat,
    atBar: rejection.atBar ?? null,
    atBeat: rejection.atBeat ?? null,
    detail: rejection.detail ?? "",
    quality: rejection.quality ?? null,
  });
}

function normalizeDefinition(definition, sourceKind) {
  const variants = definition.variants?.length
    ? definition.variants
    : (definition.pattern && definition.elements
      ? [{
        id: definition.variantId ?? "original",
        label: definition.label ?? "Original",
        pattern: definition.pattern,
        elements: definition.elements,
        pickupBeats: definition.pickupBeats ?? 0,
      }]
      : []);
  return {
    lickId: definition.lickId,
    id: definition.id,
    label: definition.label ?? definition.id,
    description: definition.description ?? "",
    sourceKind: definition.sourceKind ?? sourceKind,
    variants,
  };
}

function definitionsFromEntries(entries, sourceKind) {
  const definitions = [];
  const licks = [];
  for (const entry of entries ?? []) {
    const lick = entry?.lick;
    if (!lick?.id) continue;
    licks.push({ lickId: lick.id, name: lick.name ?? lick.id, origins: [sourceKind], lick });
    if (typeof entry.practiceDefinitions !== "function") continue;
    const produced = entry.practiceDefinitions(lick) ?? [];
    for (const definition of produced) {
      definitions.push(normalizeDefinition({
        ...definition,
        lickId: definition.lickId ?? lick.id,
        sourceKind,
      }, sourceKind));
    }
  }
  return { definitions, licks };
}

/**
 * Workbook and extended definitions from the live builders, plus custom and classic entries.
 * Classic entries are optional so this can run before that module exists.
 */
export function collectPracticeDefinitions({
  licks = [],
  fragments = {},
  customEntries = [],
  classicEntries = [],
  library = true,
} = {}) {
  const libraryRefs = licks
    .filter((lick) => lick?.id)
    .map((lick) => ({ lickId: lick.id, name: lick.name ?? lick.id, origins: ["library"], lick }));
  const custom = definitionsFromEntries(customEntries, "custom");
  const classic = definitionsFromEntries(classicEntries, "classic");
  const built = library
    ? [
      ...workbookApplicationDefinitions(licks, fragments, { provenance: true })
        .map((definition) => normalizeDefinition(definition, definition.sourceKind ?? "workbook")),
      ...extendedApplicationDefinitions(licks, fragments, { provenance: true })
        .map((definition) => normalizeDefinition(definition, definition.sourceKind ?? "extended")),
    ]
    : [];
  const definitions = [
    ...built,
    ...custom.definitions,
    ...classic.definitions,
  ];
  const byId = new Map();
  for (const ref of [...libraryRefs, ...custom.licks, ...classic.licks]) {
    const prev = byId.get(ref.lickId);
    if (!prev) {
      byId.set(ref.lickId, { ...ref, origins: [...ref.origins] });
      continue;
    }
    prev.name = prev.name || ref.name;
    prev.lick = prev.lick ?? ref.lick;
    for (const origin of ref.origins) {
      if (!prev.origins.includes(origin)) prev.origins.push(origin);
    }
  }
  for (const definition of definitions) {
    if (!definition.lickId || byId.has(definition.lickId)) continue;
    byId.set(definition.lickId, { lickId: definition.lickId, name: definition.lickId, origins: [definition.sourceKind], lick: null });
  }
  return { definitions, licks: [...byId.values()] };
}

function harmonyLabel(describeHarmony, definition, variant, lick) {
  if (!describeHarmony) return { harmony: null, harmonyError: null };
  try {
    const described = describeHarmony({ definition, variant, lick });
    return {
      harmony: described ? {
        compact: described.compact ?? "",
        spoken: described.spoken ?? "",
        top: described.top ?? "",
        bottom: described.bottom ?? "",
      } : null,
      harmonyError: null,
    };
  } catch (error) {
    return { harmony: null, harmonyError: error?.message ?? String(error) };
  }
}

/**
 * Coverage of every supplied lick. Unmatched licks and variants stay in the report.
 * @param {object} input
 * @param {object[]} input.tunes compiled tunes, or the COMPILED_TUNES array
 * @param {object[]} input.definitions practice definitions with lickId and variants
 * @param {object[]} [input.licks] lick refs `{ lickId, name, origins, lick }`
 * @param {function} [input.describeHarmony] application-harmony labeler
 * @param {number} [input.exampleLimit] rejection examples, and the match cap when matchLimit is omitted
 * @param {number|null} [input.matchLimit] placements to keep; null keeps every placement
 */
export function createCoverageReport({
  tunes = [],
  definitions = [],
  licks = [],
  describeHarmony = null,
  exampleLimit = 2,
  matchLimit,
} = {}) {
  const placementCap = matchLimit === undefined ? exampleLimit : matchLimit;
  const prepared = [];
  const skippedTunes = [];
  let otherMeterBars = 0;
  for (const tune of tunes) {
    let record;
    try {
      record = normalizeCompiledTune(tune);
    } catch (error) {
      record = skip(tune, "unreadable", error?.message ?? String(error));
    }
    if (!record.ok) skippedTunes.push({ id: record.id, title: record.title, reason: record.reason, detail: record.detail, meter: record.meter });
    else {
      otherMeterBars += record.otherMeterBars ?? 0;
      prepared.push(record);
    }
  }
  prepared.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  skippedTunes.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

  const lickRefs = new Map(licks.map((lick) => [lick.lickId, lick]));
  for (const definition of definitions) {
    if (definition?.lickId && !lickRefs.has(definition.lickId)) {
      lickRefs.set(definition.lickId, { lickId: definition.lickId, name: definition.lickId, origins: [definition.sourceKind ?? "provided"], lick: null });
    }
  }

  const variantsByLick = new Map();
  for (const definition of definitions) {
    if (!definition?.lickId) continue;
    const list = variantsByLick.get(definition.lickId) ?? [];
    const variantList = definition.variants?.length ? definition.variants : [null];
    variantList.forEach((variant, index) => {
      list.push({ definition, variant, index });
    });
    variantsByLick.set(definition.lickId, list);
  }

  const lickReports = [];
  for (const ref of lickRefs.values()) {
    const items = variantsByLick.get(ref.lickId) ?? [];
    const variants = items.map(({ definition, variant }) => {
      const problem = variant ? variantProblem(variant) : "missing-variant";
      const labeled = harmonyLabel(describeHarmony, definition, variant ?? { pattern: [] }, ref.lick ?? null);
      if (problem) {
        return {
          definitionId: definition?.id ?? null,
          variantId: variant?.id ?? null,
          label: variant?.label ?? definition?.label ?? "",
          sourceKind: definition?.sourceKind ?? "provided",
          status: "unmatched",
          reason: problem,
          tuneCount: 0,
          spotCount: 0,
          matches: [],
          rejectionCounts: { [problem]: 1 },
          rejectionExamples: [],
          ...labeled,
        };
      }
      const matches = [];
      const rejectionCounts = {};
      const rejectionExamples = [];
      const seenTunes = new Set();
      let spotCount = 0;
      for (const tune of prepared) {
        const audit = auditVariant(tune.form, variant);
        for (const spot of audit.matches) {
          spotCount += 1;
          seenTunes.add(tune.id);
          keepExample(matches, { tuneId: tune.id, title: tune.title, ...spot }, placementCap);
        }
        for (const rejection of audit.rejections) addRejection(rejectionCounts, rejectionExamples, rejection, tune, exampleLimit);
      }
      if (placementCap == null) matches.sort(exampleOrder);
      const status = spotCount ? "matched" : "unmatched";
      return {
        definitionId: definition.id,
        variantId: variant.id ?? "original",
        label: variant.label ?? definition.label ?? variant.id ?? "",
        sourceKind: definition.sourceKind ?? "provided",
        status,
        reason: status === "unmatched" ? (prepared.length ? "no-placement" : "no-scannable-tunes") : null,
        tuneCount: seenTunes.size,
        spotCount,
        matches,
        rejectionCounts,
        rejectionExamples,
        ...labeled,
      };
    });
    const matchedVariantCount = variants.filter((item) => item.status === "matched").length;
    const origins = [...(ref.origins ?? [])];
    for (const variant of variants) {
      if (variant.sourceKind && !origins.includes(variant.sourceKind)) origins.push(variant.sourceKind);
    }
    lickReports.push({
      lickId: ref.lickId,
      name: ref.name ?? ref.lickId,
      origins,
      status: matchedVariantCount ? "matched" : "unmatched",
      reason: variants.length ? null : "no-definitions",
      variantCount: variants.length,
      matchedVariantCount,
      spotCount: variants.reduce((sum, item) => sum + item.spotCount, 0),
      variants,
    });
  }
  lickReports.sort((a, b) => a.lickId.localeCompare(b.lickId));

  const variantCount = lickReports.reduce((sum, lick) => sum + lick.variantCount, 0);
  const matchedVariantCount = lickReports.reduce((sum, lick) => sum + lick.matchedVariantCount, 0);
  return {
    rules: COVERAGE_RULES,
    tuneCount: tunes.length,
    scannableTuneCount: prepared.length,
    otherMeterBars,
    skippedTuneCount: skippedTunes.length,
    skippedTunes,
    lickCount: lickReports.length,
    matchedLickCount: lickReports.filter((lick) => lick.status === "matched").length,
    unmatchedLickCount: lickReports.filter((lick) => lick.status === "unmatched").length,
    variantCount,
    matchedVariantCount,
    unmatchedVariantCount: variantCount - matchedVariantCount,
    spotCount: lickReports.reduce((sum, lick) => sum + lick.spotCount, 0),
    exampleLimit,
    matchLimit: placementCap ?? null,
    licks: lickReports,
  };
}

export async function matchCatalog(input = {}) {
  let describeHarmony = input.describeHarmony ?? null;
  if (input.harmony !== false && !describeHarmony) {
    const mod = await import("../js/application-harmony.js");
    describeHarmony = mod.describeApplicationHarmony;
  }
  return createCoverageReport({ ...input, describeHarmony });
}

function beatText(bar, beat) {
  if (bar == null || beat == null) return "unplaced";
  return `bar ${bar} beat ${beat}`;
}

function countText(counts) {
  const parts = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return parts.map(([reason, count]) => `${reason} ×${count}`).join(", ");
}

/**
 * Human-readable coverage. Every lick is listed. Unmatched variants stay visible.
 * @param {object} report
 * @param {{ placementLimit?: number }} [options]
 */
export function formatCoverageReport(report, { placementLimit = 3 } = {}) {
  const lines = [];
  lines.push("Catalog coverage");
  lines.push(`Tunes: ${report.tuneCount} supplied, ${report.scannableTuneCount} scanned, ${report.skippedTuneCount} skipped, ${report.otherMeterBars ?? 0} bars not four quarters`);
  lines.push(`Licks: ${report.lickCount}, matched ${report.matchedLickCount}, unmatched ${report.unmatchedLickCount}`);
  lines.push(`Variants: ${report.variantCount}, matched ${report.matchedVariantCount}, unmatched ${report.unmatchedVariantCount}`);
  lines.push(`Spots: ${report.spotCount}`);
  if (!report.scannableTuneCount) lines.push("No scannable 4/4 tunes. Nothing was given a fallback placement.");
  if (report.skippedTunes.length) {
    lines.push("");
    lines.push("Skipped tunes");
    for (const tune of report.skippedTunes) {
      lines.push(`- ${tune.title || tune.id} (${tune.id}): ${tune.reason}${tune.detail ? ` (${tune.detail})` : ""}`);
    }
  }
  lines.push("");
  lines.push("Licks");
  for (const lick of report.licks) {
    const kind = lick.origins?.length ? lick.origins.join(", ") : "lick";
    if (!lick.variantCount) lines.push(`- ${lick.lickId} — unmatched (${lick.reason ?? "no-definitions"}) [${kind}]`);
    else lines.push(`- ${lick.lickId}: ${lick.matchedVariantCount}/${lick.variantCount} variants, ${lick.spotCount} spots [${kind}]`);
  }
  const unmatched = report.licks.flatMap((lick) => lick.variants.filter((variant) => variant.status === "unmatched").map((variant) => ({ lick, variant })));
  lines.push("");
  lines.push("Unmatched variants");
  if (!unmatched.length) lines.push("- none");
  for (const { lick, variant } of unmatched) {
    const label = variant.harmony?.compact ? ` (${variant.harmony.compact})` : "";
    lines.push(`- ${lick.lickId} · ${variant.label || variant.definitionId} · ${variant.variantId}${label} — unmatched`);
    const counts = countText(variant.rejectionCounts ?? {});
    if (counts) lines.push(`  ${counts}`);
    for (const example of variant.rejectionExamples ?? []) {
      lines.push(`  ${example.title || example.tuneId} ${beatText(example.bar, example.beat)}: ${example.reason}${example.detail ? ` (${example.detail})` : ""}`);
    }
  }
  lines.push("");
  lines.push("Placements");
  const matched = report.licks.flatMap((lick) => lick.variants.filter((variant) => variant.status === "matched").map((variant) => ({ lick, variant })));
  if (!matched.length) lines.push("- none");
  for (const { lick, variant } of matched) {
    const label = variant.harmony?.compact ? ` (${variant.harmony.compact})` : "";
    lines.push(`- ${lick.lickId} · ${variant.label || variant.definitionId} · ${variant.variantId}${label} — ${variant.spotCount} spots in ${variant.tuneCount} tunes`);
    const shown = placementLimit == null ? variant.matches : variant.matches.slice(0, placementLimit);
    for (const spot of shown) {
      lines.push(`  ${spot.title || spot.tuneId}: entrance ${beatText(spot.bar, spot.entranceBeat)}, landing ${beatText(spot.landingBar, spot.landingBeat)}`);
    }
    if (variant.spotCount > shown.length) {
      lines.push(`  … ${variant.spotCount - shown.length} more`);
    }
  }
  return lines.join("\n");
}
