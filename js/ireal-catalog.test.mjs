import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMPILED_TUNES, CORPUS } from "../catalog/ireal-tunes.js";
import { chartGrid, chartTuneRow } from "./charts.js";
import { displayKey, getKey } from "./music.js";
import { formTimeline, matchApplication } from "./practice-catalog.js";
import { deriveTuneForms, tuneFormBars, tuneFormId } from "./tunes.js";
import { INSTRUMENTS } from "./instruments.js";
import { TWELVE_KEY_IDS } from "./session.js";
import {
  compileSong,
  decodePlaylistBody,
  decodePlaylistLink,
  fingerprintTunes,
  jazz1460FromText,
  keyInfo,
  parseChart,
  playlistsFromText,
  prepareMusic,
  unscramble,
} from "../tools/import-ireal.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const FORUM_THREAD = "https://forums.irealpro.com/threads/jazz-1460-standards.12753/";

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

function tuneNamed(title) {
  const tune = COMPILED_TUNES.find((item) => item.title === title);
  assert.ok(tune, title);
  return tune;
}

function chordNames(tune, options) {
  return chartGrid(tune, options).rows.flatMap((row) => row.bars.flatMap((bar) => bar.chords.map((chord) => chord.name)));
}

test("Jazz 1460 corpus count, source checksum, and content checksum", () => {
  assert.equal(CORPUS.playlist, "Jazz 1460");
  assert.equal(CORPUS.tuneCount, 1460);
  assert.equal(COMPILED_TUNES.length, 1460);
  assert.equal(CORPUS.problemCount, 0);
  assert.equal(CORPUS.decodedBytes, 455937);
  assert.equal(CORPUS.decodedSha256, "861a74bd5f908efca0565de032bb60c3bf6ba0fb197782471bd6cd64da92224a");
  assert.equal(CORPUS.contentSha256, "e162e6aad39f56a8894e9ba8709540a6c3d84b63cd02725b06c42b8705863d45");
  assert.equal(fingerprintTunes(COMPILED_TUNES), CORPUS.contentSha256);
  assert.equal(CORPUS.sourceUrl, "https://forums.irealpro.com/threads/jazz-1460-standards.12753/");
  assert.match(CORPUS.lineage, /1410/);
  assert.doesNotMatch(CORPUS.lineage, /1400|2023-05-14|455,946/);
  assert.equal(new Set(COMPILED_TUNES.map((tune) => tune.id)).size, 1460);
  assert.equal(COMPILED_TUNES.some((tune) => tune.problems?.length), false);
  const header = readFileSync(new URL("../catalog/ireal-tunes.js", import.meta.url), "utf8").slice(0, 2200);
  assert.match(header, /node tools\/import-ireal\.mjs <jazz-1460-forum\.html> --playlist "Jazz 1460"/);
  assert.match(header, /--check catalog\/ireal-tunes\.js/);
  assert.doesNotMatch(header, /455,946|2023-05-14/);
  assert.equal(header.includes(EMPTY_SHA256), false);
});

test("every compiled chart has a key, style, composer, and bars whose beats match the meter", () => {
  let bars = 0;
  let primary = 0;
  let inlineAlts = 0;
  let barAlts = 0;
  let zeroDuration = 0;
  let unevenFour = 0;
  for (const tune of COMPILED_TUNES) {
    assert.equal(typeof tune.id, "string");
    assert.equal(typeof tune.title, "string");
    assert.equal(typeof tune.composer, "string");
    assert.equal(typeof tune.style, "string");
    assert.equal(typeof tune.tonicLetter, "string");
    assert.match(tune.source, /Jazz 1460/);
    assert.ok(tune.keyQuality === "major" || tune.keyQuality === "minor");
    let meter = "4/4";
    for (const bar of tune.sections.flatMap((section) => section.bars)) {
      if (bar.timeSignature) meter = bar.timeSignature;
      assert.equal(QUARTER_BEATS[meter] != null, true, `${tune.title} ${meter}`);
      const sum = bar.chords.reduce((total, chord) => total + chord.durationBeats, 0);
      assert.ok(Math.abs(sum - QUARTER_BEATS[meter]) < 1e-6, `${tune.title} ${meter} ${sum}`);
      const fractional = bar.chords.some((chord) => Math.abs(chord.durationBeats % 1) > 1e-6);
      if (meter === "4/4" && fractional) unevenFour += 1;
      for (const chord of bar.chords) {
        if (chord.durationBeats === 0) zeroDuration += 1;
        assert.ok(chord.durationBeats >= 1, `${tune.title} ${chord.durationBeats}`);
      }
      bars += 1;
      primary += bar.chords.length;
      for (const chord of bar.chords) if (chord.alt) inlineAlts += 1;
      barAlts += bar.alternates?.length ?? 0;
    }
  }
  assert.equal(bars, 42229);
  assert.equal(primary, 58505);
  assert.equal(inlineAlts, 584);
  assert.equal(barAlts, 314);
  // Primary chords plus the alternate stored on a chord. Bar alternates are separate.
  // 58,989 is 100 below this sum and is not a stored total.
  assert.equal(primary + inlineAlts, 59089);
  assert.equal(primary + inlineAlts + barAlts, 59403);
  // The five-chord synthetic bar is the overflow fixture. The corpus has no silent chord.
  assert.equal(zeroDuration, 0);
  // Six 4/4 bars have a cell count the half-beat grid cannot land on a beat
  // (Coral, The Intrepid Fox, Ruby My Dear). They are not the 2+2 export shape.
  assert.equal(unevenFour, 6);
});

test("tuneFormBars and deriveTuneForms keep a catalog chart's bar metadata", () => {
  const tune = tuneNamed("Four In One");
  const source = tune.sections.flatMap((section) => section.bars);
  const bars = tuneFormBars(tune);
  assert.equal(bars.length, source.length);
  for (let index = 0; index < bars.length; index += 1) {
    assert.equal(Array.isArray(bars[index].chords), true, tune.title);
    assert.equal(bars[index].chords, source[index].chords);
    assert.deepEqual(bars[index], source[index]);
  }
  const marked = bars.find((bar) => bar.alternates?.length);
  const markedSource = source.find((bar) => bar.alternates?.length);
  assert.ok(marked);
  assert.equal(marked.repeatEnd, markedSource.repeatEnd);
  assert.deepEqual(marked.alternates, markedSource.alternates);
  assert.ok(marked.alternates.length >= 2);

  const brothers = tuneNamed("Four Brothers");
  const brotherSource = brothers.sections.flatMap((section) => section.bars);
  const brotherBars = tuneFormBars(brothers);
  const ending = brotherBars.find((bar) => bar.ending != null);
  const endingSource = brotherSource.find((bar) => bar.ending != null);
  assert.equal(ending.ending, endingSource.ending);
  assert.equal(Array.isArray(ending.chords), true);

  let timed = null;
  for (const chart of COMPILED_TUNES) {
    const hit = chart.sections.flatMap((section) => section.bars).find((bar) => bar.timeSignature && bar.timeSignature !== "4/4");
    if (hit) {
      timed = { chart, signature: hit.timeSignature };
      break;
    }
  }
  assert.ok(timed, "a catalog chart with a non-4/4 bar");
  const kept = tuneFormBars(timed.chart).find((bar) => bar.timeSignature === timed.signature);
  assert.equal(kept.timeSignature, timed.signature);
  assert.equal(Array.isArray(kept.chords), true);

  const form = deriveTuneForms([tune])[tuneFormId(tune.id)];
  assert.deepEqual(form.bars, bars);
  const timeline = formTimeline(form);
  assert.equal(timeline.length, bars.reduce((sum, bar) => sum + bar.chords.length, 0));
  const spots = matchApplication(form, {
    id: "probe",
    pickupBeats: 0,
    pattern: [{ family: "major", root: 0, beats: 1 }],
    elements: [{ type: "note", beats: 1 }],
  });
  assert.equal(Array.isArray(spots), true);
});

test("representative charts keep sections, repeats, endings, slashes, alts, and spellings", () => {
  const blueBossa = chartGrid(tuneNamed("Blue Bossa"));
  assert.equal(blueBossa.composer, "Kenny Dorham");
  assert.equal(blueBossa.style, "Bossa Nova");
  assert.equal(blueBossa.writtenKey, "Cm");
  assert.equal(blueBossa.timeSignature, "4/4");
  assert.deepEqual(chordNames(tuneNamed("Blue Bossa")), [
    "C−7", "C−7", "F−7", "F−7", "Dø7", "G7♭9", "C−7", "C−7",
    "E♭−7", "A♭7", "D♭△7", "D♭△7", "Dø7", "G7♭9", "C−7", "Dø7", "G7♭9",
  ]);
  assert.deepEqual(
    blueBossa.rows.at(-1).bars.at(-1).chords.map((chord) => chord.beats),
    [2, 2],
  );

  const shifted = chartGrid(tuneNamed("Blue Bossa"), { concertKeyId: "D" });
  assert.equal(shifted.rows[0].bars[0].chords[0].name, "D−7");
  const trumpet = chartGrid(tuneNamed("Four"), { instrumentId: "trumpet" });
  assert.equal(trumpet.writtenKey, "F");
  assert.equal(trumpet.rows[0].bars[0].chords[0].name, "F△7");

  const four = chartGrid(tuneNamed("Four"));
  const fourBars = four.rows.flatMap((row) => row.bars);
  assert.equal(fourBars[0].sectionLabel, "A");
  assert.deepEqual(
    fourBars.slice(-8).map((bar) => bar.chords.map((chord) => chord.name).join(" ")),
    ["E♭△7/G", "F♯−7 B7", "F−7", "B♭7", "G−7 G♭−7", "F−7 B♭7", "E♭△7", "E♭△7"],
  );
  assert.deepEqual(
    fourBars.slice(-8).map((bar) => bar.chords.map((chord) => chord.beats)),
    [[4], [2, 2], [4], [4], [2, 2], [2, 2], [4], [4]],
  );
  assert.equal(fourBars.at(-8).chords[0].name, "E♭△7/G");

  const brothers = chartGrid(tuneNamed("Four Brothers"));
  const marked = brothers.rows.flatMap((row) => row.bars).filter((bar) => bar.ending != null || bar.repeatEnd);
  assert.deepEqual(marked.map((bar) => ({
    ending: bar.ending ?? null,
    repeatEnd: bar.repeatEnd,
    names: bar.chords.map((chord) => chord.name).join(" "),
  })), [
    { ending: 1, repeatEnd: false, names: "B♭−7 E♭7" },
    { ending: null, repeatEnd: true, names: "A♭△7 F7" },
    { ending: 2, repeatEnd: false, names: "B♭−7 E♭7" },
  ]);

  const tuneUp = chartGrid(tuneNamed("Tune Up"));
  assert.equal(tuneNamed("Tune Up").key, "Bb");
  assert.equal(tuneUp.writtenKey, "B♭");
  assert.equal(tuneUp.rows[0].bars[0].repeatStart, true);
  assert.equal(tuneUp.rows[0].bars[0].chords[0].name, "E−7");
  assert.ok(tuneUp.rows.flatMap((row) => row.bars).every((bar) => bar.chords.length === 1 && bar.chords[0].beats === 4));

  const coltrane = chartGrid(tuneNamed("26-2"));
  assert.deepEqual(coltrane.rows[0].bars[0].chords.map((chord) => chord.beats), [2, 2]);
  const park = chartGrid(tuneNamed("Central Park West"));
  assert.deepEqual(park.rows[0].bars[0].chords.map((chord) => chord.beats), [2, 1, 1]);
  const endings = tuneUp.rows.flatMap((row) => row.bars).filter((bar) => bar.ending != null);
  assert.deepEqual(endings.map((bar) => bar.ending), [1, 2]);

  const leaves = chartGrid(tuneNamed("Autumn Leaves"));
  assert.equal(leaves.writtenKey, "Gm");
  assert.equal(leaves.rows[0].bars[0].sectionLabel, "A");
  assert.equal(leaves.rows[0].bars[0].repeatStart, true);
  assert.equal(leaves.rows[1].bars[3].repeatEnd, true);
  assert.equal(leaves.rows[1].bars[3].chords[0].name, "G−6");

  const monk = chartGrid(tuneNamed("Four In One"));
  const turnaround = monk.rows.flatMap((row) => row.bars).find((bar) => bar.alternates?.length);
  assert.equal(turnaround.repeatEnd, true);
  assert.deepEqual(turnaround.chords.map((chord) => chord.name), ["E♭6"]);
  assert.deepEqual(turnaround.alternates, ["F−7", "B♭7"]);

  const allTheWay = chordNames(tuneNamed("All The Way")).slice(0, 6);
  assert.deepEqual(allTheWay, ["E♭△7", "G7♭9", "C−7", "F7", "B♭7", "F−7/C"]);
  assert.equal(chordNames(tuneNamed("All The Way")).includes("A♭−6/C♭"), true);

  const narcissus = chartGrid(tuneNamed("Black Narcissus"));
  assert.equal(tuneNamed("Black Narcissus").key, "Ab");
  assert.equal(narcissus.writtenKey, "G♯m");
  assert.equal(narcissus.writtenKeyName, "G♯ minor");
  assert.equal(chordNames(tuneNamed("Black Narcissus")).includes("C♭△7♯11"), true);
  const moved = chartGrid(tuneNamed("Black Narcissus"), { concertKeyId: "A" });
  assert.equal(moved.writtenKey, "Am");

  const day = tuneNamed("Mr. Day");
  assert.equal(day.key, "F#");
  assert.equal(day.keyQuality, "major");
  assert.equal(day.keyLabel, "F♯");
  assert.equal(day.keyName, "F♯ major");
  assert.equal(chartTuneRow(day).key, "F♯");
  assert.equal(chartGrid(day).writtenKey, "F♯");
  assert.equal(chartGrid(day).writtenKeyName, "F♯ major");
  assert.equal(chartGrid(day).rows[0].bars[0].chords[0].name, "F♯13sus");
  const dayInG = chartGrid(day, { concertKeyId: "G" });
  assert.equal(dayInG.writtenKey, "G");
  assert.equal(dayInG.writtenKeyName, "G major");
  assert.equal(dayInG.rows[0].bars[0].chords[0].name, "G13sus");
  const dayTrumpet = chartGrid(day, { instrumentId: "trumpet" });
  assert.equal(dayTrumpet.writtenKey, "A♭");
  assert.equal(dayTrumpet.writtenKeyName, "A♭ major");
  assert.equal(dayTrumpet.rows[0].bars[0].chords[0].name, "A♭13sus");
  assert.equal(chartGrid(day, { instrumentId: "trombone" }).writtenKey, "F♯");

  const blues = chartGrid(tuneNamed("502 Blues"));
  assert.equal(blues.timeSignature, "3/4");
  assert.deepEqual(blues.rows[0].bars.map((bar) => bar.chords[0].beats), [3, 3, 3, 3]);

  const alice = chartGrid(tuneNamed("Alice In Wonderland"));
  assert.equal(alice.rows.flatMap((row) => row.bars).some((bar) => bar.navigation === "Fine"), true);

  const soWhat = chordNames(tuneNamed("So What"));
  assert.equal(soWhat[0], "D−11");
  assert.equal(soWhat[1], "D−11");
  assert.equal(soWhat.filter((name) => name === "E♭−11").length, 8);
});

test("the published Walkin Thing URL keeps repeats, endings, slash chords, alts, and N.C.", () => {
  const playlist = decodePlaylistLink("irealbook://A%20Walkin%20Thing=Carter%20Benny=Medium%20Swing=D-=n={*AT44D-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7%2C%7CY%7ClD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CN1D-/F%20sEh%2CA7%7D%20Y%7CN2sD-%2CG-%2ClD-%20%5D%5B*BC-7%20F7%20%7CBb%5E7%20%7CC-7%20F7%20%7CBb%5E7%20n%20%7C%7CC-7%20F7%20%7CBb%5E7%20%7CB-7%20E7%20%7CA7%2Cp%2Cp%2Cp%2C%5D%5B*AD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7%2C%7C%7ClD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7Z");
  const tune = compileSong(playlist.songs[0], "example");
  tune.id = "walkin";
  tune.tonicLetter = "D";
  const grid = chartGrid(tune);
  const bars = grid.rows.flatMap((row) => row.bars);
  assert.equal(bars[0].sectionLabel, "A");
  assert.equal(bars[0].repeatStart, true);
  assert.equal(bars[0].timeSignature, "4/4");
  assert.deepEqual(bars[0].chords.map((chord) => chord.name), ["D−", "D−/C"]);
  assert.equal(bars[1].chords[1].alt.name, "A7♭9");
  assert.equal(bars[7].ending, 1);
  assert.equal(bars[7].repeatEnd, true);
  assert.equal(bars[8].ending, 2);
  assert.deepEqual(bars[8].chords.map((chord) => chord.name), ["D−", "G−", "D−"]);
  assert.equal(bars[12].chords.map((chord) => chord.name).join(" "), "B♭△7 N.C.");
  assert.deepEqual(bars[16].chords.map((chord) => [chord.name, chord.beats]), [
    ["A7", 1], ["A7", 1], ["A7", 1], ["A7", 1],
  ]);
  assert.equal(tune.problems, undefined);
  assert.deepEqual(bars.map((bar) => bar.chords.map((chord) => chord.beats)), [
    [2, 2], [2, 2], [2, 2], [2, 1, 1],
    [2, 2], [2, 2], [2, 2], [2, 1, 1],
    [1, 1, 2],
    [2, 2], [4], [2, 2], [2, 2],
    [2, 2], [4], [2, 2], [1, 1, 1, 1],
    [2, 2], [2, 2], [2, 2], [2, 1, 1],
    [2, 2], [2, 2], [2, 2], [2, 1, 1],
  ]);
});

/**
 * Cell substitutions copied from ireal-renderer be5bee0, not from prepareMusic.
 * https://github.com/daumling/ireal-renderer/blob/be5bee0b37afd2ee5c31efbf0deadd34c5d88d2e/src/ireal-renderer.js#L495-L504
 */
function rendererCells(text) {
  const replacements = new Map([
    ["LZ", [" ", "|"]],
    ["XyQ", [" ", " ", " "]],
    ["Kcl", ["|", " ", "x"]],
  ]);
  let out = "";
  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    const token = ["Kcl", "LZ", "XyQ"].find((name) => rest.startsWith(name));
    if (token) {
      out += replacements.get(token).join("");
      index += token.length;
    } else {
      out += text[index];
      index += 1;
    }
  }
  return out;
}

test("spaces occupy cells and commas do not, in plain and scrambled charts", () => {
  const plain = "T44[D-/F sEh,A7,|D-/F,sEh,A7 Z";
  const timings = (music) => parseChart(music, keyInfo("D-")).bars.map((bar) => bar.chords.map((chord) => chord.durationBeats));
  assert.deepEqual(timings(plain), [[2, 1, 1], [1, 1, 2]]);
  const onsets = (music) => timings(music).map((durations) => {
    let beat = 0;
    return durations.map((duration) => {
      const at = beat;
      beat += duration;
      return at;
    });
  });
  assert.deepEqual(onsets(plain), [[0, 2, 3], [0, 1, 2]]);

  const walk = decodePlaylistLink("irealbook://A%20Walkin%20Thing=Carter%20Benny=Medium%20Swing=D-=n={*AT44D-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7%2C%7CY%7ClD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CN1D-/F%20sEh%2CA7%7D%20Y%7CN2sD-%2CG-%2ClD-%20%5D%5B*BC-7%20F7%20%7CBb%5E7%20%7CC-7%20F7%20%7CBb%5E7%20n%20%7C%7CC-7%20F7%20%7CBb%5E7%20%7CB-7%20E7%20%7CA7%2Cp%2Cp%2Cp%2C%5D%5B*AD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7%2C%7C%7ClD-%20D-/C%20%7CBh7%2C%20Bb7(A7b9)%20%7CD-/A%20G-7%20%7CD-/F%20sEh%2CA7Z").songs[0].music;
  assert.equal(walk.includes("XyQ") || walk.includes("LZ") || walk.includes("Kcl"), false);
  const scrambled = unscramble(walk);
  assert.notEqual(scrambled, walk);
  assert.equal(unscramble(scrambled), walk);
  assert.deepEqual(timings(walk), timings(unscramble(scrambled)));
  assert.deepEqual(onsets(walk)[8], [0, 1, 2]);

  // Literals are the renderer's cells for substrings that occur in the playlist.
  const samples = [
    ["F^7 Ab7LZ", "F^7 Ab7 |"],
    ["C-7XyQKcl LZ", "C-7   | x  |"],
    ["F#-7 B7LZ", "F#-7 B7 |"],
    ["E-7XyQ|A7XyQ", "E-7   |A7   "],
    ["B^7XyQE-7 A7|", "B^7   E-7 A7|"],
    ["G-7 C7b9 LZ|", "G-7 C7b9  ||"],
  ];
  for (const [packed, cells] of samples) {
    assert.equal(rendererCells(packed), cells, packed);
    assert.equal(prepareMusic(packed), cells, packed);
  }
  const equal = parseChart("T44F^7 Ab7LZ", keyInfo("F"));
  assert.deepEqual(equal.bars[0].chords.map((chord) => chord.durationBeats), [2, 2]);
  assert.deepEqual(onsets("T44F^7 Ab7LZ")[0], [0, 2]);
  const park = parseChart("T44B^7XyQE-7 A7|", keyInfo("B"));
  assert.deepEqual(park.bars[0].chords.map((chord) => chord.durationBeats), [2, 1, 1]);
  const ruby = parseChart("T44G-7 C7b9 LZ|", keyInfo("Eb"));
  assert.deepEqual(ruby.bars[0].chords.map((chord) => chord.durationBeats), [1.5, 2.5]);

  const fixture = decodePlaylistLink(readFileSync(new URL("../tools/fixtures/blue-bossa.irealb", import.meta.url), "utf8").trim());
  assert.equal(prepareMusic(fixture.songs[0].music), rendererCells(fixture.songs[0].music));
  const written = "[T44C-7   | x  |F-7   | x  |Dh7   |G7b9   |C-7   | x  |Eb-7   |Ab7   |Db^7   | x  |Dh7   |G7b9   |C-7   |Dh7 G7b9 Z";
  const beatsOf = (music) => parseChart(music, keyInfo("C-")).bars.map((bar) => bar.chords.map((chord) => chord.durationBeats));
  assert.equal(rendererCells(fixture.songs[0].music), written);
  assert.deepEqual(beatsOf(fixture.songs[0].music), beatsOf(written));
  assert.deepEqual(beatsOf(fixture.songs[0].music).at(-1), [2, 2]);

  const gaps = parseChart("T44[C |   |F Z", keyInfo("C"));
  assert.equal(gaps.bars.length, 2);
  assert.deepEqual(gaps.bars.map((bar) => bar.chords.map((chord) => chord.durationBeats)), [[4], [4]]);
  const align = parseChart("T44[C |XyQXyQ|F Z", keyInfo("C"));
  assert.equal(align.bars.length, 2);
  const crowd = parseChart("T44[C,D,E,F,G Z", keyInfo("C"));
  assert.deepEqual(crowd.bars[0].chords.map((chord) => chord.durationBeats), [1, 1, 1, 1, 0]);
  assert.equal(crowd.bars[0].chords.reduce((sum, chord) => sum + chord.durationBeats, 0), 4);
  assert.equal(crowd.bars[0].chords.filter((chord) => chord.durationBeats > 0 && chord.durationBeats < 1).length, 0);
  const form = { bars: crowd.bars };
  const spots = matchApplication(form, {
    id: "fifth",
    pickupBeats: 0,
    pattern: [{ family: "major", root: 0, beats: 1 }],
    elements: [{ type: "note", beats: 1 }],
  });
  assert.equal(spots.length, 4);
  assert.ok(spots.every((spot) => spot.bar === 1 && spot.beatOffset < 4));
});

test("a written custom suffix is kept and is not treated as major", () => {
  const martha = tuneNamed("Martha's Prize");
  const custom = martha.sections.flatMap((section) => section.bars)
    .flatMap((bar) => bar.chords)
    .filter((chord) => chord.suffix === "-^");
  assert.equal(custom.length, 4);
  for (const chord of custom) {
    assert.equal(Object.hasOwn(chord, "quality"), false);
    assert.equal(chord.comment, undefined);
  }
  assert.equal(chordNames(martha).filter((name) => name === "C−△").length, 4);

  const heart = tuneNamed("You Taught My Heart To Sing");
  const heartCustom = heart.sections.flatMap((section) => section.bars)
    .flatMap((bar) => bar.chords)
    .filter((chord) => chord.suffix === "-^");
  assert.equal(heartCustom.length, 1);
  assert.equal(Object.hasOwn(heartCustom[0], "quality"), false);
  assert.equal(chordNames(heart).includes("F♯−△"), true);

  const cross = chartGrid(tuneNamed("Crosscurrent"));
  const names = cross.rows.flatMap((row) => row.bars.flatMap((bar) => bar.alternates ?? []));
  assert.equal(names.includes("C7us"), true);
  const stored = tuneNamed("Crosscurrent").sections.flatMap((section) => section.bars)
    .flatMap((bar) => bar.alternates ?? [])
    .find((chord) => chord.suffix === "7us");
  assert.ok(stored);
  assert.equal(Object.hasOwn(stored, "quality"), false);

  let minorMajor = 0;
  let sevenUs = 0;
  const visit = (chord) => {
    if (!chord) return;
    if (chord.suffix === "-^") minorMajor += 1;
    if (chord.suffix === "7us") sevenUs += 1;
    assert.notEqual(chord.comment, "-^");
    assert.notEqual(chord.comment, "7us");
    if (chord.suffix === "-^" || chord.suffix === "7us") assert.equal(Object.hasOwn(chord, "quality"), false);
    visit(chord.alt);
  };
  for (const tune of COMPILED_TUNES) {
    for (const bar of tune.sections.flatMap((section) => section.bars)) {
      for (const chord of bar.chords) visit(chord);
      for (const chord of bar.alternates ?? []) visit(chord);
    }
  }
  assert.equal(minorMajor, 5);
  assert.equal(sevenUs, 1);
});

test("chart helpers still honor spellFrom and usesFlats, and reject a broken token", () => {
  const spelled = chartGrid({
    id: "spell",
    title: "Spell",
    key: "Eb",
    keyQuality: "major",
    sections: [{
      bars: [[{ intervalFromTonic: 3, quality: "minor7", durationBeats: 4, spellFrom: 6 }]],
    }],
  });
  assert.equal(spelled.rows[0].bars[0].chords[0].name, "F♯−7");

  const forced = chartGrid({
    id: "flats",
    title: "Flats",
    key: "Eb",
    keyQuality: "major",
    sections: [{
      bars: [[{ intervalFromTonic: 3, quality: "minor7", durationBeats: 4, usesFlats: false }]],
    }],
  });
  assert.equal(forced.rows[0].bars[0].chords[0].name, "F♯−7");

  const flatLetter = chartGrid({
    id: "cb",
    title: "Cb",
    key: "C",
    keyQuality: "major",
    tonicLetter: "C",
    sections: [{
      bars: [{
        timeSignature: "3/4",
        sectionLabel: "A",
        repeatStart: true,
        ending: 1,
        chords: [{
          intervalFromTonic: 11,
          rootLetter: 0,
          suffix: "7",
          quality: "dominant7",
          durationBeats: 3,
          usesFlats: true,
        }],
      }],
    }],
  });
  const bar = flatLetter.rows[0].bars[0];
  assert.equal(bar.chords[0].name, "C♭7");
  assert.equal(bar.timeSignature, "3/4");
  assert.equal(bar.sectionLabel, "A");
  assert.equal(bar.repeatStart, true);
  assert.equal(bar.ending, 1);

  const broken = parseChart("~|C7|", keyInfo("C"));
  assert.ok(broken.problems.some((problem) => problem.includes("~")));
});

test("the Jazz 1460 selector drops a second playlist on the same page", () => {
  const page = [
    "irealbook://Keep=A%20B=Swing=C=n=%5BT44C%20%7CF%20Z===Jazz%201460",
    "irealbook://Drop=C%20D=Swing=F=n=%5BT44F%20%7CC%20Z===Side%20List",
  ].join("\n");
  const lists = playlistsFromText(page);
  assert.deepEqual(lists.map((list) => list.name), ["Jazz 1460", "Side List"]);
  const chosen = jazz1460FromText(page);
  assert.deepEqual(chosen.tunes.map((tune) => tune.title), ["Keep"]);
  assert.equal(chosen.error, "Jazz 1460 has 1 song");
  assert.equal(chosen.catalog, null);
  const both = [
    "irealbook://Old=A%20B=Swing=C=n=%5BT44C%7CFZ===Jazz%201400",
    "irealbook://New=C%20D=Swing=F=n=%5BT44F%7CGZ===Jazz%201460",
  ].join("\n");
  const ambiguous = jazz1460FromText(both);
  assert.match(ambiguous.error, /ambiguous/);
  assert.deepEqual(ambiguous.tunes, []);
  const custom = jazz1460FromText(both, { playlist: "Jazz 1400" });
  assert.deepEqual(custom.tunes.map((tune) => tune.title), ["Old"]);
  assert.equal(COMPILED_TUNES.some((tune) => tune.source.includes("New 50")), false);
});

test("obfusc50 follows the published swaps, including the short tail", () => {
  const block = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmn";
  assert.equal(block.length, 50);
  assert.equal(unscramble(`${block}ZZ`), "nmlkj56789dcbaZYXWVUTSRQOPNMLKJIHGFEDCBAefghi43210ZZ");
  assert.equal(unscramble(`${block}Z`), `${block}Z`);
});

test("a scrambled Blue Bossa irealb link decodes to the known changes", () => {
  const url = readFileSync(new URL("../tools/fixtures/blue-bossa.irealb", import.meta.url), "utf8").trim();
  const playlist = decodePlaylistLink(url);
  assert.equal(playlist.error, undefined);
  assert.equal(playlist.songs.length, 1);
  const song = playlist.songs[0];
  assert.equal(song.title, "Blue Bossa");
  assert.equal(song.composer, "Dorham Kenny");
  assert.equal(song.key, "C-");
  assert.notEqual(song.music.includes("C-7"), false);
  const scrambled = decodeURIComponent(url.slice("irealb://".length)).split("1r34LbKcu7")[1].split("=")[0];
  assert.notEqual(scrambled, song.music);
  assert.equal(unscramble(scrambled), song.music);
  const tune = compileSong(song, "fixture");
  tune.id = "blue-bossa";
  assert.equal(tune.problems, undefined);
  assert.deepEqual(chordNames(tune), [
    "C−7", "C−7", "F−7", "F−7", "Dø7", "G7♭9", "C−7", "C−7",
    "E♭−7", "A♭7", "D♭△7", "D♭△7", "Dø7", "G7♭9", "C−7", "Dø7", "G7♭9",
  ]);
});

test("legacy plain playlists keep every song when the url has no name", () => {
  const body = "Tune One=Ada One=Swing=C=n=[T44C|FZ===Tune Two=Bea Two=Waltz=F=34=|F|GZ";
  const unnamed = decodePlaylistBody(body);
  assert.equal(unnamed.name, "");
  assert.deepEqual(unnamed.songs.map((song) => song.title), ["Tune One", "Tune Two"]);
  assert.equal(unnamed.songs[1].music.startsWith("T34"), true);
  assert.equal(unnamed.decoded, body);
  const named = decodePlaylistBody(`${body}===Old Book`);
  assert.equal(named.name, "Old Book");
  assert.equal(named.songs.length, 2);
  const five = decodePlaylistBody("Old Five=Ada=Swing=C=[T44C|F");
  assert.equal(five.songs[0].music, "[T44C|F");
  const gapped = decodePlaylistBody("Gapped=Ada One==Bossa=C-=n=[T44C-7|FZ");
  assert.equal(gapped.songs[0].style, "Bossa");
  assert.equal(gapped.songs[0].key, "C-");
});

function runImport(args) {
  return spawnSync(process.execPath, ["tools/import-ireal.mjs", ...args], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

test("the importer leaves the destination alone unless the playlist is complete", () => {
  const dir = mkdtempSync(join(tmpdir(), "ireal-import-"));
  const dest = join(dir, "catalog.js");
  const keep = "KEEP\n";
  writeFileSync(dest, keep);
  const missing = runImport([join(dir, "missing.html"), dest]);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /cannot read/);
  assert.equal(readFileSync(dest, "utf8"), keep);

  const unrelated = join(dir, "notes.html");
  writeFileSync(unrelated, "<html><body><p>No charts</p></body></html>\n");
  const refused = runImport([unrelated, dest]);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /no iReal playlist/);
  assert.equal(readFileSync(dest, "utf8"), keep);

  const broken = join(dir, "broken.txt");
  writeFileSync(broken, "irealb://%ZZ\n");
  const malformed = runImport([broken, dest, "--playlist", "Jazz 1460"]);
  assert.notEqual(malformed.status, 0);
  assert.equal(readFileSync(dest, "utf8"), keep);

  const both = join(dir, "both.html");
  writeFileSync(both, [
    '<a href="irealbook://Old=A%20B=Swing=C=n=%5BT44C%7CFZ===Jazz%201400">1400</a>',
    '<a href="irealbook://New=C%20D=Swing=F=n=%5BT44F%7CGZ===Jazz%201460">1460</a>',
  ].join("\n"));
  const ambiguous = runImport([both, dest]);
  assert.notEqual(ambiguous.status, 0);
  assert.match(ambiguous.stderr, /ambiguous/);
  assert.equal(readFileSync(dest, "utf8"), keep);

  const short = runImport([both, dest, "--playlist", "Jazz 1460"]);
  assert.notEqual(short.status, 0);
  assert.match(short.stderr, /Jazz 1460 has 1 song/);
  assert.equal(readFileSync(dest, "utf8"), keep);

  const plain = join(dir, "plain.irealbook");
  const plainBody = "Tune One=Ada One=Swing=C=n=[T44C|FZ===Tune Two=Bea Two=Swing=F=n=[T44F|GZ";
  writeFileSync(plain, `irealbook://${encodeURIComponent(plainBody)}\n`);
  const unnamed = runImport([plain, dest]);
  assert.notEqual(unnamed.status, 0);
  assert.match(unnamed.stderr, /pass --playlist/);
  assert.equal(readFileSync(dest, "utf8"), keep);

  const official = readFileSync(new URL("../catalog/ireal-tunes.js", import.meta.url), "utf8").slice(0, 120);
  const noDest = runImport([plain, "--playlist", "Old Book"]);
  assert.notEqual(noDest.status, 0);
  assert.match(noDest.stderr, /catalog\.js/);
  assert.equal(readFileSync(new URL("../catalog/ireal-tunes.js", import.meta.url), "utf8").slice(0, 120), official);

  const before = statSync(dest).mtimeMs;
  const written = runImport([
    plain,
    dest,
    "--playlist", "Old Book",
    "--source-url", "https://example.test/old-book",
    "--fetched", "2014-09-15",
  ]);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(written.stdout.includes("wrote "), true);
  const catalog = readFileSync(dest, "utf8");
  assert.notEqual(catalog, keep);
  assert.equal(statSync(dest).mtimeMs >= before, true);
  assert.match(catalog, /https:\/\/example\.test\/old-book/);
  assert.match(catalog, /2014-09-15/);
  assert.equal(catalog.includes(FORUM_THREAD), false);
  assert.equal(catalog.includes(EMPTY_SHA256), false);
  assert.match(catalog, new RegExp(createHash("sha256").update(plainBody).digest("hex")));
  assert.match(catalog, /"tuneCount": 2/);
  assert.equal(catalog.includes("2026-12-02"), false);

  const dumped = runImport([
    "tools/fixtures/blue-bossa.irealb",
    dest,
    "--playlist", "Blue Bossa",
    "--dump", "Blue",
  ]);
  assert.equal(dumped.status, 0, dumped.stderr);
  assert.match(dumped.stdout, /Blue Bossa/);
  assert.match(dumped.stdout, /-7/);
  assert.equal(readFileSync(dest, "utf8"), catalog);
});

test("home headings keep a source spelling that disagrees with the default key name", () => {
  const mismatches = [
    ["F#", "F♯", "F♯ major", "F#", "major"],
    ["G#-", "G♯m", "G♯ minor", "Ab", "minor"],
    ["G#", "G♯", "G♯ major", "Ab", "major"],
    ["C#", "C♯", "C♯ major", "C#", "major"],
    ["Cb", "C♭", "C♭ major", "B", "major"],
    ["Cb-", "C♭m", "C♭ minor", "B", "minor"],
    ["D#", "D♯", "D♯ major", "Eb", "major"],
    ["D#-", "D♯m", "D♯ minor", "Eb", "minor"],
    ["A#", "A♯", "A♯ major", "Bb", "major"],
    ["A#-", "A♯m", "A♯ minor", "Bb", "minor"],
    ["Db-", "D♭m", "D♭ minor", "Db", "minor"],
    ["Gb-", "G♭m", "G♭ minor", "Gb", "minor"],
    ["B#", "B♯", "B♯ major", "C", "major"],
    ["B#-", "B♯m", "B♯ minor", "C", "minor"],
    ["Fb", "F♭", "F♭ major", "E", "major"],
    ["Fb-", "F♭m", "F♭ minor", "E", "minor"],
    ["E#", "E♯", "E♯ major", "F", "major"],
    ["E#-", "E♯m", "E♯ minor", "F", "minor"],
  ];
  for (const [raw, label, name, id, quality] of mismatches) {
    const info = keyInfo(raw);
    assert.equal(info.problem, null, raw);
    assert.equal(info.id, id, raw);
    assert.equal(info.quality, quality, raw);
    assert.equal(info.keyLabel, label, raw);
    assert.equal(info.keyName, name, raw);
    const named = displayKey(getKey(info.id), "concert", info.quality);
    assert.notEqual(named.shortName, info.keyLabel, raw);
    assert.notEqual(named.name, info.keyName, raw);
  }
  for (const raw of ["C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "G", "D", "A", "E", "B", "C-", "C#-", "F#-", "Ab-", "Bb-", "A-", "E-", "B-", "D-", "G-", "F-", "Eb-"]) {
    const info = keyInfo(raw);
    assert.equal(info.problem, null, raw);
    assert.equal(info.keyLabel, null, raw);
    assert.equal(info.keyName, null, raw);
    const named = displayKey(getKey(info.id), "concert", info.quality);
    assert.equal(named.shortName, printedDefault(raw), raw);
    assert.equal(named.name, info.quality === "minor" ? `${printedDefault(raw).replace(/m$/, "")} minor` : `${printedDefault(raw)} major`, raw);
  }
  assert.equal(tuneNamed("Tune Up").keyLabel, undefined);

  const labeled = COMPILED_TUNES.filter((tune) => tune.keyLabel);
  assert.ok(labeled.some((tune) => tune.title === "Mr. Day" && tune.keyLabel === "F♯"));
  assert.ok(labeled.some((tune) => tune.keyLabel === "G♯m"));
  for (const tune of labeled) {
    const quality = tune.keyQuality === "major" ? "major" : "minor";
    assert.equal(chartTuneRow(tune).key, tune.keyLabel, tune.title);
    const home = chartGrid(tune);
    assert.equal(home.writtenKey, tune.keyLabel, tune.title);
    assert.equal(home.writtenKeyName, tune.keyName, tune.title);
    assert.equal(chartGrid(tune, { instrumentId: "trombone" }).writtenKey, tune.keyLabel, `${tune.title} trombone`);
    const targetId = getKey(tune.key).pc === 0 ? "G" : "C";
    const moved = chartGrid(tune, { concertKeyId: targetId });
    const named = displayKey(getKey(targetId), "concert", quality);
    assert.equal(moved.concertKeyId, targetId, tune.title);
    assert.equal(moved.writtenKey, named.shortName, tune.title);
    assert.equal(moved.writtenKeyName, named.name, tune.title);
    assert.notEqual(moved.writtenKey, tune.keyLabel, tune.title);
    const trumpet = chartGrid(tune, { instrumentId: "trumpet" });
    assert.notEqual(trumpet.writtenKey, tune.keyLabel, `${tune.title} trumpet`);
    assert.notEqual(trumpet.writtenKeyName, tune.keyName, `${tune.title} trumpet`);
  }
});

function printedDefault(raw) {
  const minor = raw.endsWith("-");
  const name = (minor ? raw.slice(0, -1) : raw).replaceAll("#", "♯").replaceAll("b", "♭");
  return minor ? `${name}m` : name;
}

test("every parsed chart renders in all 12 keys on every instrument", { timeout: 120_000 }, () => {
  assert.equal(INSTRUMENTS.length, 7);
  assert.equal(TWELVE_KEY_IDS.length, 12);
  for (const tune of COMPILED_TUNES) {
    for (const keyId of TWELVE_KEY_IDS) {
      for (const instrument of INSTRUMENTS) {
        const grid = chartGrid(tune, { concertKeyId: keyId, instrumentId: instrument.id });
        assert.equal(grid.barCount > 0, true, tune.title);
        assert.equal(grid.concertKeyId, keyId);
        assert.equal(grid.instrumentId, instrument.id);
        for (const bar of grid.rows.flatMap((row) => row.bars)) {
          assert.equal(bar.chords.length > 0, true, tune.title);
          for (const chord of bar.chords) {
            assert.equal(typeof chord.name, "string");
            assert.equal(chord.name.length > 0, true, `${tune.title} ${keyId} ${instrument.id}`);
            assert.doesNotMatch(chord.name, /\s/u, `${tune.title} ${keyId} ${chord.name}`);
            if (chord.alt) assert.doesNotMatch(chord.alt.name, /\s/u, chord.alt.name);
          }
          for (const name of bar.alternates ?? []) assert.doesNotMatch(name, /\s/u);
        }
      }
    }
  }
});
