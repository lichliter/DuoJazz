/**
 * Relative polychord fractions, chord-tone color degrees, and concrete transposed
 * chart pairings for lick applications.
 */

import {
  chorusChords,
  chordAtBeat,
  displayKey,
  learnChords,
  shownPc,
  spellChordRoot,
  spellingRow,
  wrapPc,
} from "./music.js";
import {
  PRACTICE_CATALOG,
  LICKS,
  formById,
  lickById,
} from "./registry.js";

const pc = wrapPc;

const LICK_SHAPE_BASE = Object.freeze({
  cmar: { offset: 0, suffix: "m" },
  hsr: { offset: 0, suffix: "m" },
  mp: { offset: 0, suffix: "m" },
  ntp: { offset: 0, suffix: "m" },
  "minor-rise-return": { offset: 0, suffix: "m" },
  "lotus-inspired": { offset: 0, suffix: "m" },
  "south-of-the-river": { offset: 0, suffix: "m" },
  1235: { offset: 0, suffix: "maj" },
  br: { offset: 0, suffix: "maj" },
  et: { offset: 0, suffix: "maj" },
  ssr: { offset: 0, suffix: "maj" },
  bb: { offset: 0, suffix: "maj" },
  fe: { offset: 0, suffix: "maj" },
  ae: { offset: 0, suffix: "maj" },
  dct: { offset: 0, suffix: "maj" },
  tisc: { offset: 0, suffix: "△7" },
  lg: { offset: 0, suffix: "Lyd" },
  bo: { offset: 0, suffix: "dom" },
  cbc: { offset: 7, suffix: "dom" },
  jcdp: { offset: 7, suffix: "dim" },
  tdp: { offset: 7, suffix: "dim" },
  dss: { offset: 0, suffix: "dim" },
  ctdc: { offset: 0, suffix: "°" },
  "south-of-the-river-opening": { offset: 0, suffix: "△7" },
  "south-of-the-river-climb-and-landing": { offset: 0, suffix: "△7" },
});

const TIGHT_SUFFIXES = new Set(["", "m", "m7", "m△7", "ø7", "°7", "°△7", "°", "△7", "△♭5"]);

const DEGREE_NAMES_DEFAULT = ["1", "♭2", "2", "♭3", "3", "4", "♯4", "5", "♭6", "6", "♭7", "7"];
const DEGREE_NAMES_DIM = ["1", "♭2", "2", "♭3", "3", "4", "♭5", "5", "♭6", "6", "♭7", "7"];

const COLOR_DEGREES = {
  minor: ["1", "♭9", "9", "♭3", "3", "11", "♯11", "5", "♭13", "13", "♭7", "7"],
  major: ["1", "♭9", "9", "♯9", "3", "4", "♯11", "5", "♯5", "6", "♭7", "7"],
  dominant: ["1", "♭9", "9", "♯9", "3", "11", "♯11", "5", "♭13", "13", "♭7", "7"],
  halfdim: ["1", "♭9", "9", "♭3", "3", "11", "♭5", "5", "♭13", "13", "♭7", "7"],
  dim: ["1", "♭9", "9", "♭3", "3", "11", "♭5", "5", "♭13", "6", "♭7", "7"],
};

const GROUP_ORDER = ["minor", "major", "dominant", "halfdim", "dim", "progression"];

const GROUP_HEADINGS = Object.freeze({
  minor: "Over minor",
  major: "Over major",
  dominant: "Over dominant",
  halfdim: "Over half-diminished",
  dim: "Over diminished",
  progression: "Over progressions",
});

const CONCRETE_SUFFIX = Object.freeze({
  m: "m",
  m7: "m7",
  "m△7": "m△7",
  maj: " maj",
  "△7": "maj7",
  "△♭5": "maj7♭5",
  Lyd: " Lyd",
  dom: "7",
  alt: " alt",
  ø7: "ø7",
  "°7": "°7",
  "°△7": "°△7",
  "°": "°",
  dim: " dim",
});

const JCDP_DOM_DEGREES = { 0: "1", 3: "♯9", 6: "♯11", 9: "13" };
const JCDP_DIM_DEGREES = { 11: "7", 2: "9", 5: "11", 8: "♭13" };

const ROOT_QUALITY_ADAPTED_LICKS = new Set(["mp", "br", "ntp", "dct", "ae", "fe", "bb", "et", "bo"]);

function notePcs(elements = []) {
  return new Set(elements.filter((el) => el.type === "note").map((el) => pc(el.interval)));
}

function firstNoteInterval(elements = []) {
  const first = elements.find((el) => el.type === "note");
  return first ? first.interval : 0;
}

function lastNoteInterval(elements = []) {
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    if (elements[i].type === "note") return elements[i].interval;
  }
  return 0;
}

function formatDegreeTop(degreeLabel, suffix) {
  if (!suffix) return degreeLabel;
  return TIGHT_SUFFIXES.has(suffix) ? `${degreeLabel}${suffix}` : `${degreeLabel} ${suffix}`;
}

function semitoneToDegree(degPc, family) {
  const table = family === "halfdim" || family === "dim" ? DEGREE_NAMES_DIM : DEGREE_NAMES_DEFAULT;
  return table[pc(degPc)];
}

function singleChordBottom(definition, variant, event) {
  const { family, quality } = event;
  const lickId = definition.lickId;
  const defId = definition.id;
  const varId = variant.id;
  if (family === "minor") return quality === "minormaj7" ? "m△7" : "m7";
  if (family === "major") return "maj7";
  if (family === "halfdim") return "ø7";
  if (family === "dim") return "°7";
  if (family !== "dominant") return quality ?? family;

  if (quality === "dominant7sus" || defId === "dominant-sus") return "7sus";
  if (quality === "dominant7b13" || defId.includes("flat-thirteen")) return "7♭13";
  if (quality === "dominant7b9" || defId.includes("flat-nine")) return "7♭9";
  if (["jcdp", "tdp"].includes(lickId) || quality === "dominant7s9") return "7♯9";
  if (
    quality === "dominant7alt"
    || defId.includes("altered")
    || (lickId === "hsr" && defId === "altered-dominant" && varId.includes("flat-seven"))
  ) {
    return (lickId === "hsr" && varId === "original") ? "7♭9" : "7alt";
  }
  if (quality === "dominant7s11" || (defId.includes("lydian") && lickId !== "cmar")) return "7♯11";
  return "7";
}

function singleChordShape(definition, variant, event) {
  const lickId = definition.lickId;
  const defId = definition.id;
  const varId = variant.id;
  const elements = variant.elements ?? [];
  const base = LICK_SHAPE_BASE[lickId] ?? { offset: 0, suffix: "maj" };

  if (lickId === "1235") {
    const pcs = notePcs(elements);
    return { offset: 0, suffix: pcs.has(3) && !pcs.has(4) ? "m" : "maj" };
  }

  if (lickId === "tisc") {
    const pcs = notePcs(elements);
    if (pcs.has(4) && pcs.has(6) && pcs.has(11)) return { offset: 0, suffix: "△♭5" };
    if (pcs.has(4) && pcs.has(7) && pcs.has(11)) return { offset: 0, suffix: "△7" };
    if (pcs.has(4) && pcs.has(7) && pcs.has(10)) return { offset: 0, suffix: "dom" };
    if (pcs.has(3) && pcs.has(7) && pcs.has(10)) return { offset: 0, suffix: "m7" };
    if (pcs.has(3) && pcs.has(6) && pcs.has(10)) return { offset: 0, suffix: "ø7" };
    if (pcs.has(3) && pcs.has(6) && pcs.has(11)) return { offset: 0, suffix: "°△7" };
    if (pcs.has(3) && pcs.has(6) && pcs.has(9)) return { offset: 0, suffix: "°7" };
    return { offset: 0, suffix: "△7" };
  }

  if (lickId === "se" && defId.endsWith("-targets")) {
    const targetPc = pc(lastNoteInterval(elements) - event.root);
    const targetDegree = targetPc === 0 ? "1" : targetPc === 3 ? "♭3" : targetPc === 4 ? "3" : targetPc === 7 ? "5" : semitoneToDegree(targetPc, event.family);
    return {
      offset: targetPc,
      suffix: "",
      explicitTop: `→ ${targetDegree}`,
      explicitDegree: targetDegree,
      isTargetOnly: true,
    };
  }

  if (lickId === "hsr" && defId === "altered-dominant") {
    return { offset: 0, suffix: "alt" };
  }

  if (lickId === "cbc" && ["halfdim", "minor-home", "dominant-flat-nine"].includes(defId)) {
    return { offset: 7, suffix: "alt" };
  }

  if (lickId === "acvl" && defId === "passing-diminished") {
    return { offset: 2, suffix: "ø7" };
  }

  if (lickId === "jcdp" || lickId === "tdp") {
    const entryOffset = pc(firstNoteInterval(elements) - event.root);
    if (event.family === "dominant") {
      const deg = JCDP_DOM_DEGREES[entryOffset] ?? semitoneToDegree(entryOffset, "dominant");
      return {
        offset: pc(event.root + entryOffset),
        suffix: "dim",
        explicitTop: `${deg} dim`,
        explicitDegree: deg,
        entryOffset,
      };
    }
    const deg = JCDP_DIM_DEGREES[entryOffset] ?? semitoneToDegree(entryOffset, "dim");
    return {
      offset: pc(event.root + entryOffset),
      suffix: "dim",
      explicitTop: `${deg} dim`,
      explicitDegree: deg,
      entryOffset,
    };
  }

  if (ROOT_QUALITY_ADAPTED_LICKS.has(lickId) && event.root === 0) {
    if (event.family === "major") return { offset: 0, suffix: "maj" };
    if (event.family === "minor") {
      const melodic = event.quality === "minormaj7" || defId === "melodic-minor" || varId === "minor-home";
      return { offset: 0, suffix: melodic && lickId === "br" ? "m△7" : "m" };
    }
    if (event.family === "dominant") {
      const altered = ["dominant7alt", "dominant7b9", "dominant7b13"].includes(event.quality)
        || varId.includes("flat-nine")
        || defId.includes("flat-nine")
        || defId.includes("altered");
      return { offset: 0, suffix: altered ? "alt" : "dom" };
    }
    if (event.family === "halfdim") return { offset: 0, suffix: "ø7" };
    if (event.family === "dim") return { offset: 0, suffix: "°7" };
  }

  return base;
}

function colorDegreesForSingle(variant, event) {
  const table = COLOR_DEGREES[event.family] ?? COLOR_DEGREES.major;
  const seen = new Set();
  const degrees = [];
  for (const el of variant.elements ?? []) {
    if (el.type !== "note") continue;
    const deg = pc(el.interval - event.root);
    if (seen.has(deg)) continue;
    seen.add(deg);
    degrees.push(table[deg]);
  }
  if (!degrees.length || degrees.length > 5) return [];
  return degrees;
}

function progressionBottom(pattern) {
  const sig = pattern.map((step) => `${step.root}:${step.family}`).join("->");
  switch (sig) {
    case "4:minor->9:dominant->2:minor->7:dominant->0:major":
    case "2:minor->7:dominant->0:major":
    case "7:minor->0:dominant->5:major":
    case "0:minor->5:dominant->10:major":
      return "ii–V–I";
    case "2:minor->1:dominant->0:major":
      return "ii–♭II7–I";
    case "2:dominant->7:dominant->0:major":
      return "II7–V–I";
    case "2:halfdim->7:dominant->0:major":
      return "iiø–V–I";
    case "2:halfdim->7:dominant->0:minor":
      return "iiø–V–i";
    case "6:halfdim->11:dominant->4:minor":
      return "iiø–V–i";
    case "6:halfdim->11:halfdim->4:minor":
      return "iiø–vø–i";
    case "2:minor->7:dominant->0:minor":
      return "ii–V–i";
    case "2:minor->7:dominant":
    case "0:minor->5:dominant":
    case "4:minor->9:dominant":
      return "ii–V";
    case "2:halfdim->7:dominant":
    case "0:halfdim->5:dominant":
      return "iiø–V";
    case "7:dominant->0:major":
    case "0:dominant->5:major":
      return "V7→I";
    case "7:dominant->0:minor":
    case "0:dominant->5:minor":
      return "V7→i";
    case "1:dominant->0:major":
      return "♭II7→I";
    case "1:dominant->0:minor":
      return "♭II7→i";
    case "10:dominant->0:major":
      return "♭VII7→I";
    case "0:dominant->5:dominant":
      return "V→V/IV";
    case "0:minor->5:minor":
      return "i→iv";
    case "3:major->8:major":
      return "I→IV";
    case "0:major->9:dominant":
      return "I→VI7";
    default:
      return pattern.map((step) => step.family[0]).join("→");
  }
}

function resolutionTargetLabel(variant, dest) {
  if (!dest) return "→ 1";
  const targetPc = pc(lastNoteInterval(variant.elements) - dest.root);
  if (targetPc === 0) return "→ 1";
  if (targetPc === 3) return "→ ♭3";
  if (targetPc === 4) return "→ 3";
  if (targetPc === 7) return "→ 5";
  if (targetPc === 2) return "→ 9";
  return `→ ${semitoneToDegree(targetPc, dest.family)}`;
}

function progressionTop(definition, variant) {
  const { lickId, id: defId } = definition;
  const varId = variant.id;
  const pattern = variant.pattern;
  const first = pattern[0];
  const last = pattern.at(-1);

  if (lickId === "emr") {
    if (varId === "third") return "3 enc";
    if (varId === "fifth") return "5 enc";
    return "1 enc";
  }
  if (lickId === "gts") {
    return varId.includes("natural") ? "♮9" : "♭9";
  }
  if (lickId === "bo") return "1 dom";
  if (lickId === "br") {
    if (varId === "flat-seven") return "♭7 maj";
    return "1m";
  }
  if (lickId === "dlr") return resolutionTargetLabel(variant, last);
  if (lickId === "acvl" || lickId === "tm") return "arp";
  if (lickId === "tisc") return "1△7";
  if (lickId === "jcdp" || lickId === "tdp") {
    return defId === "resolve-to-major" ? resolutionTargetLabel(variant, last) : "dim";
  }
  if (lickId === "se") return "→ 3";
  if (lickId === "mp") return "1m";
  if (lickId === "sat") return "→ 9";
  if (lickId === "ctdc") return "1°";
  if (lickId === "tpr") return "triad";
  if (lickId === "ntp") return first.family === "halfdim" ? "1ø7" : "1m";
  if (lickId === "dct") return first.family === "dominant" ? "7♭9" : "1m";
  if (lickId === "ae") return resolutionTargetLabel(variant, last);
  if (lickId === "fe") return "→ 1";
  if (lickId === "bcf") return last.family === "minor" ? "→ ♭3" : "→ 3";
  if (lickId === "dss") return "dim";
  if (lickId === "nnr") {
    if (defId === "major-resolution") return "13→9";
    if (defId === "minor-ii-v-i") return "11→9";
    return "9→9";
  }
  if (lickId === "tritone-ii-v-i") return "→ 7";
  if (lickId === "lotus-inspired") return "1m";
  if (lickId === "south-of-the-river") {
    const base = LICK_SHAPE_BASE[lickId] ?? { offset: 0, suffix: "m" };
    const deg = semitoneToDegree(base.offset - first.root, first.family);
    return formatDegreeTop(deg, base.suffix);
  }
  if (lickId === "south-of-the-river-climb-and-landing") {
    const deg = semitoneToDegree(0 - first.root, first.family);
    return formatDegreeTop(deg, "△7");
  }
  return "1";
}

function progressionShapeOffset(definition, variant) {
  const base = LICK_SHAPE_BASE[definition.lickId];
  return base ? base.offset : 0;
}

/**
 * Locate the workbook/extended definition and variant for an application.
 */
export function findDefinitionVariant(
  workbookApplicationId,
  workbookVariantId,
  definitions = PRACTICE_CATALOG.definitions,
) {
  if (!workbookApplicationId) return { definition: null, variant: null };
  const definition = definitions.find(
    (item) => `${item.lickId}:${item.id}` === workbookApplicationId,
  ) ?? null;
  if (!definition) return { definition: null, variant: null };
  const variant = definition.variants.find((item) => item.id === workbookVariantId)
    ?? definition.variants[0]
    ?? null;
  return { definition, variant };
}

/**
 * Compute relative stacked-fraction harmony metadata for an application variant.
 */
export function describeApplicationHarmony({ definition, variant, lick } = {}) {
  if (!definition || !variant) {
    return {
      top: "",
      bottom: "",
      compact: "",
      spoken: "",
      groupFamily: "progression",
      groupHeading: GROUP_HEADINGS.progression,
      degrees: [],
      degreesLabel: "",
      isSingleChord: false,
      shapeOffset: 0,
      shapeSuffix: "",
      degreeLabel: "",
      wideFraction: false,
    };
  }
  const pattern = variant.pattern ?? [];
  const isSingleChord = pattern.length === 1;
  if (!isSingleChord) {
    const top = progressionTop(definition, variant);
    const bottom = progressionBottom(pattern);
    const compact = `${top} / ${bottom}`;
    return {
      top,
      bottom,
      compact,
      spoken: `${top} over ${bottom}`,
      groupFamily: "progression",
      groupHeading: GROUP_HEADINGS.progression,
      degrees: [],
      degreesLabel: "",
      isSingleChord: false,
      shapeOffset: progressionShapeOffset(definition, variant),
      shapeSuffix: "",
      degreeLabel: "",
      wideFraction: top.length > 5 || bottom.length > 5,
    };
  }

  const event = pattern[0];
  const shape = singleChordShape(definition, variant, event);
  const degreeLabel = shape.explicitDegree ?? semitoneToDegree(shape.offset - event.root, event.family);
  const top = shape.explicitTop ?? formatDegreeTop(degreeLabel, shape.suffix);
  const bottom = singleChordBottom(definition, variant, event);
  const degrees = colorDegreesForSingle(variant, event);
  const groupFamily = GROUP_ORDER.includes(event.family) ? event.family : "progression";

  return {
    top,
    bottom,
    compact: `${top} / ${bottom}`,
    spoken: `${top} over ${bottom}`,
    groupFamily,
    groupHeading: GROUP_HEADINGS[groupFamily],
    degrees,
    degreesLabel: degrees.join(" · "),
    isSingleChord: true,
    shapeOffset: shape.offset,
    shapeSuffix: shape.suffix,
    degreeLabel,
    isTargetOnly: Boolean(shape.isTargetOnly),
    entryOffset: shape.entryOffset ?? null,
    wideFraction: top.length > 5 || bottom.length > 5,
    lickKeyQuality: lick?.keyQuality ?? "minor",
  };
}

function preferFlatsForPair(overChord, degreeLabel) {
  if (/^[A-G]♯/u.test(overChord)) return false;
  if (/^[A-G]♭/u.test(overChord)) return true;
  if (degreeLabel?.startsWith("♯")) return false;
  if (degreeLabel?.startsWith("♭")) return true;
  if (/^F(?![♯#])/u.test(overChord)) return true;
  return false;
}

function formatPlayChord(playRoot, shapeSuffix) {
  const suffix = CONCRETE_SUFFIX[shapeSuffix] ?? shapeSuffix;
  return `${playRoot}${suffix}`;
}

function spotBarsLabel(application) {
  const form = formById(application.formId);
  const offset = form?.excerptStartBar ?? 1;
  const locations = (application.spots ?? []).map((spot) => {
    const bar = spot.bar + offset - 1;
    return spot.beatOffset ? `${bar} beat ${spot.beatOffset + 1}` : `${bar}`;
  });
  if (!locations.length) return "";
  return `${locations.length === 1 ? "bar" : "bars"} ${locations.join(", ")}`;
}

function chordNamesInWindow(chords, startBeat, pattern) {
  const names = [];
  let cursor = startBeat;
  for (const step of pattern) {
    const chord = chordAtBeat(chords, cursor);
    if (chord?.name && names.at(-1) !== chord.name) names.push(chord.name);
    cursor += step.beats ?? 4;
  }
  return names;
}

/**
 * Compute transposed concrete chart pairings alongside relative polychord metadata.
 */
export function describeChartApplicationChoice({
  definition,
  variant,
  lick,
  application,
  concertKey,
  displayMode = "piano",
}) {
  const harmony = describeApplicationHarmony({ definition, variant, lick });
  const chords = application ? chorusChords(concertKey, displayMode, application.id) : [];
  const shownKey = displayKey(concertKey, displayMode, lick?.keyQuality ?? "minor");
  const spots = application?.spots ?? [];
  const concretePairs = [];

  if (harmony.isSingleChord) {
    for (const spot of spots) {
      const beat = (spot.bar - 1) * 4 + (spot.beatOffset ?? 0);
      const overChord = chordAtBeat(chords, Math.max(0, beat))?.name ?? "";
      if (!overChord) continue;
      if (harmony.isTargetOnly) {
        concretePairs.push(overChord);
        continue;
      }
      const offsetFromAnchor = harmony.entryOffset != null
        ? (variant.pattern[0].root + harmony.entryOffset)
        : harmony.shapeOffset;
      const playConcertPc = pc(concertKey.pc + spot.anchorInterval + offsetFromAnchor);
      const playShownPc = shownPc(playConcertPc, displayMode);
      const flats = preferFlatsForPair(overChord, harmony.degreeLabel);
      const playRoot = spellChordRoot(playShownPc, shownKey, flats);
      const playChord = formatPlayChord(playRoot, harmony.shapeSuffix);
      concretePairs.push(`${playChord} over ${overChord}`);
    }
  } else {
    const pattern = variant?.pattern ?? [];
    for (const spot of spots) {
      const beat = (spot.bar - 1) * 4 + (spot.beatOffset ?? 0);
      const names = chordNamesInWindow(chords, Math.max(0, beat), pattern);
      if (names.length) concretePairs.push(names.join(" → "));
    }
  }

  const unique = [];
  const seen = new Set();
  for (const pair of concretePairs) {
    if (seen.has(pair)) continue;
    seen.add(pair);
    unique.push(pair);
  }

  let concreteSummary = "";
  if (unique.length === 1) concreteSummary = unique[0];
  else if (unique.length === 2) concreteSummary = `${unique[0]}, ${unique[1]}`;
  else if (unique.length > 2) concreteSummary = `${unique[0]} (+${unique.length - 1} more)`;

  const barsLabel = application ? spotBarsLabel(application) : "";
  const line = [concreteSummary, barsLabel].filter(Boolean).join(" · ");

  return {
    ...harmony,
    concretePairs,
    concreteSummary,
    barsLabel,
    line,
  };
}

/**
 * Group enriched chart application items by chord family in canonical order.
 */
export function groupChartApplications(items) {
  const buckets = new Map();
  for (const item of items) {
    const family = item.info?.groupFamily ?? "progression";
    if (!buckets.has(family)) buckets.set(family, []);
    buckets.get(family).push(item);
  }
  return GROUP_ORDER
    .filter((family) => buckets.has(family))
    .map((family) => ({
      family,
      heading: GROUP_HEADINGS[family],
      items: buckets.get(family),
    }));
}

const APPLY_ORDINAL = Object.freeze({
  1: "root",
  2: "2nd",
  3: "3rd",
  4: "4th",
  5: "5th",
  6: "6th",
  7: "7th",
});

const APPLY_TENSION_MAP = Object.freeze({
  major: { 2: "9", 6: "♯11", 9: "13" },
  minor: { 1: "♭9", 2: "9", 5: "11", 6: "♯11", 8: "♭13", 9: "13", 11: "maj7" },
  dominant: { 1: "♭9", 2: "9", 3: "♯9", 5: "11", 6: "♯11", 8: "♭13", 9: "13" },
  halfdim: { 1: "♭9", 2: "9", 5: "11", 8: "♭13" },
  dim: { 2: "9", 5: "11", 8: "♭13", 11: "maj7" },
});

const APPLY_TENSION_ORDER = Object.freeze(["♭9", "9", "♯9", "11", "♯11", "♭13", "13", "maj7"]);

function compactApplyChord(text) {
  let s = String(text ?? "").replace(/[\s\u00A0\u2000-\u200B\u202F\u205F\u3000]+/g, "");
  s = s.replace(/b13/g, "♭13");
  s = s.replace(/#11/g, "♯11");
  s = s.replace(/b9/g, "♭9");
  s = s.replace(/#9/g, "♯9");
  s = s.replace(/b5/g, "♭5");
  s = s.replace(/b6/g, "♭6");
  s = s.replace(/o7/g, "°7");
  s = s.replace(/h7/g, "ø7");
  s = s.replace(/([A-G])b/g, "$1♭");
  s = s.replace(/([A-G][♭]?)#/g, "$1♯");
  return s
    .replace(/maj7/g, "△7")
    .replace(/mΔ7/g, "−△7")
    .replace(/m△7/g, "−△7")
    .replace(/mM7/g, "−△7")
    .replace(/-M7/g, "−△7")
    .replace(/Δ7/g, "△7")
    .replace(/M7/g, "△7")
    .replace(/m11/g, "−11")
    .replace(/m7♭5/g, "ø7")
    .replace(/[−-]7♭5/g, "ø7")
    .replace(/m♭6/g, "−♭6")
    .replace(/m7/g, "−7")
    .replace(/m6/g, "−6")
    .replace(/m(?![a-zA-Z])/g, "−")
    .replace(/^([A-G][♭♯]?)-/u, "$1−");
}

function collapsedApplyChordText(concertKey, displayMode, applicationId) {
  const names = [];
  for (const chord of learnChords(concertKey, displayMode, applicationId)) {
    const name = compactApplyChord(chord.name);
    if (names.at(-1) !== name) names.push(name);
  }
  return names.join(" → ");
}

function applyShapeLabel(shapeRoot, suffix) {
  if (suffix === "m") return `${shapeRoot}m`;
  if (suffix === "m7") return `${shapeRoot}−7`;
  if (suffix === "m△7") return `${shapeRoot}−△7`;
  if (suffix === "△7") return `${shapeRoot}△7`;
  if (suffix === "△♭5") return `${shapeRoot}△7♭5`;
  if (suffix === "Lyd") return `${shapeRoot} Lyd`;
  if (suffix === "dom") return `${shapeRoot}7`;
  if (suffix === "alt") return `${shapeRoot} alt`;
  if (suffix === "ø7") return `${shapeRoot}ø7`;
  if (suffix === "°7") return `${shapeRoot}°7`;
  if (suffix === "°△7") return `${shapeRoot}°△7`;
  if (suffix === "dim" || suffix === "°") return `${shapeRoot}°`;
  return shapeRoot;
}

function applyUpperTensions(variant, event) {
  const map = APPLY_TENSION_MAP[event?.family];
  if (!map) return "";
  const found = new Set();
  for (const element of variant?.elements ?? []) {
    if (element.type !== "note") continue;
    const tension = map[pc(element.interval - event.root)];
    if (tension) found.add(tension);
  }
  return APPLY_TENSION_ORDER.filter((tension) => found.has(tension)).join(", ");
}

const DEGREE_LETTER_STEPS = Object.freeze({
  1: 0,
  "♭2": 1,
  2: 1,
  "♭3": 2,
  3: 2,
  4: 3,
  "♯4": 3,
  "♭5": 4,
  5: 4,
  "♭6": 5,
  6: 5,
  "♭7": 6,
  7: 6,
});

const SPELL_LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const SPELL_NATURAL_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const JAZZ_FLAT_ROOTS = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const JAZZ_SHARP_ROOTS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const SHARP_KEY_PCS = new Set([7, 2, 9, 4, 11]);

function accidentalOnLetter(pitchPc, letter) {
  return ((pc(pitchPc) - SPELL_NATURAL_PC[letter] + 18) % 12) - 6;
}

function nameFromLetterAcc(letter, acc) {
  if (acc === 0) return letter;
  if (acc === 1) return `${letter}♯`;
  if (acc === -1) return `${letter}♭`;
  return null;
}

function preferredRootName(pitchPc, usesFlats) {
  return (usesFlats ? JAZZ_FLAT_ROOTS : JAZZ_SHARP_ROOTS)[pc(pitchPc)];
}

function shapeCandidates(shapePc, preferredUsesFlats) {
  const wrapped = pc(shapePc);
  const natural = { 0: "C", 2: "D", 4: "E", 5: "F", 7: "G", 9: "A", 11: "B" };
  if (natural[wrapped]) return [natural[wrapped]];
  return preferredUsesFlats
    ? [JAZZ_FLAT_ROOTS[wrapped], JAZZ_SHARP_ROOTS[wrapped]]
    : [JAZZ_SHARP_ROOTS[wrapped], JAZZ_FLAT_ROOTS[wrapped]];
}

/** Spell a shape and the chord it sits on so the letter distance is exactly `degreeLabel`. */
function spellDegreePair(shapePc, chordPc, degreeLabel, preferredUsesFlats) {
  const steps = DEGREE_LETTER_STEPS[degreeLabel];
  if (steps == null) return null;
  for (const shapeName of shapeCandidates(shapePc, preferredUsesFlats)) {
    const shapeLetter = SPELL_LETTERS.indexOf(shapeName[0]);
    if (shapeLetter < 0) continue;
    const letter = SPELL_LETTERS[(shapeLetter - steps + 7) % 7];
    const acc = accidentalOnLetter(chordPc, letter);
    if (Math.abs(acc) > 1) continue;
    const chordRoot = nameFromLetterAcc(letter, acc);
    if (!chordRoot) continue;
    return { shapeName, chordRoot };
  }
  return null;
}

function chordSymbolParts(symbol) {
  const match = String(symbol).match(/^([A-G][♭♯]?)(.*)$/u);
  if (!match) return null;
  return { root: match[1], suffix: match[2] };
}

function headerChordFamily(quality) {
  if (typeof quality !== "string" || !quality) return "";
  if (quality === "halfdim7" || quality === "minor7b5") return "halfdim";
  if (quality.startsWith("diminished")) return "dim";
  if (quality.startsWith("major")) return "major";
  if (quality.startsWith("minor")) return "minor";
  if (quality.startsWith("dominant") && quality !== "dominant7sus") return "dominant";
  return quality;
}

const PROGRESSION_LETTER_STEPS = Object.freeze({
  0: 0,
  2: 1,
  5: 3,
  7: 4,
  9: 5,
  11: 6,
});

const EXTRA_ROOT_CANDIDATES = Object.freeze({
  0: ["B♯"],
  4: ["F♭"],
  5: ["E♯"],
  11: ["C♭"],
});

function progressionChordSteps(concertKey, displayMode, applicationId) {
  const steps = [];
  for (const chord of learnChords(concertKey, displayMode, applicationId)) {
    if (chord?.concertRootPc == null || !chord.name || chord.name === "N.C.") continue;
    const parts = chordSymbolParts(compactApplyChord(chord.name));
    if (!parts) continue;
    const shown = shownPc(chord.concertRootPc, displayMode);
    const prev = steps.at(-1);
    if (prev && prev.pc === shown && prev.suffix === parts.suffix) continue;
    steps.push({ pc: shown, suffix: parts.suffix, family: headerChordFamily(chord.quality) });
  }
  return steps;
}

function spellChainFrom(chords, startRoot, usesFlats) {
  const names = [startRoot];
  for (let index = 1; index < chords.length; index += 1) {
    const chord = chords[index];
    const prevLetter = SPELL_LETTERS.indexOf(names[index - 1][0]);
    const up = pc(chord.pc - chords[index - 1].pc);
    const steps = PROGRESSION_LETTER_STEPS[up];
    if (steps != null && prevLetter >= 0) {
      const letter = SPELL_LETTERS[(prevLetter + steps) % 7];
      const acc = accidentalOnLetter(chord.pc, letter);
      if (Math.abs(acc) > 1) return null;
      const root = nameFromLetterAcc(letter, acc);
      if (!root) return null;
      names.push(root);
    } else {
      names.push(preferredRootName(chord.pc, usesFlats));
    }
  }
  return names;
}

function renderProgression(chords, names) {
  return names.map((root, index) => `${root}${chords[index].suffix}`).join(" → ");
}

function forbiddenProgressionCount(text) {
  return text.match(/A♯△7|D♯△7|G♯△7|E♯|B♯|C♭|F♭/g)?.length ?? 0;
}

function preferFlatsForProgression(chords, shownKey) {
  const last = chords.at(-1);
  let centerPc = shownKey?.pc ?? 0;
  let centerUsesFlats = Boolean(shownKey?.usesFlats);
  if (last && (last.family === "major" || last.family === "minor")) {
    centerPc = last.pc;
    centerUsesFlats = Boolean(spellingRow(last.pc, last.family).usesFlats);
  }
  if (SHARP_KEY_PCS.has(pc(centerPc)) && centerUsesFlats === false) return false;
  return true;
}

/** Spell a progression with exact diatonic letter distances whenever a clean jazz spelling exists. */
function spellProgressionRootNames(chords, shownKey) {
  if (!chords.length) return [];
  const preferFlats = preferFlatsForProgression(chords, shownKey);
  // ii and ♭II share a degree. Two successive descending letter steps
  // would respell the diatonic roots (e.g. D♭m7 instead of C♯m7 in B).
  if (chords.length === 3 && chords[0].family === "minor" && chords[1].family === "dominant"
    && chords[2].family === "major" && pc(chords[0].pc - chords[2].pc) === 2
    && pc(chords[1].pc - chords[2].pc) === 1) {
    return [preferredRootName(chords[0].pc, preferFlats), preferredRootName(chords[1].pc, true),
      spellingRow(chords[2].pc, "major").name];
  }
  const firstPc = pc(chords[0].pc);
  const candidates = [
    ...shapeCandidates(firstPc, preferFlats),
    ...(EXTRA_ROOT_CANDIDATES[firstPc] ?? []),
  ];
  let bestClean = null;
  let bestCleanScore = Infinity;
  for (const [candidateIndex, startRoot] of candidates.entries()) {
    const names = spellChainFrom(chords, startRoot, preferFlats);
    if (!names) continue;
    const rendered = renderProgression(chords, names);
    if (forbiddenProgressionCount(rendered) > 0) continue;
    const wrongSide = names.filter((name) => (preferFlats ? name.includes("♯") : name.includes("♭"))).length;
    const score = wrongSide * 4 + candidateIndex;
    if (score < bestCleanScore) {
      bestCleanScore = score;
      bestClean = names;
    }
  }
  if (bestClean) return bestClean;
  // When no exact-letter chain avoids unusable spellings (e.g., E7→E♭, A7→A♭, B7→B♭ tritone subs),
  // use clean standard jazz root spellings for each chord.
  return chords.map((chord) => preferredRootName(chord.pc, preferFlats));
}

function spellProgressionRoots(chords, shownKey) {
  if (!chords.length) return "";
  return renderProgression(chords, spellProgressionRootNames(chords, shownKey));
}

/**
 * Reconcile Apply learnChords root spellings so Verovio score <harm> symbols
 * match the exact enharmonic chord roots shown in the Apply session header.
 */
export function reconcileApplyChords(
  chords,
  {
    application,
    concertKey,
    displayMode = "concert",
    definitions = PRACTICE_CATALOG.definitions,
    licks = LICKS,
  } = {},
) {
  if (!Array.isArray(chords) || !chords.length || !application?.applyLesson || !concertKey) {
    return chords;
  }
  const { definition, variant } = findDefinitionVariant(
    application.workbookApplicationId,
    application.workbookVariantId,
    definitions,
  );
  const lick = licks.find((item) => item.id === application.lickId) ?? lickById(application.lickId);
  const harmony = describeApplicationHarmony({ definition, variant, lick });
  const shownKey = displayKey(concertKey, displayMode, lick?.keyQuality ?? "minor");

  if ((variant?.pattern?.length ?? 0) === 1) {
    const event = variant.pattern[0];
    const offset = pc((harmony.shapeOffset ?? 0) + (application.lickReferenceOffset ?? 0));
    const sameRoot = pc(offset - event.root) === 0;
    const showOver = !sameRoot
      && Boolean(harmony.shapeSuffix)
      && !String(harmony.top ?? "").startsWith("→");
    if (!showOver) return chords;
    const reference = pc(application.lickReferenceOffset ?? 0);
    const degree = reference !== 0
      ? semitoneToDegree(pc(offset - event.root), event.family)
      : harmony.degreeLabel;
    const shapePc = shownPc(pc(concertKey.pc + offset), displayMode);
    const firstChord = chords.find((item) => item?.concertRootPc != null);
    const chordPc = firstChord
      ? shownPc(firstChord.concertRootPc, displayMode)
      : shownPc(pc(concertKey.pc + event.root), displayMode);
    const pair = spellDegreePair(shapePc, chordPc, degree, Boolean(shownKey.usesFlats));
    if (!pair?.chordRoot) return chords;
    return chords.map((chord) => (chord?.concertRootPc == null
      ? chord
      : { ...chord, displayRoot: pair.chordRoot }));
  }

  if ((variant?.pattern?.length ?? 0) > 1) {
    const steps = [];
    const stepIndexByChord = [];
    for (const chord of chords) {
      if (chord?.concertRootPc == null || !chord.name || chord.name === "N.C.") {
        stepIndexByChord.push(-1);
        continue;
      }
      const parts = chordSymbolParts(compactApplyChord(chord.name));
      if (!parts) {
        stepIndexByChord.push(-1);
        continue;
      }
      const shown = shownPc(chord.concertRootPc, displayMode);
      const prev = steps.at(-1);
      if (!prev || prev.pc !== shown || prev.suffix !== parts.suffix) {
        steps.push({ pc: shown, suffix: parts.suffix, family: headerChordFamily(chord.quality) });
      }
      stepIndexByChord.push(steps.length - 1);
    }
    if (!steps.length) return chords;
    const names = spellProgressionRootNames(steps, shownKey);
    return chords.map((chord, index) => {
      const stepIndex = stepIndexByChord[index];
      if (stepIndex < 0 || !names[stepIndex]) return chord;
      return { ...chord, displayRoot: names[stepIndex] };
    });
  }

  return chords;
}

/**
 * Concrete Apply session title and subtitle for one fixed harmonic idea.
 * Single-chord ideas name the lick shape against the written chord and the
 * color tones actually in the line. Progressions name the chord motion.
 */
export function formatApplySessionHeader({
  application,
  concertKey,
  displayMode = "concert",
  definitions = PRACTICE_CATALOG.definitions,
  licks = LICKS,
} = {}) {
  if (!application || !concertKey) return { title: "", subtitle: "" };
  const { definition, variant } = findDefinitionVariant(
    application.workbookApplicationId,
    application.workbookVariantId,
    definitions,
  );
  const lick = licks.find((item) => item.id === application.lickId) ?? lickById(application.lickId);
  const harmony = describeApplicationHarmony({ definition, variant, lick });
  const shownKey = displayKey(concertKey, displayMode, lick?.keyQuality ?? "minor");
  const chordText = collapsedApplyChordText(concertKey, displayMode, application.id);
  if ((variant?.pattern?.length ?? 0) !== 1) {
    const steps = (variant?.pattern?.length ?? 0) > 1
      ? progressionChordSteps(concertKey, displayMode, application.id)
      : [];
    return {
      title: (steps.length ? spellProgressionRoots(steps, shownKey) : "") || chordText,
      subtitle: definition?.label ?? application.label ?? "",
    };
  }

  const event = variant.pattern[0];
  const offset = pc((harmony.shapeOffset ?? 0) + (application.lickReferenceOffset ?? 0));
  const sameRoot = pc(offset - event.root) === 0;
  const showOver = !sameRoot
    && Boolean(harmony.shapeSuffix)
    && !String(harmony.top ?? "").startsWith("→");
  const reference = pc(application.lickReferenceOffset ?? 0);
  const degree = reference !== 0
    ? semitoneToDegree(pc(offset - event.root), event.family)
    : harmony.degreeLabel;
  let title = chordText;
  if (showOver) {
    const shapePc = shownPc(pc(concertKey.pc + offset), displayMode);
    const chord = learnChords(concertKey, displayMode, application.id)
      .find((item) => item.concertRootPc != null);
    const chordPc = chord
      ? shownPc(chord.concertRootPc, displayMode)
      : shownPc(pc(concertKey.pc + event.root), displayMode);
    const pair = spellDegreePair(shapePc, chordPc, degree, Boolean(shownKey.usesFlats));
    const shapeRoot = pair?.shapeName ?? spellChordRoot(shapePc, shownKey, shownKey.usesFlats);
    const shapeLabel = applyShapeLabel(shapeRoot, harmony.shapeSuffix);
    const parts = chordSymbolParts(String(chordText).split(" → ")[0] ?? chordText);
    const chordRoot = pair?.chordRoot ?? parts?.root ?? "";
    title = `${shapeLabel} over ${chordRoot}${parts?.suffix ?? ""}`;
  }
  const tensions = applyUpperTensions(variant, event);
  const ordinal = APPLY_ORDINAL[degree] ?? degree;
  const relation = showOver && ordinal
    ? `From the ${ordinal}`
    : (application.showLickReference && sameRoot
      ? "From the root"
      : (definition?.label ?? application.label ?? ""));
  return { title, subtitle: [relation, tensions].filter(Boolean).join(" · ") };
}

/**
 * Format the session header pill for practice/integrate lessons.
 */
export function formatSessionApplicationLabel(
  application,
  { definitions = PRACTICE_CATALOG.definitions, licks = LICKS } = {},
) {
  if (!application) return "";
  if (!application.workbookApplicationId) return application.label ?? "";
  const { definition, variant } = findDefinitionVariant(
    application.workbookApplicationId,
    application.workbookVariantId,
    definitions,
  );
  if (!definition || !variant) return application.label ?? "";
  const lick = licks.find((item) => item.id === application.lickId) ?? lickById(application.lickId);
  const harmony = describeApplicationHarmony({ definition, variant, lick });
  return harmony.compact ? `${harmony.compact} · ${application.label}` : (application.label ?? "");
}

/**
 * Opt-in scan of compiled charts against practice variants.
 * The matcher stays unloaded until this runs. Lesson labels, chart pairings,
 * and session pills do not call it, and it does not load the tune corpus.
 * Pass `harmony: false` to skip labels, or `describeHarmony` to replace the labeler.
 */
export async function scanCatalogCoverage(input = {}) {
  const { matchCatalog } = await import("./catalog-match.js");
  if (input.harmony === false || input.describeHarmony) return matchCatalog(input);
  return matchCatalog({ ...input, describeHarmony: describeApplicationHarmony });
}
