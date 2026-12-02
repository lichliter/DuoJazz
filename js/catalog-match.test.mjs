import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { chordFamily, matchApplication, variantSoundEnd } from "./practice-catalog.js";
import { TUNES, tuneFormBars } from "./tunes.js";
import {
  EXPLICITLY_ALTERED_QUALITIES,
  auditVariant,
  collectPracticeDefinitions,
  createCoverageReport,
  formatCoverageReport,
  isExplicitlyAlteredQuality,
  locateBeat,
  normalizeCompiledTune,
  soundingSpans,
} from "../tools/catalog-match.mjs";

const execFileAsync = promisify(execFile);
const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const note = (interval, beats) => ({ type: "note", interval, beats });
const chord = (intervalFromTonic, quality, durationBeats = 4) => ({ intervalFromTonic, quality, durationBeats });
const formOf = (...bars) => ({ bars: bars.map((chords) => ({ chords })) });

function variant(pattern, elements, extra = {}) {
  return { id: "original", pickupBeats: 0, pattern, elements, ...extra };
}

const minorPhrase = variant(
  [{ root: 0, family: "minor", beats: 4 }],
  [note(0, 1), note(2, 1)],
);

test("landing is the final note's attack, in 4/4 bar and beat numbers", () => {
  const spans = soundingSpans(minorPhrase);
  assert.equal(spans.at(-1).end, variantSoundEnd(minorPhrase));
  assert.deepEqual(locateBeat(0), { bar: 1, beat: 1, beatOffset: 0 });
  assert.deepEqual(locateBeat(4), { bar: 2, beat: 1, beatOffset: 0 });
  assert.deepEqual(locateBeat(3.5), { bar: 1, beat: 4.5, beatOffset: 3.5 });

  const soWhat = TUNES.find((tune) => tune.id === "so-what");
  const prepared = normalizeCompiledTune(soWhat);
  assert.equal(prepared.ok, true);
  const audit = auditVariant(prepared.form, minorPhrase);
  const live = matchApplication(prepared.form, minorPhrase);
  assert.deepEqual(audit.matches.map((spot) => spot.bar), live.map((spot) => spot.bar));
  assert.deepEqual(audit.matches.map((spot) => [spot.bar, spot.anchorInterval]), [
    [1, 0],
    [17, 1],
    [25, 0],
  ]);
  assert.deepEqual(audit.matches.map((spot) => [spot.landingBar, spot.landingBeat, spot.landingBeatOffset]), [
    [1, 2, 1],
    [17, 2, 1],
    [25, 2, 1],
  ]);
});

test("plain family matching agrees with the practice catalog and stops at altered or unsupported qualities", () => {
  const plain = variant(
    [{ root: 0, family: "dominant", beats: 4 }],
    [note(0, 4)],
  );
  const dominant = formOf([chord(0, "dominant7")]);
  assert.equal(auditVariant(dominant, plain).matches.length, 1);
  assert.equal(matchApplication(dominant, plain).length, 1);

  for (const quality of ["dominant9", "major", "major7", "major6", "minor7", "minor11", "minor6"]) {
    const family = quality.startsWith("major") ? "major" : quality.startsWith("minor") ? "minor" : "dominant";
    const phrase = variant([{ root: 0, family, beats: 4 }], [note(0, 2)]);
    assert.equal(auditVariant(formOf([chord(0, quality)]), phrase).matches.length, 1, quality);
  }

  for (const quality of EXPLICITLY_ALTERED_QUALITIES) {
    assert.equal(isExplicitlyAlteredQuality(quality), true);
    const family = quality.startsWith("major") ? "major" : quality.startsWith("minor") ? "minor" : "dominant";
    const phrase = variant([{ root: 0, family, beats: 4 }], [note(0, 2)]);
    const chart = formOf([chord(0, quality)]);
    const audit = auditVariant(chart, phrase);
    assert.equal(audit.matches.length, 0, quality);
    assert.equal(audit.rejections[0].reason, "altered-quality", quality);
    if (family === "dominant" || family === "major" || family === "minor") {
      assert.equal(matchApplication(chart, phrase).length, 1, quality);
    }
  }

  const allowed = variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7", "dominant7alt"] }],
    [note(0, 2)],
  );
  assert.equal(auditVariant(formOf([chord(0, "dominant7alt")]), allowed).matches.length, 1);
  assert.equal(auditVariant(formOf([chord(0, "dominant7s11")]), allowed).rejections[0].reason, "altered-quality");

  const symbol = auditVariant(formOf([chord(0, "7alt")]), plain);
  assert.equal(symbol.matches.length, 0);
  assert.equal(symbol.rejections[0].reason, "unsupported-quality");
  assert.equal(matchApplication(formOf([chord(0, "7alt")]), plain).length, 0);

  const sus = auditVariant(formOf([chord(0, "dominant7sus")]), plain);
  assert.equal(sus.matches.length, 0);
  assert.equal(sus.rejections[0].reason, "quality-clash");
});

test("held notes, pickups, changes, and short harmony are rejected instead of forced", () => {
  const held = variant(
    [{ root: 0, family: "minor", beats: 4, qualities: ["minor7"] }],
    [note(0, 4)],
  );
  const changed = formOf([chord(0, "minor7", 2), chord(7, "dominant7", 2)]);
  const heldAudit = auditVariant(changed, held);
  assert.equal(heldAudit.matches.length, 0);
  assert.equal(heldAudit.rejections[0].reason, "held-across-change");
  assert.equal(matchApplication(changed, held).length, 0);

  const intended = variant(
    [
      { root: 2, family: "minor", beats: 2, qualities: ["minor7"] },
      { root: 7, family: "dominant", beats: 2, qualities: ["dominant7"] },
    ],
    [note(2, 4)],
  );
  const cadence = formOf([chord(2, "minor7", 2), chord(7, "dominant7", 2)]);
  const kept = auditVariant(cadence, intended);
  assert.equal(kept.matches.length, 1);
  assert.deepEqual(
    [kept.matches[0].bar, kept.matches[0].landingBar, kept.matches[0].landingBeat],
    [1, 1, 1],
  );
  assert.equal(matchApplication(cadence, intended).length, 1);
  const broken = auditVariant(formOf([chord(2, "minor7", 2), chord(0, "major7", 2)]), intended);
  assert.equal(broken.matches.length, 0);
  assert.equal(broken.rejections[0].reason, "held-across-change");

  const short = auditVariant(formOf([chord(0, "minor7")]), variant(
    [{ root: 0, family: "minor", beats: 8, qualities: ["minor7"] }],
    [note(0, 8)],
  ));
  assert.equal(short.matches.length, 0);
  assert.equal(short.rejections[0].reason, "insufficient-duration");

  const anticipation = variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }],
    [note(0, 0.5), note(4, 2)],
    { pickupBeats: 0.5 },
  );
  const pickupChart = formOf([chord(5, "minor7")], [chord(0, "dominant7")]);
  const picked = auditVariant(pickupChart, anticipation);
  assert.equal(picked.matches.length, 1);
  assert.equal(picked.matches[0].bar, 2);
  assert.equal(matchApplication(pickupChart, anticipation).length, 1);

  const sustained = variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }],
    [note(0, 3), note(4, 1)],
    { pickupBeats: 2 },
  );
  const sustainedAudit = auditVariant(pickupChart, sustained);
  assert.equal(sustainedAudit.matches.length, 0);
  assert.ok(sustainedAudit.rejections.some((item) => item.reason === "pickup-held-across-change" && item.bar === 2));
  assert.equal(matchApplication(pickupChart, sustained).length, 1);

  const crossing = variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }],
    [note(0, 6), note(4, 2)],
    { pickupBeats: 6 },
  );
  const three = formOf([chord(0, "major7")], [chord(5, "minor7")], [chord(0, "dominant7")]);
  const crossed = auditVariant(three, crossing);
  assert.equal(crossed.matches.length, 0);
  assert.ok(crossed.rejections.some((item) => item.reason === "pickup-across-change" && item.bar === 3));

  const motion = variant(
    [
      { root: 0, family: "minor", beats: 2, qualities: ["minor7"] },
      { root: 5, family: "minor", beats: 2, qualities: ["minor7"] },
    ],
    [note(0, 2), note(5, 2)],
  );
  const wrongRoot = auditVariant(formOf([chord(0, "minor7", 2), chord(7, "minor7", 2)]), motion);
  assert.equal(wrongRoot.matches.length, 0);
  assert.equal(wrongRoot.rejections[0].reason, "root-clash");
  assert.equal(auditVariant(formOf([chord(0, "minor7", 2), chord(5, "minor7", 2)]), motion).matches.length, 1);
});

test("odd meters stay local, and untuned bars are not given a split", () => {
  const waltz = normalizeCompiledTune({
    id: "waltz",
    title: "Waltz",
    meter: "3/4",
    bars: [
      { timeSignature: "3/4", chords: [chord(0, "minor7", 3)] },
      { chords: [chord(5, "dominant7", 3)] },
      { timeSignature: "4/4", chords: [chord(0, "minor7", 4)] },
    ],
  });
  assert.equal(waltz.ok, true);
  assert.equal(waltz.otherMeterBars, 2);
  const local = auditVariant(waltz.form, minorPhrase);
  assert.ok(local.matches.some((spot) => spot.bar === 1 && spot.landingBar === 1));
  assert.ok(local.matches.some((spot) => spot.bar === 3 && spot.beatOffset === 0));
  const fourBeats = variant([{ root: 0, family: "minor", beats: 4 }], [note(0, 4)]);
  const spanned = auditVariant(waltz.form, fourBeats);
  assert.equal(spanned.matches.some((spot) => spot.bar === 1), false);
  assert.ok(spanned.matches.some((spot) => spot.bar === 3));

  const missing = normalizeCompiledTune({
    id: "split",
    title: "Split",
    bars: [{ chords: [{ intervalFromTonic: 0, quality: "minor7" }, { intervalFromTonic: 7, quality: "dominant7" }] }],
  });
  assert.equal(missing.reason, "missing-duration");

  const report = createCoverageReport({
    tunes: [
      { id: "waltz", title: "Waltz", bars: [{ timeSignature: "3/4", chords: [chord(0, "minor7", 3)] }] },
      { id: "split", title: "Split", bars: [{ chords: [{ intervalFromTonic: 0, quality: "minor7" }, { root: 7, quality: "minor7" }] }] },
      { id: "empty", title: "Empty", bars: [] },
    ],
    definitions: [{
      lickId: "cell",
      id: "minor-home",
      label: "Minor home",
      sourceKind: "workbook",
      variants: [minorPhrase],
    }],
    licks: [
      { lickId: "cell", name: "Cell", origins: ["library"] },
      { lickId: "unused", name: "Unused", origins: ["classic"] },
    ],
    exampleLimit: 1,
  });
  assert.equal(report.scannableTuneCount, 1);
  assert.equal(report.licks.find((lick) => lick.lickId === "cell").status, "matched");
  assert.equal(report.licks.find((lick) => lick.lickId === "unused").reason, "no-definitions");
  assert.equal(report.licks[0].variants[0].spotCount >= 1, true);
  const text = formatCoverageReport(report);
  assert.match(text, /unused — unmatched/);
  assert.match(text, /Split \(split\): missing-duration/);
  assert.match(text, /entrance bar 1 beat 1/);
});

test("tune meter fills an open bar, and a release past the chart is not a match", () => {
  const plain = normalizeCompiledTune({
    id: "plain",
    bars: [{ chords: [{ root: 0, quality: "major7" }] }],
  });
  assert.equal(plain.form.chart.bars[0].beats, 4);

  const inherited = normalizeCompiledTune({
    id: "inherited",
    meter: "3/4",
    bars: [
      { chords: [{ root: 0, quality: "major7" }] },
      { chords: [{ root: 5, quality: "dominant7" }] },
      { timeSignature: "4/4", chords: [{ root: 0, quality: "major7" }] },
      { chords: [{ root: 0, quality: "major7" }] },
    ],
  });
  assert.deepEqual(inherited.form.chart.bars.map((bar) => bar.beats), [3, 3, 4, 4]);
  assert.match(inherited.meter, /3\/4/);
  assert.match(inherited.meter, /4\/4/);

  const waltz = normalizeCompiledTune({
    id: "w",
    meter: "3/4",
    bars: [{ chords: [{ root: 0, quality: "major7" }] }],
  });
  assert.equal(waltz.form.chart.beats, 3);
  assert.equal(waltz.form.chart.events[0].end, 3);
  const over = auditVariant(waltz.form, {
    pattern: [{ root: 0, family: "major", beats: 8 }],
    elements: [{ type: "note", interval: 0, beats: 8 }],
  });
  assert.equal(over.matches.length, 0);
  assert.equal(over.rejections[0].reason, "insufficient-duration");

  const trailing = auditVariant(waltz.form, {
    pattern: [{ root: 0, family: "major", beats: 3 }],
    elements: [{ type: "note", interval: 0, beats: 2 }, { type: "rest", beats: 4 }],
  });
  assert.equal(trailing.matches.length, 1);
  assert.equal(trailing.matches[0].bar, 1);
  assert.equal(trailing.matches[0].landingBar, 1);
  assert.equal(trailing.matches[0].releaseBar, 1);
  assert.equal(trailing.matches[0].releaseBeatOffset, 2);

  const filled = auditVariant(waltz.form, {
    pattern: [{ root: 0, family: "major", beats: 3 }],
    elements: [{ type: "note", interval: 0, beats: 3 }, { type: "rest", beats: 1 }],
  });
  assert.equal(filled.matches.length, 1);
  assert.equal(filled.matches[0].releaseBar, 1);
  assert.equal(filled.matches[0].releaseBeatOffset, 3);

  const late = auditVariant(waltz.form, {
    pattern: [{ root: 0, family: "major", beats: 4 }],
    elements: [{ type: "rest", beats: 3 }, { type: "note", interval: 0, beats: 1 }],
  });
  assert.equal(late.matches.length, 0);
  assert.equal(late.rejections[0].reason, "insufficient-duration");

  const nanPickup = auditVariant(waltz.form, {
    pickupBeats: Number.NaN,
    pattern: [{ root: 0, family: "major", beats: 3 }],
    elements: [{ type: "note", interval: 0, beats: 2 }],
  });
  assert.equal(nanPickup.matches.length, 0);
  assert.equal(nanPickup.rejections[0].reason, "invalid-pattern");
});

test("workbook, custom, and classic variants keep concrete landings and explicit misses", async () => {
  const [{ LICKS, FRAGMENTS }, { CUSTOM_LICKS }, { CLASSIC_LICKS }] = await Promise.all([
    import("./registry.js"),
    import("./licks/custom-licks.js"),
    import("./licks/classic-vocabulary.js"),
  ]);
  const collected = collectPracticeDefinitions({
    licks: LICKS,
    fragments: FRAGMENTS,
    customEntries: CUSTOM_LICKS,
    classicEntries: CLASSIC_LICKS,
  });
  const soWhat = TUNES.find((tune) => tune.id === "so-what");
  const report = createCoverageReport({
    tunes: [
      soWhat,
      { id: "waltz", title: "Waltz", meter: "3/4", bars: [{ chords: [chord(0, "minor7", 3)] }] },
      { id: "alt", title: "Alt", meter: "4/4", bars: [{ chords: [chord(0, "dominant7alt")] }] },
      {
        id: "cadence",
        title: "Cadence",
        meter: "4/4",
        bars: [{ chords: [chord(7, "dominant7", 0.5), chord(0, "minormaj7", 3.5)] }],
      },
      {
        id: "cadence-break",
        title: "Cadence Break",
        meter: "4/4",
        bars: [{ chords: [chord(7, "dominant7", 0.5), chord(0, "minormaj7", 2), chord(0, "major7", 1.5)] }],
      },
    ],
    definitions: collected.definitions,
    licks: collected.licks,
    exampleLimit: 12,
  });

  for (const lick of LICKS) {
    assert.ok(report.licks.some((item) => item.lickId === lick.id), lick.id);
  }
  for (const entry of [...CUSTOM_LICKS, ...CLASSIC_LICKS]) {
    assert.ok(report.licks.some((item) => item.lickId === entry.lick.id), entry.lick.id);
  }
  assert.ok(report.unmatchedLickCount > 0);
  assert.ok(report.licks.flatMap((lick) => lick.variants).some((variant) => variant.status === "unmatched"));
  for (const lick of report.licks) {
    for (const item of lick.variants) {
      for (const spot of item.matches) {
        assert.ok(Number.isFinite(spot.landingBar) && Number.isFinite(spot.landingBeat));
        assert.equal(spot.landingBeat, Math.round((spot.landingBeatOffset + 1) * 1000) / 1000);
      }
    }
  }

  const cmar = report.licks.find((lick) => lick.lickId === "cmar");
  const minorHome = cmar.variants.find((item) => item.definitionId === "minor-home");
  assert.equal(minorHome.status, "matched");
  assert.ok(minorHome.matches.some((spot) => spot.tuneId === "so-what" && spot.bar === 1 && spot.landingBar === 1));

  const classicHome = report.licks
    .find((lick) => lick.lickId === "classic-minor-leading-tone")
    .variants.find((item) => item.definitionId === "minor-home");
  assert.equal(classicHome.matches.some((spot) => spot.tuneId === "so-what"), false);
  assert.ok(classicHome.rejectionExamples.some((item) => item.tuneId === "so-what" && item.reason === "quality-clash"));

  const classicCadence = report.licks
    .find((lick) => lick.lickId === "classic-minor-leading-tone")
    .variants.find((item) => item.definitionId === "minor-cadence");
  const fitted = classicCadence.matches.find((spot) => spot.tuneId === "cadence");
  assert.ok(fitted);
  assert.equal(fitted.bar, 1);
  assert.equal(fitted.landingBeat, 3);
  assert.equal(classicCadence.matches.some((spot) => spot.tuneId === "cadence-break"), false);
  assert.ok(classicCadence.rejectionExamples.some((item) => item.tuneId === "cadence-break" && item.reason === "held-across-change"));

  const classicDominant = report.licks
    .find((lick) => lick.lickId === "classic-dominant-seventh")
    .variants.find((item) => item.definitionId === "dominant-home");
  assert.equal(classicDominant.matches.some((spot) => spot.tuneId === "alt"), false);
  assert.ok(classicDominant.rejectionExamples.some((item) => item.reason === "altered-quality"));
});

test("application harmony labels real variants without becoming a fallback match", async () => {
  const { describeApplicationHarmony } = await import("./application-harmony.js");
  const { LICKS, FRAGMENTS } = await import("./registry.js");
  const { workbookApplicationDefinitions } = await import("./workbook-applications.js");
  const definition = workbookApplicationDefinitions(LICKS, FRAGMENTS)
    .find((item) => item.lickId === "cmar" && item.id === "minor-home");
  const report = createCoverageReport({
    tunes: [{
      id: "static",
      title: "Static minor",
      meter: "4/4",
      bars: [{ chords: [chord(0, "minormaj7")] }, { chords: [chord(0, "minor7")] }],
    }],
    definitions: [{ ...definition, sourceKind: "workbook" }],
    licks: [{ lickId: "cmar", name: "Cry Me a River", origins: ["library"], lick: LICKS.find((lick) => lick.id === "cmar") }],
    describeHarmony: describeApplicationHarmony,
    exampleLimit: 5,
  });
  const variantReport = report.licks[0].variants[0];
  assert.match(variantReport.harmony.compact, /\//);
  assert.equal(variantReport.matches.length, 1);
  assert.equal(variantReport.matches[0].bar, 2);
  assert.equal(variantReport.rejectionExamples.some((item) => item.reason === "altered-quality"), true);
  const text = formatCoverageReport(report, { placementLimit: 5 });
  assert.match(text, /landing bar 2 beat/);
  assert.match(text, /cmar/);
});

test("cut time shares the four-quarter grid; alternate changes and raw suffixes do not match", () => {
  const cut = normalizeCompiledTune({
    id: "cut",
    title: "Cut",
    bars: [{ timeSignature: "2/2", chords: [chord(0, "dominant7", 2), chord(0, "dominant7", 2)] }],
  });
  assert.equal(cut.ok, true);
  assert.equal(auditVariant(cut.form, variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }],
    [note(0, 4)],
  )).matches.length, 1);

  const alternate = normalizeCompiledTune({
    id: "alt-change",
    title: "Alternate",
    bars: [{ chords: [{ intervalFromTonic: 0, quality: "major7", durationBeats: 4, alt: { intervalFromTonic: 0, quality: "minor7" } }] }],
  });
  assert.equal(auditVariant(alternate.form, minorPhrase).matches.length, 0);

  const raw = normalizeCompiledTune({
    id: "raw",
    title: "Raw suffix",
    bars: [{ chords: [{ intervalFromTonic: 0, suffix: "69", durationBeats: 4 }] }],
  });
  assert.equal(raw.ok, true);
  assert.equal(auditVariant(raw.form, variant(
    [{ root: 0, family: "dominant", beats: 4 }],
    [note(0, 2)],
  )).rejections[0].reason, "suffix-clash");

  const slash = normalizeCompiledTune({
    id: "slash",
    title: "Slash",
    bars: [
      { chords: [{ intervalFromTonic: 0, quality: "dominant7", suffix: "7", durationBeats: 4, slashIntervalFromTonic: 1 }] },
      { chords: [{ intervalFromTonic: 0, quality: "dominant7", suffix: "7", durationBeats: 4, slashIntervalFromTonic: 4 }] },
    ],
  });
  const plainDominant = variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }],
    [note(0, 2)],
  );
  const slashAudit = auditVariant(slash.form, plainDominant);
  assert.equal(slashAudit.matches.some((spot) => spot.bar === 1), false);
  assert.ok(slashAudit.rejections.some((item) => item.bar === 1 && item.reason === "slash-bass"));
  assert.ok(slashAudit.matches.some((spot) => spot.bar === 2));
});

test("endings and navigation from the importer are not played as adjacent bars", () => {
  const endings = normalizeCompiledTune({
    id: "ends",
    title: "Endings",
    sections: [{
      bars: [
        { chords: [chord(0, "dominant7")] },
        { ending: 1, chords: [chord(0, "dominant7")] },
        { repeatEnd: true, chords: [chord(0, "dominant7")] },
        { ending: 2, chords: [chord(0, "dominant7")] },
      ],
    }],
  });
  const held = variant([{ root: 0, family: "dominant", beats: 16, qualities: ["dominant7"] }], [note(0, 13)]);
  const fitted = variant([{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }], [note(0, 4)]);
  const crossed = auditVariant(endings.form, held);
  assert.ok(crossed.rejections.some((item) => item.reason === "ending"));
  assert.equal(crossed.matches.length, 0);
  const inside = auditVariant(endings.form, fitted);
  assert.ok(inside.matches.some((spot) => spot.bar === 1));
  assert.ok(inside.matches.some((spot) => spot.bar === 4));
  assert.equal(inside.matches.some((spot) => spot.bar === 3), false);

  const fine = normalizeCompiledTune({
    id: "fine",
    title: "Fine",
    sections: [{
      bars: [
        { chords: [chord(0, "major7")], navigation: "Fine", finalBar: true },
        { coda: true, chords: [chord(0, "major7")] },
      ],
    }],
  });
  const longMajor = variant([{ root: 0, family: "major", beats: 8 }], [note(0, 5)]);
  const shortMajor = variant([{ root: 0, family: "major", beats: 4 }], [note(0, 2)]);
  assert.ok(auditVariant(fine.form, longMajor).rejections.some((item) => item.reason === "navigation"));
  assert.equal(auditVariant(fine.form, longMajor).matches.length, 0);
  assert.ok(auditVariant(fine.form, shortMajor).matches.some((spot) => spot.bar === 1 && spot.landingBar === 1));
});

test("compiled Jazz 1460 keeps local matches and refuses written ending jumps", async () => {
  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  assert.equal(COMPILED_TUNES.length, 1460);
  let scannable = 0;
  let otherBars = 0;
  for (const tune of COMPILED_TUNES) {
    const prepared = normalizeCompiledTune(tune);
    assert.equal(prepared.ok, true, tune.title);
    scannable += 1;
    otherBars += prepared.otherMeterBars;
  }
  assert.equal(scannable, 1460);
  assert.ok(otherBars > 100, otherBars);

  const blues = normalizeCompiledTune(COMPILED_TUNES.find((tune) => tune.title === "502 Blues"));
  assert.ok(blues.otherMeterBars > 0);
  const waltzHits = auditVariant(blues.form, minorPhrase);
  assert.ok(waltzHits.matches.some((spot) => spot.bar === 1 && spot.landingBar === 1 && spot.beatOffset === 0));

  const tuneUp = normalizeCompiledTune(COMPILED_TUNES.find((tune) => tune.title === "Tune Up"));
  const across = variant([{ root: 0, family: "dominant", beats: 8, qualities: ["dominant7"] }], [note(0, 6)]);
  const inside = variant([{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }], [note(0, 2)]);
  const jump = auditVariant(tuneUp.form, across);
  assert.ok(jump.rejections.some((item) => item.bar === 16 && item.reason === "ending"));
  assert.equal(jump.matches.some((spot) => spot.bar === 16), false);
  assert.ok(auditVariant(tuneUp.form, inside).matches.some((spot) => spot.bar === 16));

  const alice = normalizeCompiledTune(COMPILED_TUNES.find((tune) => tune.title === "Alice In Wonderland"));
  const throughFine = variant([{ root: 0, family: "major", beats: 8 }], [note(0, 7)]);
  const aliceAudit = auditVariant(alice.form, throughFine);
  assert.ok(aliceAudit.rejections.some((item) => item.reason === "navigation" && item.bar >= 17 && item.bar <= 18));

  const mixed = normalizeCompiledTune(COMPILED_TUNES.find((tune) => tune.title === "Ahmid-6"));
  const whole = variant([{ root: 0, family: "minor", beats: 4, qualities: ["minor7"] }], [note(0, 4)]);
  assert.ok(auditVariant(mixed.form, whole).matches.some((spot) => spot.bar === 1));
  assert.equal(auditVariant(mixed.form, whole).matches.some((spot) => spot.bar === 31), false);
});

test("live startup files do not import the catalog matcher", async () => {
  const files = ["js/registry.js", "js/app.js", "js/app-home.js", "js/practice-ui.js", "index.html", "js/practice-catalog.js"];
  for (const file of files) {
    const source = await readFile(path.join(root, file), "utf8");
    assert.doesNotMatch(source, /ireal-tunes|COMPILED_TUNES/, file);
    if (file === "js/practice-catalog.js") {
      assert.doesNotMatch(source, /^\s*import\s[\s\S]*?\bfrom\s+["'][^"']*catalog-match/m, file);
      assert.match(source, /import\(\s*["']\.\/catalog-match\.js["']\s*\)/);
      continue;
    }
    assert.doesNotMatch(source, /catalog-match/, file);
  }
  const matcher = await readFile(path.join(root, "js/catalog-match.js"), "utf8");
  const shim = await readFile(path.join(root, "tools/catalog-match.mjs"), "utf8");
  assert.doesNotMatch(matcher, /ireal-tunes|classic-vocabulary/);
  assert.doesNotMatch(shim, /ireal-tunes|classic-vocabulary/);
});

test("coverage CLI scans an injected catalog and refuses a missing one", async () => {
  const sample = path.join(root, "tools/fixtures/compiled-tunes-sample.js");
  const { stdout, stderr } = await execFileAsync(process.execPath, [
    path.join(root, "tools/catalog-coverage.mjs"),
    "--catalog",
    sample,
    "--json",
    "--examples",
    "2",
  ], { cwd: root, maxBuffer: 32 * 1024 * 1024 });
  assert.equal(stderr, "");
  const report = JSON.parse(stdout);
  assert.equal(report.scannableTuneCount, 4);
  assert.equal(report.skippedTunes.length, 0);
  assert.ok(report.otherMeterBars > 0);
  assert.ok(report.unmatchedVariantCount > 0);
  assert.ok(report.licks.every((lick) => lick.lickId));
  const spots = report.licks.flatMap((lick) => lick.variants.flatMap((variant) => variant.matches));
  assert.ok(spots.some((spot) => spot.tuneId === "minor-vamp" && Number.isFinite(spot.landingBar)));
  assert.ok(report.licks.some((lick) => lick.variants.some((variant) => variant.spotCount > variant.matches.length)));
  assert.ok(report.licks.some((lick) => lick.variants.some((variant) => (
    variant.rejectionExamples.some((item) => item.reason === "altered-quality" && item.tuneId === "altered-turnaround")
  ))));

  const missing = await execFileAsync(process.execPath, [
    path.join(root, "tools/catalog-coverage.mjs"),
    "--catalog",
    path.join(root, "catalog/does-not-exist.js"),
  ], { cwd: root }).then(() => {
    throw new Error("missing catalog should fail");
  }, (error) => error);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /COMPILED_TUNES/);
  assert.match(missing.stderr, /No fallback/);
});

test("coverage --full lists every placement and the default stays capped", async () => {
  const sample = path.join(root, "tools/fixtures/compiled-tunes-sample.js");
  const script = path.join(root, "tools/catalog-coverage.mjs");
  const run = (args) => execFileAsync(process.execPath, [script, ...args], { cwd: root, maxBuffer: 32 * 1024 * 1024 });
  const variantsOf = (report) => report.licks.flatMap((lick) => lick.variants);

  const full = JSON.parse((await run(["--full", "--examples", "1", "--catalog", sample, "--json"])).stdout);
  assert.equal(full.matchLimit, null);
  assert.equal(full.exampleLimit, 1);
  const fullVariants = variantsOf(full);
  assert.ok(fullVariants.some((variant) => variant.spotCount > 1));
  for (const variant of fullVariants) {
    assert.equal(variant.matches.length, variant.spotCount, `${variant.definitionId}`);
    const reasons = new Set(variant.rejectionExamples.map((item) => item.reason));
    assert.ok(variant.rejectionExamples.length <= reasons.size);
  }
  const fullText = (await run(["--full", "--examples", "1", "--catalog", sample])).stdout;
  assert.doesNotMatch(fullText, /… \d+ more/);

  const bounded = JSON.parse((await run(["--catalog", sample, "--json"])).stdout);
  assert.equal(bounded.exampleLimit, 3);
  assert.equal(bounded.matchLimit, 3);
  for (const variant of variantsOf(bounded)) {
    assert.equal(variant.matches.length, Math.min(variant.spotCount, 3));
  }
  const capped = JSON.parse((await run(["--examples", "1", "--catalog", sample, "--json"])).stdout);
  assert.ok(variantsOf(capped).some((variant) => variant.spotCount > variant.matches.length && variant.matches.length === 1));
});

test("shared suffix table is the importer lookup and leaves compiled charts unchanged", async () => {
  const { IREAL_SUFFIX_QUALITY, qualityForIrealSuffix } = await import("../tools/ireal-suffixes.mjs");
  const { compileSong, decodePlaylistLink, fingerprintTunes } = await import("../tools/import-ireal.mjs");
  const expected = {
    "": "major",
    "-": "minor",
    "7": "dominant7",
    "-7": "minor7",
    "^7": "major7",
    h7: "halfdim7",
    "-7b5": "minor7b5",
    o7: "diminished7",
    "6": "major6",
    "-6": "minor6",
    "7b9": "dominant7b9",
    "7#9": "dominant7s9",
    "7#11": "dominant7s11",
    "7b13": "dominant7b13",
    "7#5": "dominant7s5",
    "7alt": "dominant7alt",
    "9": "dominant9",
    "7sus": "dominant7sus",
    "-^7": "minormaj7",
    "-11": "minor11",
    "-b6": "minorb6",
    "^7b5": "major7b5",
    maj7b5: "major7b5",
  };
  assert.deepEqual(Object.keys(IREAL_SUFFIX_QUALITY).sort(), Object.keys(expected).sort());
  for (const [suffix, quality] of Object.entries(expected)) {
    assert.equal(qualityForIrealSuffix(suffix), quality, suffix);
    assert.equal(IREAL_SUFFIX_QUALITY[suffix], quality, suffix);
  }
  for (const suffix of ["69", "13", "^7#11", "h"]) {
    assert.equal(qualityForIrealSuffix(suffix), undefined, suffix);
  }
  const tableSource = await readFile(path.join(root, "js/ireal-suffixes.js"), "utf8");
  const tableShim = await readFile(path.join(root, "tools/ireal-suffixes.mjs"), "utf8");
  assert.doesNotMatch(tableSource, /node:|process\.|child_process|node:fs/);
  assert.doesNotMatch(tableShim, /node:|process\.|child_process|node:fs/);
  assert.match(tableShim, /ireal-suffixes\.js/);
  const importer = await readFile(path.join(root, "tools/import-ireal.mjs"), "utf8");
  assert.match(importer, /qualityForIrealSuffix/);
  assert.doesNotMatch(importer, /const QUALITY_IDS/);
  const matcher = await readFile(path.join(root, "js/catalog-match.js"), "utf8");
  assert.match(matcher, /qualityForIrealSuffix/);
  assert.doesNotMatch(matcher, /CANONICAL_SUFFIX/);

  const walkin = "irealbook://A%20Walkin%20Thing=Carter%20Benny=Medium%20Swing=D-=n={*AT44D-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7%2C%7CY%7ClD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CN1D-/F%20sEh%2CA7%7D%20Y%7CN2sD-%2CG-%2ClD-%20%5D%5B*BC-7%20F7%20%7CBb%5E7%20%7CC-7%20F7%20%7CBb%5E7%20n%20%7C%7CC-7%20F7%20%7CBb%5E7%20%7CB-7%20E7%20%7CA7%2Cp%2Cp%2Cp%2C%5D%5B*AD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7%2C%7C%7ClD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7Z";
  const blue = (await readFile(path.join(root, "tools/fixtures/blue-bossa.irealb"), "utf8")).trim();
  const tunes = [
    compileSong(decodePlaylistLink(walkin).songs[0], "example"),
    compileSong(decodePlaylistLink(blue).songs[0], "example"),
  ];
  assert.equal(fingerprintTunes(tunes), "ac37fde4ee3b366d323a803dca92e484e7c66658448f900b69825f976f28a2b3");
  const visit = (chord) => {
    if (!chord || !("suffix" in chord)) return;
    const mapped = qualityForIrealSuffix(chord.suffix);
    if (mapped) assert.equal(chord.quality, mapped, chord.suffix);
    else assert.equal(Object.hasOwn(chord, "quality"), false, chord.suffix);
    visit(chord.alt);
  };
  for (const tune of tunes) {
    for (const bar of tune.sections.flatMap((section) => section.bars)) {
      for (const chord of bar.chords) visit(chord);
    }
  }
});

test("builders stamp provenance only when a catalog scan asks for it", async () => {
  const { LICKS, FRAGMENTS } = await import("./registry.js");
  const { workbookApplicationDefinitions } = await import("./workbook-applications.js");
  const { extendedApplicationDefinitions } = await import("./extended-applications.js");
  const workbook = workbookApplicationDefinitions(LICKS, FRAGMENTS);
  const workbookMarked = workbookApplicationDefinitions(LICKS, FRAGMENTS, { provenance: true });
  const extended = extendedApplicationDefinitions(LICKS, FRAGMENTS);
  const extendedMarked = extendedApplicationDefinitions(LICKS, FRAGMENTS, { provenance: true });
  const dropKind = (definitions) => definitions.map((definition) => {
    const copy = { ...definition };
    delete copy.sourceKind;
    return copy;
  });
  assert.equal(workbook.every((definition) => definition.sourceKind == null), true);
  assert.equal(extended.every((definition) => definition.sourceKind == null), true);
  assert.equal(workbookMarked.every((definition) => definition.sourceKind === "workbook"), true);
  assert.equal(extendedMarked.every((definition) => definition.sourceKind === "extended"), true);
  assert.deepEqual(dropKind(workbookMarked), workbook);
  assert.deepEqual(dropKind(extendedMarked), extended);
  const collected = collectPracticeDefinitions({
    licks: LICKS,
    fragments: FRAGMENTS,
    customEntries: [],
    classicEntries: [],
  });
  const cmar = collected.definitions.filter((definition) => definition.lickId === "cmar");
  assert.ok(cmar.some((definition) => definition.id === "minor-home" && definition.sourceKind === "workbook"));
  assert.ok(cmar.some((definition) => definition.id === "halfdim" && definition.sourceKind === "extended"));
});

test("opt-in harmony scan labels a placement and lesson helpers do not load the matcher", async () => {
  const harmonySource = await readFile(path.join(root, "js/application-harmony.js"), "utf8");
  const splitAt = harmonySource.indexOf("export async function scanCatalogCoverage");
  assert.ok(splitAt > 0);
  assert.doesNotMatch(harmonySource.slice(0, splitAt), /catalog-match|ireal-tunes|COMPILED_TUNES/);
  assert.match(harmonySource.slice(splitAt), /import\(\s*["']\.\/catalog-match\.js["']\s*\)/);
  const coverage = await readFile(path.join(root, "tools/catalog-coverage.mjs"), "utf8");
  assert.match(coverage, /scanCatalogCoverage/);
  assert.doesNotMatch(coverage, /matchCatalog/);

  const script = `
    import { registerHooks } from "node:module";
    const counts = { scanner: 0 };
    registerHooks({
      load(url, context, nextLoad) {
        const href = String(url);
        if (href.includes("catalog-match.js") || href.includes("catalog-match.mjs") || href.includes("ireal-tunes")) counts.scanner += 1;
        return nextLoad(url, context);
      },
    });
    const harmony = await import("./js/application-harmony.js");
    const { getKey } = await import("./js/music.js");
    harmony.describeApplicationHarmony();
    harmony.formatSessionApplicationLabel(null);
    harmony.formatSessionApplicationLabel({ label: "Plain" });
    harmony.groupChartApplications([]);
    harmony.findDefinitionVariant("cmar:minor-home", "original");
    harmony.describeChartApplicationChoice({ concertKey: getKey("C") });
    const before = counts.scanner;
    const input = {
      tunes: [{
        id: "static",
        title: "Static minor",
        meter: "4/4",
        bars: [
          { chords: [{ intervalFromTonic: 0, quality: "minormaj7", durationBeats: 4 }] },
          { chords: [{ intervalFromTonic: 0, quality: "minor7", durationBeats: 4 }] },
        ],
      }],
      definitions: [{
        lickId: "cmar",
        id: "minor-home",
        label: "Minor home",
        sourceKind: "workbook",
        variants: [{
          id: "original",
          label: "Original",
          pickupBeats: 0,
          pattern: [{ root: 0, family: "minor", beats: 4, qualities: ["minor7"] }],
          elements: [{ type: "note", interval: 0, beats: 1 }],
        }],
      }],
      licks: [{ lickId: "cmar", name: "Cry Me a River", origins: ["library"], lick: null }],
      exampleLimit: 5,
    };
    const report = await harmony.scanCatalogCoverage(input);
    const silent = await harmony.scanCatalogCoverage({ ...input, harmony: false });
    const labeled = report.licks[0].variants[0];
    const unlabeled = silent.licks[0].variants[0];
    console.log(JSON.stringify({
      before,
      after: counts.scanner,
      compact: labeled.harmony && labeled.harmony.compact,
      bar: labeled.matches.map((spot) => spot.bar),
      altered: labeled.rejectionExamples.some((item) => item.reason === "altered-quality"),
      silentHarmony: unlabeled.harmony,
      silentBar: unlabeled.matches.map((spot) => spot.bar),
    }));
  `;
  const { stdout, stderr } = await execFileAsync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: root,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(stderr, "");
  const result = JSON.parse(stdout);
  assert.equal(result.before, 0);
  assert.ok(result.after > 0);
  assert.equal(result.compact, "1m / m7");
  assert.deepEqual(result.bar, [2]);
  assert.equal(result.altered, true);
  assert.equal(result.silentHarmony, null);
  assert.deepEqual(result.silentBar, [2]);
});

test("a chord change between split pickup notes is rejected", async () => {
  const split = variant(
    [{ root: 0, family: "minor", beats: 4, qualities: ["minor7", "minor6", "minor"] }],
    [note(0, 0.5), { type: "rest", beats: 0.5 }, note(2, 0.5), note(0, 2)],
    { pickupBeats: 1.5 },
  );
  const changed = formOf(
    [chord(0, "dominant7", 3), chord(11, "dominant7", 1)],
    [chord(0, "minor7")],
  );
  const crossed = auditVariant(changed, split);
  assert.equal(crossed.matches.some((spot) => spot.bar === 2), false);
  const hit = crossed.rejections.find((item) => item.bar === 2 && item.reason === "pickup-across-change");
  assert.ok(hit);
  assert.match(hit.detail, /→/);

  const clean = formOf([chord(0, "dominant7")], [chord(0, "minor7")]);
  assert.ok(auditVariant(clean, split).matches.some((spot) => spot.bar === 2));

  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  const { CUSTOM_LICKS } = await import("./licks/custom-licks.js");
  const alone = normalizeCompiledTune(COMPILED_TUNES.find((tune) => tune.title === "Alone Too Long"));
  const lotus = CUSTOM_LICKS.find((entry) => entry.lick.id === "lotus-inspired");
  const minorHome = lotus.practiceDefinitions(lotus.lick).find((definition) => definition.id === "minor-home");
  const audit = auditVariant(alone.form, minorHome.variants[0]);
  assert.equal(audit.matches.some((spot) => spot.bar === 13), false);
  assert.ok(audit.rejections.some((item) => item.bar === 13 && item.reason === "pickup-across-change"));
});

test("direct form audits inherit the form meter and the previous bar meter", () => {
  const four = variant(
    [{ root: 0, family: "minor", beats: 4, qualities: ["minor7"] }],
    [note(0, 4)],
  );
  const three = variant(
    [{ root: 0, family: "minor", beats: 3, qualities: ["minor7"] }],
    [note(0, 3)],
  );
  for (const field of ["meter", "timeSignature"]) {
    const form = {
      [field]: "3/4",
      bars: [{ chords: [{ intervalFromTonic: 0, quality: "minor7" }] }],
    };
    const over = auditVariant(form, four);
    assert.equal(over.matches.length, 0, field);
    assert.equal(over.rejections[0].reason, "insufficient-duration", field);
    assert.equal(auditVariant(form, three).matches.length, 1, field);
  }

  const inherited = {
    bars: [
      { timeSignature: "3/4", chords: [{ intervalFromTonic: 0, quality: "minor7" }] },
      { chords: [{ intervalFromTonic: 0, quality: "dominant7" }] },
    ],
  };
  const fourDominant = variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }],
    [note(0, 4)],
  );
  const threeDominant = variant(
    [{ root: 0, family: "dominant", beats: 3, qualities: ["dominant7"] }],
    [note(0, 3)],
  );
  assert.equal(auditVariant(inherited, fourDominant).matches.some((spot) => spot.bar === 2), false);
  assert.ok(auditVariant(inherited, threeDominant).matches.some((spot) => spot.bar === 2));
  assert.ok(auditVariant(inherited, three).matches.some((spot) => spot.bar === 1));
});

test("written extensions count as slash-bass chord tones and alien basses do not", async () => {
  const minor11 = variant(
    [{ root: 0, family: "minor", beats: 3, qualities: ["minor11"] }],
    [note(0, 2)],
  );
  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  const song = normalizeCompiledTune(COMPILED_TUNES.find((tune) => tune.title === "Everybody's Song But My Own"));
  const placed = auditVariant(song.form, minor11);
  assert.ok(placed.matches.some((spot) => spot.bar === 22));
  assert.ok(placed.matches.some((spot) => spot.bar === 24));
  assert.equal(placed.rejections.some((item) => (item.bar === 22 || item.bar === 24) && item.reason === "slash-bass"), false);

  const alien = (quality, suffix, slash, family) => auditVariant({
    bars: [{ chords: [{ intervalFromTonic: 0, quality, suffix, durationBeats: 4, slashIntervalFromTonic: slash }] }],
  }, variant(
    [{ root: 0, family, beats: 4, qualities: [quality] }],
    [note(0, 2)],
  ));
  assert.equal(alien("major7", "^7", 2, "major").rejections[0].reason, "slash-bass");
  assert.equal(alien("minor7", "-7", 11, "minor").rejections[0].reason, "slash-bass");
  assert.equal(alien("dominant7", "7", 6, "dominant").rejections[0].reason, "slash-bass");
  assert.equal(alien("minor11", "-11", 5, "minor").matches.length, 1);
  assert.equal(alien("dominant9", "9", 2, "dominant").matches.length, 1);
  assert.equal(alien("dominant7b9", "7b9", 1, "dominant").matches.length, 1);
  assert.equal(alien("dominant7s11", "7#11", 6, "dominant").matches.length, 1);
});

test("an unreadable bar keeps the source bar number of later placements", () => {
  const form = {
    bars: [
      { chords: [{ intervalFromTonic: 0, quality: "major7" }, { intervalFromTonic: 7, quality: "dominant7" }] },
      { chords: [chord(0, "minor7")] },
    ],
  };
  const audit = auditVariant(form, minorPhrase);
  assert.deepEqual(audit.matches.map((spot) => [spot.bar, spot.landingBar, spot.releaseBar]), [[2, 2, 2]]);

  const rejected = auditVariant(form, variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7"] }],
    [note(0, 2)],
  ));
  assert.equal(rejected.matches.length, 0);
  assert.ok(rejected.rejections.some((item) => item.bar === 2 && item.reason === "quality-clash"));
  assert.equal(rejected.rejections.some((item) => item.bar === 1), false);
});

test("family matching ignores omitted qualities and still places on the rest of the tune", async () => {
  assert.equal(chordFamily(undefined), null);
  assert.equal(chordFamily(""), null);
  assert.equal(chordFamily("minor7"), "minor");

  const probe = variant([{ root: 0, family: "minor", beats: 4 }], [note(0, 2)]);
  const mixed = {
    bars: [
      { chords: [{ intervalFromTonic: 0, suffix: "^7#5", durationBeats: 4 }] },
      { chords: [{ intervalFromTonic: 0, quality: "minor7", durationBeats: 4 }] },
    ],
  };
  assert.deepEqual(matchApplication(mixed, probe).map((spot) => spot.bar), [2]);

  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  const blues = COMPILED_TUNES.find((tune) => tune.title === "502 Blues");
  const bluesSpots = matchApplication({ bars: tuneFormBars(blues) }, probe);
  assert.ok(bluesSpots.length > 0);
  for (const tune of COMPILED_TUNES) {
    const spots = matchApplication({ bars: tuneFormBars(tune) }, probe);
    assert.ok(Array.isArray(spots), tune.title);
  }
});

test("coverage JSON streaming matches formatted JSON for an injected writer and a file", async () => {
  const { runCoverage } = await import("../tools/catalog-coverage.mjs");
  const sample = path.join(root, "tools/fixtures/compiled-tunes-sample.js");
  const chunks = [];
  const injected = await runCoverage(["--catalog", sample, "--json", "--examples", "1"], {
    stdout: (text) => chunks.push(String(text)),
    stderr: () => {},
  });
  assert.equal(injected.exitCode, 0);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0], JSON.stringify(injected.report, null, 2));

  const out = path.join(tmpdir(), `duojazz-coverage-${process.pid}.json`);
  try {
    const written = await runCoverage(["--catalog", sample, "--out", out, "--examples", "1"], {
      stdout: () => {},
      stderr: () => {},
    });
    assert.equal(written.exitCode, 0);
    assert.equal(await readFile(out, "utf8"), `${JSON.stringify(written.report, null, 2)}\n`);
  } finally {
    await rm(out, { force: true });
  }
});

test("a held pickup across a written chord change is rejected even when both qualities are allowed", () => {
  const heldAcross = variant(
    [{ root: 0, family: "minor", beats: 4, qualities: ["minor6", "minor7"] }],
    [note(0, 0.5), note(2, 1), note(3, 1)],
    { pickupBeats: 1 },
  );
  const changed = formOf([chord(0, "minor6")], [chord(0, "minor7")]);
  const audit = auditVariant(changed, heldAcross);
  assert.equal(audit.matches.some((spot) => spot.bar === 2), false);
  assert.ok(audit.rejections.some((item) => item.bar === 2 && item.reason === "pickup-held-across-change"));

  const multiSlot = variant(
    [
      { root: 0, family: "minor", beats: 4, qualities: ["minor6", "minor7"] },
      { root: 5, family: "dominant", beats: 4, qualities: ["dominant7"] },
    ],
    [note(0, 0.5), note(2, 1), note(3, 4.5)],
    { pickupBeats: 1 },
  );
  const heldSame = formOf([chord(0, "minor7")], [chord(0, "minor7")], [chord(5, "dominant7")]);
  assert.ok(auditVariant(heldSame, multiSlot).matches.some((spot) => spot.bar === 2));
});

test("an unreadable bar preserves its span so release coordinates never go negative", () => {
  const form = {
    bars: [
      { chords: [chord(0, "minor7")] },
      { chords: [] },
      { chords: [chord(0, "minor7")] },
    ],
  };
  const fourBeat = variant(
    [{ root: 0, family: "minor", beats: 4, qualities: ["minor7"] }],
    [note(0, 4)],
  );
  const audit = auditVariant(form, fourBeat);
  assert.equal(audit.matches.length, 2);
  assert.deepEqual(
    { bar: audit.matches[0].bar, releaseBar: audit.matches[0].releaseBar, releaseBeat: audit.matches[0].releaseBeat },
    { bar: 1, releaseBar: 2, releaseBeat: 1 },
  );
  assert.deepEqual(
    { bar: audit.matches[1].bar, releaseBar: audit.matches[1].releaseBar, releaseBeat: audit.matches[1].releaseBeat },
    { bar: 3, releaseBar: 3, releaseBeat: 5 },
  );
});

test("a meter change on an unreadable bar still carries forward to later bars", () => {
  const form = {
    meter: "4/4",
    bars: [
      { chords: [chord(0, "major7")] },
      { timeSignature: "3/4", chords: [{ intervalFromTonic: 0, quality: "major7" }, { intervalFromTonic: 7, quality: "dominant7" }] },
      { chords: [{ intervalFromTonic: 0, quality: "minor7" }] },
    ],
  };
  const fourBeat = variant(
    [{ root: 0, family: "minor", beats: 4, qualities: ["minor7"] }],
    [note(0, 4)],
  );
  const threeBeat = variant(
    [{ root: 0, family: "minor", beats: 3, qualities: ["minor7"] }],
    [note(0, 3)],
  );
  const directOver = auditVariant(form, fourBeat);
  assert.equal(directOver.matches.length, 0);
  assert.ok(directOver.rejections.some((item) => item.bar === 3 && item.reason === "insufficient-duration"));
  assert.deepEqual(auditVariant(form, threeBeat).matches.map((spot) => spot.bar), [3]);

  const normalized = normalizeCompiledTune({
    id: "meter-carry",
    title: "Meter carry",
    meter: "4/4",
    sections: [{ label: "A", bars: form.bars }],
  });
  assert.equal(normalized.ok, true);
  assert.equal(auditVariant(normalized.form, fourBeat).matches.length, 0);
  assert.deepEqual(auditVariant(normalized.form, threeBeat).matches.map((spot) => spot.bar), [3]);

  const missingChordsForm = {
    meter: "4/4",
    bars: [
      { chords: [chord(0, "major7")] },
      { timeSignature: "3/4" },
      { chords: [{ intervalFromTonic: 0, quality: "minor7" }] },
    ],
  };
  assert.equal(auditVariant(missingChordsForm, fourBeat).matches.length, 0);
  assert.deepEqual(auditVariant(missingChordsForm, threeBeat).matches.map((spot) => spot.bar), [3]);

  const normalizedMissing = normalizeCompiledTune({
    id: "meter-carry-missing-chords",
    title: "Meter carry missing chords",
    meter: "4/4",
    sections: [{ label: "A", bars: missingChordsForm.bars }],
  });
  assert.equal(normalizedMissing.ok, true);
  assert.deepEqual(normalizedMissing.form.chart.barSpans.map((span) => span.beats), [4, 3, 3]);
  assert.equal(auditVariant(normalizedMissing.form, fourBeat).matches.length, 0);
  assert.deepEqual(auditVariant(normalizedMissing.form, threeBeat).matches.map((spot) => spot.bar), [3]);
});

test("slash-bass membership uses quality-specific tones and rejects natural 5th under 7alt", () => {
  const altVariant = variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7alt"] }],
    [note(0, 2)],
  );
  const natFifth = auditVariant({
    bars: [{ chords: [{ intervalFromTonic: 0, quality: "dominant7alt", suffix: "7alt", durationBeats: 4, slashIntervalFromTonic: 7 }] }],
  }, altVariant);
  assert.equal(natFifth.matches.length, 0);
  assert.equal(natFifth.rejections[0].reason, "slash-bass");

  const altFifth = auditVariant({
    bars: [{ chords: [{ intervalFromTonic: 0, quality: "dominant7alt", suffix: "7alt", durationBeats: 4, slashIntervalFromTonic: 6 }] }],
  }, altVariant);
  assert.equal(altFifth.matches.length, 1);

  const b13Variant = variant(
    [{ root: 0, family: "dominant", beats: 4, qualities: ["dominant7b13"] }],
    [note(0, 2)],
  );
  const b13NatFifth = auditVariant({
    bars: [{ chords: [{ intervalFromTonic: 0, quality: "dominant7b13", suffix: "7b13", durationBeats: 4, slashIntervalFromTonic: 7 }] }],
  }, b13Variant);
  assert.equal(b13NatFifth.matches.length, 0);
  assert.equal(b13NatFifth.rejections[0].reason, "slash-bass");
});
