/** Horn exercises: chord symbols answered with their structural chord tones. */
import { qualityForIrealSuffix } from "./ireal-suffixes.js";

export const CHORD_QUALITIES = [
  { id: 'major7', title: 'Major 7', suffix: 'maj7', intervals: [0, 4, 7, 11] },
  { id: 'dominant7', title: 'Dominant 7', suffix: '7', intervals: [0, 4, 7, 10] },
  { id: 'minor7', title: 'Minor 7', suffix: 'm7', intervals: [0, 3, 7, 10] },
  { id: 'halfdim7', title: 'Half-diminished', suffix: 'm7♭5', intervals: [0, 3, 6, 10] },
];
const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Unlisted iReal suffixes, taught as the four structural tones of the nearest quality. */
const SIMPLIFIED_SUFFIX_QUALITY = {
  h: 'halfdim7',
  h9: 'halfdim7',
  o: 'diminished7',
  'o^7': 'diminishedmaj7',
  '-^': 'minormaj7',
  '-^9': 'minormaj7',
  '-69': 'minor6',
  '-#5': 'minors5',
  '-9': 'minor7',
  '69': 'major6',
  '^7#11': 'major7',
  '^9': 'major7',
  '^': 'major7',
  '^9#11': 'major7',
  '^13': 'major7',
  '^7#5': 'major7s5',
  add9: 'major',
  '2': 'major',
  '9sus': 'dominant7sus',
  '13sus': 'dominant7sus',
  sus: 'dominant7sus',
  '7b9sus': 'dominant7sus',
  '7b13sus': 'dominant7sus',
  '7susadd3': 'dominant7sus',
  '+': 'dominant7s5',
  '13': 'dominant7',
  '7#9#5': 'dominant7s5',
  '7b5': 'dominant7s11',
  '13b9': 'dominant7',
  '9#11': 'dominant7s11',
  '13#11': 'dominant7s11',
  '7b9#5': 'dominant7s5',
  '7b9b5': 'dominant7s11',
  '7b9b13': 'dominant7s5',
  '9#5': 'dominant7s5',
  '7b9#11': 'dominant7s11',
  '9b5': 'dominant7s11',
  '7#9b5': 'dominant7s11',
  '7#9#11': 'dominant7s11',
  '7b9#9': 'dominant7',
  '13#9': 'dominant7',
};

export function transposeToneKey(key, interval) {
  const pc = KEYS.indexOf(({ 'F#': 'Gb', 'C#': 'Db' })[key] ?? key);
  if (pc < 0) throw new Error(`Unknown chord-tone key: ${key}`);
  return KEYS[((pc + interval) % 12 + 12) % 12];
}
export function chordToneIntervals(quality) {
  if (quality === 'minor7b5' || quality === 'halfdim7') return [0, 3, 6, 10];
  if (quality === 'diminishedmaj7') return [0, 3, 6, 11];
  if (quality.startsWith('diminished')) return [0, 3, 6, 9];
  if (quality === 'minormaj7') return [0, 3, 7, 11];
  if (quality === 'minor6') return [0, 3, 7, 9];
  if (quality === 'minorb6') return [0, 3, 7, 8];
  if (quality === 'minors5') return [0, 3, 8, 12];
  if (quality === 'minor') return [0, 3, 7, 12];
  if (quality.startsWith('minor')) return [0, 3, 7, 10];
  if (quality === 'major6') return [0, 4, 7, 9];
  if (quality === 'major') return [0, 4, 7, 12];
  if (quality === 'major7b5') return [0, 4, 6, 11];
  if (quality === 'major7s5') return [0, 4, 8, 11];
  if (quality.startsWith('major')) return [0, 4, 7, 11];
  if (quality === 'dominant7sus') return [0, 5, 7, 10];
  if (quality === 'dominant7s5') return [0, 4, 8, 10];
  if (quality === 'dominant7s11') return [0, 4, 6, 10];
  if (quality === 'dominant7b13') return [0, 4, 8, 10];
  if (quality === 'dominant7alt') return [0, 4, 8, 10];
  if (quality.startsWith('dominant')) return [0, 4, 7, 10];
  throw new Error(`Unsupported chord-tone quality: ${quality}`);
}

function simplifiedSuffixQuality(suffix) {
  if (typeof suffix !== 'string') return null;
  if (Object.hasOwn(SIMPLIFIED_SUFFIX_QUALITY, suffix)) return SIMPLIFIED_SUFFIX_QUALITY[suffix];
  if (!suffix) return null;
  if (suffix.includes('sus')) return 'dominant7sus';
  if (suffix.startsWith('h')) return 'halfdim7';
  if (suffix.startsWith('o^')) return 'diminishedmaj7';
  if (suffix.startsWith('o') || suffix.includes('dim')) return 'diminished7';
  if (suffix.startsWith('-^')) return 'minormaj7';
  if (suffix.startsWith('-6')) return 'minor6';
  if (suffix.startsWith('-#5')) return 'minors5';
  if (suffix.startsWith('-')) return 'minor7';
  if (suffix.includes('#5') || suffix.includes('+')) {
    return suffix.startsWith('^') || suffix.includes('maj') ? 'major7s5' : 'dominant7s5';
  }
  if (suffix.includes('b5') || suffix.includes('#11')) {
    return suffix.startsWith('^') || suffix.includes('maj') ? 'major7b5' : 'dominant7s11';
  }
  if (suffix.startsWith('^')) return 'major7';
  if (suffix === '69' || suffix.startsWith('6')) return 'major6';
  if (suffix === 'add9' || suffix === '2') return 'major';
  const known = qualityForIrealSuffix(suffix);
  if (known) {
    try {
      chordToneIntervals(known);
      return known;
    } catch { /* Not a horn-exercise quality. */ }
  }
  if (/^(7|9|13)/.test(suffix)) return 'dominant7';
  return null;
}

/** Quality played in a chord-tone exercise. N.C. is skipped. Known live qualities stay put. */
export function chordToneQualityFor(chord) {
  if (!chord || chord.nc || chord.quality === 'nc') return null;
  if (typeof chord.quality === 'string' && chord.quality) {
    try {
      chordToneIntervals(chord.quality);
      return chord.quality;
    } catch { /* Fall through to the written suffix. */ }
  }
  return simplifiedSuffixQuality(chord.suffix);
}

function chordsOf(bar) {
  if (Array.isArray(bar)) return bar;
  if (bar && typeof bar === 'object' && Array.isArray(bar.chords)) return bar.chords;
  return null;
}

function toneKeyQuality(quality) {
  return quality.startsWith('minor') || quality === 'halfdim7' ? 'minor' : 'major';
}

/**
 * Chord-tone lessons for one chart.
 * Legacy charts store each bar as a chord array. Compiled iReal bars are `{ chords }`.
 */
export function buildChartChordToneModule(chart) {
  const licks = [];
  const forms = {};
  const applications = [];
  const parent = { id: `chart-${chart.id}`, name: chart.title, number: null, lessons: [] };
  const timedSpots = [];
  const timedBars = [];
  let playableIndex = 0;
  let gridChordIndex = 0;
  let barNumber = 0;
  function exercise(id, quality, title) {
    const elements = chordToneIntervals(quality).map(interval => ({ type: 'note', interval, beats: 1 }));
    const keyQuality = toneKeyQuality(quality);
    licks.push({ id, name: title, shortName: title, keyQuality, defaultKeyId: 'C', octave: -1, pickupBeats: 0, learnBeats: 4, elements });
    forms[id] = { id, title, shortTitle: title, keyQuality, bars: [{ chords: [{ intervalFromTonic: 0, quality, durationBeats: 4 }] }] };
    applications.push({ id, lickId: id, formId: id, label: title, copyKind: 'learn', cellTonicInterval: 0, phraseStartBar: 1, leadIn: [], resolve: [], spots: [{ bar: 1, anchorInterval: 0, elements }] });
    return id;
  }
  function lesson(id, applicationId, kind, extra = {}) {
    return {
      id, kind, applicationId, title: `${kind === 'learn' ? 'Learn' : 'Master'} ${extra.qualityTitle ?? 'chord tones'}`,
      coverTitle: kind === 'learn' ? 'Learn' : 'Master', summary: 'Play the chord tones in order on your instrument.',
      context: 'Chord tones', defaultKeyId: 'C', chordTones: true, moduleId: parent.id, moduleName: parent.name,
      moduleNumber: parent.number, sleeve: kind === 'learn' ? 'amber' : 'teal', ...extra,
    };
  }
  for (const section of chart.sections ?? []) for (const bar of section.bars ?? []) {
    barNumber += 1;
    const chords = chordsOf(bar);
    if (!chords) continue;
    const rendered = [];
    let beatOffset = 0;
    let unchanged = Array.isArray(bar);
    for (const [position, chord] of chords.entries()) {
      const chordIndex = gridChordIndex;
      gridChordIndex += 1;
      const beats = Number.isFinite(chord?.durationBeats) && chord.durationBeats > 0 ? chord.durationBeats : 4;
      const quality = chordToneQualityFor(chord);
      const silent = Boolean(chord?.nc) || chord?.quality === 'nc';
      if (!quality) {
        unchanged = false;
        if (silent) {
          rendered.push({ ...chord, nc: true, quality: 'nc', durationBeats: beats });
        }
        beatOffset += beats;
        continue;
      }
      if (quality !== chord.quality || beats !== chord.durationBeats) unchanged = false;
      rendered.push(quality === chord.quality && beats === chord.durationBeats
        ? chord
        : { intervalFromTonic: chord.intervalFromTonic ?? 0, quality, durationBeats: beats });
      const applicationId = exercise(`tones-chart-${chart.id}-${playableIndex}`, quality, `${chart.title} · bar ${barNumber}`);
      for (const kind of ['learn', 'master']) parent.lessons.push(lesson(`${applicationId}-${kind}`, applicationId, kind, {
        chartId: chart.id, group: 'chart-tones', chordIndex, chordQuality: quality,
        context: `Bar ${barNumber}${chords.length > 1 ? ` · chord ${position + 1}` : ''}`,
        defaultKeyId: transposeToneKey(chart.key, chord.intervalFromTonic),
        ...(kind === 'master' ? { chartPractice: true, title: 'Practice chord tones', coverTitle: 'Practice' } : {}),
      }));
      timedSpots.push({
        bar: barNumber, beatOffset, anchorInterval: chord.intervalFromTonic,
        elements: chordToneIntervals(quality).map(interval => ({ type: 'note', interval, beats: beats / 4 })),
      });
      beatOffset += beats;
      playableIndex += 1;
    }
    timedBars.push(unchanged ? { chords } : { chords: rendered });
  }
  const timedId = exercise(`tones-chart-${chart.id}-timed`, 'major7', chart.title);
  licks.at(-1).keyQuality = chart.keyQuality;
  forms[timedId] = { id: timedId, title: chart.title, shortTitle: chart.title, keyQuality: chart.keyQuality, bars: timedBars };
  applications.at(-1).spots = timedSpots;
  parent.lessons.push(lesson(`${timedId}-master`, timedId, 'master', {
    chartId: chart.id, group: 'chart-tones', chartTimed: true, defaultKeyId: chart.key,
    title: 'Master the changes', coverTitle: 'Master', context: 'From memory · in time', sleeve: 'oxblood',
  }));
  return { module: parent, licks, forms, applications, lessons: parent.lessons };
}

export function buildChordToneExercises(charts = []) {
  const licks = [], forms = {}, applications = [], lessons = [], chartModules = [];
  const module = {
    id: 'chord-tones', number: 2, name: 'Chord Tones', lickId: 'tones-major7', foundation: true,
    pathSections: CHORD_QUALITIES.map((quality) => ({ id: quality.id, title: quality.title, lessonField: 'chordQuality' })),
    lessons: [],
  };
  function exercise(id, quality, title) {
    const elements = chordToneIntervals(quality).map(interval => ({ type: 'note', interval, beats: 1 }));
    licks.push({ id, name: title, shortName: title, keyQuality: toneKeyQuality(quality), defaultKeyId: 'C', octave: -1, pickupBeats: 0, learnBeats: 4, elements });
    forms[id] = { id, title, shortTitle: title, keyQuality: licks.at(-1).keyQuality, bars: [{ chords: [{ intervalFromTonic: 0, quality, durationBeats: 4 }] }] };
    applications.push({ id, lickId: id, formId: id, label: title, copyKind: 'learn', cellTonicInterval: 0, phraseStartBar: 1, leadIn: [], resolve: [], spots: [{ bar: 1, anchorInterval: 0, elements }] });
    return id;
  }
  function lesson(id, applicationId, kind, parent, extra = {}) {
    return { id, kind, applicationId, title: `${kind === 'learn' ? 'Learn' : 'Master'} ${extra.qualityTitle ?? 'chord tones'}`, coverTitle: kind === 'learn' ? 'Learn' : 'Master', summary: 'Play the chord tones in order on your instrument.', context: 'Chord tones', defaultKeyId: 'C', chordTones: true, moduleId: parent.id, moduleName: parent.name, moduleNumber: parent.number, sleeve: kind === 'learn' ? 'amber' : 'teal', ...extra };
  }
  for (const quality of CHORD_QUALITIES) {
    const applicationId = exercise(`tones-${quality.id}`, quality.id, quality.title);
    for (const kind of ['learn', 'master']) module.lessons.push(lesson(`tones-${quality.id}-${kind}`, applicationId, kind, module, { qualityTitle: quality.title, chordQuality: quality.id, coverTitle: `${kind === 'learn' ? 'Learn' : 'Master'} ${quality.title}` }));
  }
  for (const chart of charts) {
    const built = buildChartChordToneModule(chart);
    chartModules.push(built.module);
    licks.push(...built.licks);
    Object.assign(forms, built.forms);
    applications.push(...built.applications);
    lessons.push(...built.lessons);
  }
  return { module, chartModules, licks, forms, applications, lessons };
}
