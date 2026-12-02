import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CLASSIC_LICKS } from "./licks/classic-vocabulary.js";
import { INSTRUMENTS, instrumentFromDisplay } from "./instruments.js";
import {
  FRAGMENTS,
  LICKS,
  LESSONS,
  MODULES,
  PRACTICE_CATALOG,
  TROMBONE_LOW_MIDI,
  applicationById,
  formById,
} from "./registry.js";
import { TUNES } from "./tunes.js";
import { buildPracticeCatalog, matchApplication } from "./practice-catalog.js";
import {
  describeApplicationHarmony,
  formatSessionApplicationLabel,
  groupChartApplications,
} from "./application-harmony.js";
import {
  concertMidiToWritten,
  displayKey,
  getKey,
  keySignatureByLetter,
  keySignatureCount,
  lickOctaveForKey,
  melodyMidiForInterval,
  midiForInterval,
  midiForSpelledPitch,
  registerWindow,
  spellMelodyMidi,
  spellPitchInKey,
  voicingMidi,
} from "./music.js";
import { meiDurAttrs, groupLayerTokens } from "./mei.js";
import {
  gradePerformance,
  hzFromMidi,
  synthTrack,
} from "./grade.js";
import { octaveModeForLesson, runFollower } from "./follow.js";
import { emptyMastery, isKeyMastered, recordLearnPass, recordQuizPass } from "./medals.js";
import { playbackTimemap, verovioOptions } from "./engrave.js";
import { TWELVE_KEY_IDS } from "./session.js";

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const contract = JSON.parse(readFileSync(new URL("../references/lick-drafts/classic-vocabulary.json", import.meta.url), "utf8"));
const catalog = buildPracticeCatalog({
  modules: [...MODULES, ...CLASSIC_LICKS.map((entry) => entry.module)],
  tunes: TUNES,
  licks: [...LICKS, ...CLASSIC_LICKS.map((entry) => entry.lick)],
  fragments: FRAGMENTS,
  applicationById,
  formById,
  additionalDefinitions: CLASSIC_LICKS.flatMap((entry) => entry.practiceDefinitions(entry.lick)),
});

function entryById(id) {
  return CLASSIC_LICKS.find((entry) => entry.lick.id === id);
}

function definition(lickId, id) {
  return catalog.definitions.find((item) => item.lickId === lickId && item.id === id);
}

function groupFor(def) {
  return catalog.groups.find((group) => group.id === `${def.lickId}:${def.id}`);
}

function chartIds(def) {
  return groupFor(def).choices.map((choice) => choice.chartId);
}

function sounding(elements) {
  return elements.filter((element) => element.type === "note");
}

function letterForStep(tonicLetter, step) {
  const index = LETTERS.indexOf(tonicLetter) + step;
  return LETTERS[((index % 7) + 7) % 7];
}

function shownFor(lick, keyId, displayMode) {
  return displayKey(getKey(keyId), displayMode, lick.keyQuality);
}

function placedMidis(lick, keyId, displayMode, melodyRegister = 0) {
  const key = getKey(keyId);
  const octave = lickOctaveForKey(lick, key.pc, displayMode);
  return sounding(lick.elements).map((note) => melodyMidiForInterval(key.pc, note.interval, melodyRegister, octave));
}

function expectedNotes(lick, keyId, displayMode) {
  let beat = 0;
  const midis = placedMidis(lick, keyId, displayMode);
  const notes = [];
  let soundIndex = 0;
  for (const element of lick.elements) {
    if (element.type === "note") {
      notes.push({
        startBeat: beat,
        beats: element.beats,
        midi: midis[soundIndex],
        spotIndex: 0,
        number: soundIndex + 1,
        bar: 1,
      });
      soundIndex += 1;
    }
    beat += element.beats;
  }
  return notes;
}

function chord(intervalFromTonic, quality, durationBeats = 4) {
  return { intervalFromTonic, quality, durationBeats };
}

function form(...bars) {
  return { bars: bars.map((chords) => ({ chords })) };
}

function followerFrames(notes) {
  return notes.flatMap((note, index) => Array.from({ length: 9 }, (_, step) => ({
    t: index * 250 + step * 20,
    hz: hzFromMidi(note.midi),
    amp: 0.3,
  })));
}

test("classic studies stay out of the live registry and keep the custom-lick entry shape", async () => {
  const registry = await readFile(new URL("./registry.js", import.meta.url), "utf8");
  const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.equal(registry.includes("classic-vocabulary"), false);
  assert.equal(index.includes("classic-vocabulary"), false);
  assert.equal(CLASSIC_LICKS.length, 9);
  assert.equal(contract.studies.length, 9);
  assert.equal(contract.studies.filter((study) => study.phrase).length, 3);
  assert.equal(contract.provenance.kind, "composed-study");
  const ids = CLASSIC_LICKS.map((entry) => entry.lick.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.equal(LICKS.some((lick) => lick.id === id), false);
    assert.equal(MODULES.some((module) => module.id === id), false);
    assert.equal(LESSONS.some((lesson) => lesson.applicationId === `${id}-learn`), false);
    assert.equal(PRACTICE_CATALOG.definitions.some((item) => item.lickId === id), false);
  }
  for (const entry of CLASSIC_LICKS) {
    const { lick, learnForm, learnApplication, module } = entry;
    assert.match(lick.source, /not a transcription/);
    assert.equal(learnForm.id, `${lick.id}-learn`);
    assert.equal(learnApplication.lickId, lick.id);
    assert.equal(learnApplication.formId, learnForm.id);
    assert.equal(learnApplication.copyKind, "learn");
    assert.equal(module.lickId, lick.id);
    assert.deepEqual(module.lessons.map((lesson) => lesson.kind), ["learn"]);
    assert.equal(typeof entry.practiceDefinitions, "function");
    const defs = entry.practiceDefinitions(lick);
    assert.ok(defs.length >= 2);
    for (const def of defs) {
      assert.equal(def.lickId, lick.id);
      assert.equal(def.variants.length, 1);
      assert.equal(def.variants[0].elements, lick.elements);
      for (const step of def.variants[0].pattern) {
        assert.ok(step.qualities.includes(step.quality), `${def.id} example quality`);
      }
    }
  }
});

test("contracts match the composed interval, spelling, and rhythm data", () => {
  assert.deepEqual(contract.studies.map((study) => study.id), CLASSIC_LICKS.map((entry) => entry.lick.id));
  for (const study of contract.studies) {
    assert.equal(study.kind, "composed-study");
    const lick = entryById(study.id).lick;
    const notes = sounding(lick.elements);
    assert.deepEqual(notes.map((note) => note.interval), study.intervalsFromTonic);
    assert.deepEqual(notes.map((note) => note.diatonicStep), study.diatonicSteps);
    assert.deepEqual(notes.map((note) => note.beats), study.durationBeats);
    const total = lick.elements.reduce((sum, element) => sum + element.beats, 0);
    assert.equal(total, lick.learnBeats);
    assert.equal(lick.pickupBeats, 0);
    let beat = 0;
    let soundEnd = 0;
    const sounded = [];
    for (const element of lick.elements) {
      if (element.type === "note") {
        soundEnd = beat + element.beats;
        sounded.push({ startBeat: beat, beats: element.beats, interval: element.interval });
      } else {
        assert.equal(element.type, "rest");
      }
      beat += element.beats;
    }
    assert.equal(beat, lick.learnBeats);
    assert.equal(soundEnd, lick.learnBeats, `${study.id} ends on a rest`);
    if (!study.phrase) {
      assert.equal(lick.learnBeats, 4);
      assert.equal(lick.elements.every((element) => element.type === "note"), true);
    } else {
      assert.equal(study.adaptation.kind, "original");
      assert.match(study.adaptation.statement, /not a transcription/i);
      assert.equal(study.listening, "No recording was claimed or verified.");
      assert.ok(study.sources.length >= 1);
      for (const source of study.sources) {
        assert.equal(source.role, "concept");
        assert.match(source.url, /^https:\/\//);
        assert.ok(source.locator.length > 8, source.title);
      }
      assert.match(lick.source, /Original adaptation/);
      assert.match(lick.source, /https:\/\//);
      assert.ok(lick.elements.some((element) => element.type === "rest"));
      assert.ok(entryById(study.id).practiceDefinitions(lick).some((def) => def.variants[0].pattern.length > 1));
      const rests = [];
      let restBeat = 0;
      for (const element of lick.elements) {
        if (element.type === "rest") rests.push({ atBeat: restBeat, beats: element.beats });
        restBeat += element.beats;
      }
      assert.deepEqual(rests, study.rests);
      const target = sounded.find((note) => note.interval === study.target.interval && note.startBeat === study.target.startBeat);
      assert.ok(target, `${study.id} target`);
      assert.equal(target.beats, study.target.beats);
      assert.ok(sounded.some((note) => note.startBeat % 1 === 0.5), `${study.id} offbeat attack`);
      const formBeats = entryById(study.id).learnForm.bars.reduce(
        (sum, row) => sum + row.chords.reduce((inner, item) => inner + item.durationBeats, 0),
        0,
      );
      assert.equal(formBeats, lick.learnBeats);
    }
  }
  const sequences = CLASSIC_LICKS.map((entry) => sounding(entry.lick.elements).map((note) => note.interval).join(","));
  assert.equal(new Set(sequences).size, sequences.length);
});

test("advertised pair intervals match every stored semitone and diatonic step", () => {
  function pairs(id) {
    const notes = sounding(entryById(id).lick.elements);
    assert.equal(notes.length % 2, 0, id);
    const found = [];
    for (let index = 0; index < notes.length; index += 2) {
      found.push({
        semitones: notes[index + 1].interval - notes[index].interval,
        steps: notes[index + 1].diatonicStep - notes[index].diatonicStep,
      });
    }
    return found;
  }

  const thirds = entryById("classic-major-thirds");
  assert.match(thirds.lick.source, /Diatonic thirds/);
  assert.deepEqual(pairs("classic-major-thirds"), [
    { semitones: 4, steps: 2 },
    { semitones: 3, steps: 2 },
    { semitones: 3, steps: 2 },
    { semitones: 4, steps: 2 },
  ]);

  const fourths = entryById("classic-major-fourths");
  assert.match(fourths.lick.source, /Perfect fourths/);
  assert.deepEqual(pairs("classic-major-fourths"), [
    { semitones: 5, steps: 3 },
    { semitones: 5, steps: 3 },
    { semitones: 5, steps: 3 },
    { semitones: 5, steps: 3 },
  ]);

  const fifths = entryById("classic-major-fifths");
  assert.match(fifths.lick.source, /Perfect fifths/);
  assert.match(fifths.module.lessons[0].summary, /5 up to 2/);
  assert.match(definition("classic-major-fifths", "major-home").description, /5–2/);
  assert.match(definition("classic-major-fifths", "minor-eleventh").description, /♭7–11/);
  assert.deepEqual(pairs("classic-major-fifths"), [
    { semitones: 7, steps: 4 },
    { semitones: 7, steps: 4 },
    { semitones: 7, steps: 4 },
    { semitones: 7, steps: 4 },
  ]);

  const sixths = entryById("classic-major-sixths");
  assert.match(sixths.lick.source, /Diatonic sixths/);
  assert.match(sixths.lick.source, /3–1 is a minor sixth/);
  assert.match(sixths.lick.source, /1–6, 2–7, and 5–3 are major sixths/);
  assert.match(sixths.module.lessons[0].summary, /minor sixth 3–1/);
  assert.match(definition("classic-major-sixths", "major-home").description, /3–1 as a minor sixth/);
  assert.match(definition("classic-major-sixths", "lydian-from-fifth").description, /7–5 as a minor sixth/);
  assert.deepEqual(pairs("classic-major-sixths"), [
    { semitones: 9, steps: 5 },
    { semitones: 9, steps: 5 },
    { semitones: 8, steps: 5 },
    { semitones: 9, steps: 5 },
  ]);
});

test("diatonic spelling keeps scale letters in every key, including leading tones and flat sevenths", () => {
  const displayModes = ["concert", "trumpet", "trombone"];
  for (const entry of CLASSIC_LICKS) {
    const lick = entry.lick;
    for (const keyId of TWELVE_KEY_IDS) {
      for (const displayMode of displayModes) {
        const shownKey = shownFor(lick, keyId, displayMode);
        const tonicLetter = spellPitchInKey(shownKey.pc, shownKey).letter;
        const octave = lickOctaveForKey(lick, getKey(keyId).pc, displayMode);
        for (const note of sounding(lick.elements)) {
          const midi = concertMidiToWritten(
            melodyMidiForInterval(getKey(keyId).pc, note.interval, 0, octave),
            displayMode,
          );
          const spelled = spellMelodyMidi(midi, shownKey, {
            diatonicStep: note.diatonicStep,
            cellTonicInterval: 0,
            lickKeyQuality: lick.keyQuality,
          });
          assert.equal(spelled.letter, letterForStep(tonicLetter, note.diatonicStep), `${lick.id} ${keyId} ${displayMode} step ${note.diatonicStep}`);
          assert.equal(midiForSpelledPitch(spelled.letter, spelled.acc, spelled.octave), midi);
          assert.ok(Math.abs(spelled.acc) <= 2);
        }
      }
    }
  }

  const leading = entryById("classic-minor-leading-tone").lick;
  const leadingCases = [
    ["A", "G", 1],
    ["C#", "B", 1],
    ["F#", "E", 1],
  ];
  for (const [keyId, letter, acc] of leadingCases) {
    const shownKey = shownFor(leading, keyId, "concert");
    const octave = lickOctaveForKey(leading, getKey(keyId).pc, "concert");
    const midi = melodyMidiForInterval(getKey(keyId).pc, -1, 0, octave);
    const spelled = spellMelodyMidi(midi, shownKey, { diatonicStep: -1, cellTonicInterval: 0, lickKeyQuality: "minor" });
    assert.equal(spelled.letter, letter, keyId);
    assert.equal(spelled.acc, acc, keyId);
    assert.notEqual(spelled.letter, letterForStep(letter, 1));
  }

  const dominant = entryById("classic-dominant-seventh").lick;
  const gb = shownFor(dominant, "Gb", "concert");
  const gbOctave = lickOctaveForKey(dominant, getKey("Gb").pc, "concert");
  const flatSeventh = melodyMidiForInterval(getKey("Gb").pc, 10, 0, gbOctave);
  const spelledSeventh = spellMelodyMidi(flatSeventh, gb, { diatonicStep: 6, cellTonicInterval: 0, lickKeyQuality: "major" });
  assert.equal(spelledSeventh.name, "F♭");

  function spelledDegree(lick, keyId, displayMode, interval, step) {
    const shownKey = shownFor(lick, keyId, displayMode);
    const octave = lickOctaveForKey(lick, getKey(keyId).pc, displayMode);
    const midi = concertMidiToWritten(melodyMidiForInterval(getKey(keyId).pc, interval, 0, octave), displayMode);
    return spellMelodyMidi(midi, shownKey, { diatonicStep: step, cellTonicInterval: 0, lickKeyQuality: lick.keyQuality });
  }

  const bebop = entryById("classic-bebop-resolution").lick;
  const bebopSharp = spelledDegree(bebop, "C", "concert", 6, 3);
  const bebopNatural = spelledDegree(bebop, "C", "concert", 5, 3);
  assert.equal(bebopSharp.name, "F♯");
  assert.equal(bebopNatural.name, "F");
  assert.equal(bebopSharp.letter, bebopNatural.letter);
  const bebopGbSharp = spelledDegree(bebop, "Gb", "trombone", 6, 3);
  const bebopGbNatural = spelledDegree(bebop, "Gb", "trombone", 5, 3);
  assert.equal(bebopGbSharp.letter, "C");
  assert.equal(bebopGbNatural.letter, "C");
  assert.equal(bebopGbSharp.acc, 0);
  assert.equal(bebopGbNatural.acc, -1);

  const blues = entryById("classic-blue-third").lick;
  const blueFlat = spelledDegree(blues, "F", "trombone", 3, 2);
  const blueNatural = spelledDegree(blues, "F", "trombone", 4, 2);
  assert.equal(blueFlat.name, "A♭");
  assert.equal(blueNatural.name, "A");
  const blueTrumpetFlat = spelledDegree(blues, "F", "trumpet", 3, 2);
  const blueTrumpetNatural = spelledDegree(blues, "F", "trumpet", 4, 2);
  assert.equal(blueTrumpetFlat.letter, blueTrumpetNatural.letter);
  assert.equal(blueTrumpetNatural.acc, blueTrumpetFlat.acc + 1);

  const guide = entryById("classic-guide-tone-cadence").lick;
  const guideLeading = spelledDegree(guide, "C", "concert", 11, 6);
  assert.equal(guideLeading.name, "B");
  const guideE = spelledDegree(guide, "E", "concert", 11, 6);
  assert.equal(guideE.name, "D♯");
  assert.notEqual(guideE.letter, "E");
  const guideGb = spelledDegree(guide, "F#", "concert", 11, 6);
  assert.equal(guideGb.name, "F");
});

test("every study fits each instrument range in all 12 keys, including the trombone E2 floor", () => {
  assert.equal(TROMBONE_LOW_MIDI, 40);
  assert.equal(INSTRUMENTS.find((instrument) => instrument.id === "trombone").rangeLow, 40);
  const modes = ["concert", "bb-written", ...INSTRUMENTS.map((instrument) => instrument.id)];
  for (const entry of CLASSIC_LICKS) {
    const lick = entry.lick;
    const span = Math.max(...sounding(lick.elements).map((note) => note.interval))
      - Math.min(...sounding(lick.elements).map((note) => note.interval));
    for (const keyId of TWELVE_KEY_IDS) {
      for (const displayMode of modes) {
        const { floor, ceil } = registerWindow(displayMode);
        if (displayMode === "trombone") assert.equal(floor, TROMBONE_LOW_MIDI);
        const midis = placedMidis(lick, keyId, displayMode);
        const min = Math.min(...midis);
        const max = Math.max(...midis);
        assert.ok(min >= floor, `${lick.id} ${keyId} ${displayMode} ${min} below ${floor}`);
        assert.equal(max - min, span);
        const pc = getKey(keyId).pc;
        const fits = (oct) => {
          const candidate = sounding(lick.elements).map((note) => midiForInterval(pc, note.interval, oct));
          return Math.min(...candidate) >= floor && Math.max(...candidate) <= ceil;
        };
        const preferred = lick.octave;
        const candidates = [preferred - 2, preferred - 1, preferred, preferred + 1, preferred + 2];
        if (candidates.some(fits)) {
          assert.ok(max <= ceil, `${lick.id} ${keyId} ${displayMode} ${max} above ${ceil}`);
        }
      }
    }
  }
});

test("a lead-only octave shift moves the melody and leaves the chord voicing in place", () => {
  for (const entry of CLASSIC_LICKS) {
    const lick = entry.lick;
    for (const keyId of ["C", "A", "Gb"]) {
      const written = placedMidis(lick, keyId, "trombone", 0);
      const raised = placedMidis(lick, keyId, "trombone", 1);
      assert.deepEqual(raised, written.map((midi) => midi + 12));
      const quality = lick.keyQuality === "minor" ? "minormaj7" : "major7";
      const backing = voicingMidi(getKey(keyId).pc, quality);
      assert.deepEqual(voicingMidi(getKey(keyId).pc, quality), backing);
      assert.ok(backing.length >= 3);
    }
  }
});

test("injected catalog matches real charts and rejects short, wrong, and interrupted harmony", () => {
  for (const tune of TUNES) assert.equal(formById(`tune-${tune.id}`).id, `tune-${tune.id}`);
  const classicDefinitions = catalog.definitions.filter((item) => item.lickId.startsWith("classic-"));
  assert.equal(classicDefinitions.length, CLASSIC_LICKS.reduce((sum, entry) => sum + entry.practiceDefinitions(entry.lick).length, 0));
  assert.equal(PRACTICE_CATALOG.definitions.some((item) => item.lickId.startsWith("classic-")), false);

  assert.ok(chartIds(definition("classic-major-thirds", "major-home")).includes("tune-up"));
  assert.ok(chartIds(definition("classic-major-thirds", "major-from-fifth")).includes("tune-up"));
  assert.ok(chartIds(definition("classic-major-fourths", "major-home")).includes("autumn-leaves"));
  assert.ok(chartIds(definition("classic-major-fifths", "major-home")).includes("tune-up"));
  assert.ok(chartIds(definition("classic-major-fifths", "minor-eleventh")).includes("so-what"));
  assert.ok(chartIds(definition("classic-major-sixths", "major-home")).includes("tune-up"));
  assert.ok(chartIds(definition("classic-major-sixths", "lydian-from-fifth")).includes("tune-up"));
  assert.ok(chartIds(definition("classic-dominant-seventh", "dominant-home")).includes("nows-time"));
  const intoDominant = definition("classic-dominant-seventh", "minor-into-dominant");
  assert.equal(chartIds(intoDominant).includes("so-what"), false);
  const intoVariant = intoDominant.variants[0];
  assert.equal(matchApplication({
    bars: [{ chords: [chord(9, "minor7", 1.5), chord(0, "dominant7", 2.5)] }],
  }, intoVariant).length, 1);
  assert.equal(matchApplication(form([chord(9, "minor7")]), intoVariant).length, 0);
  assert.equal(matchApplication({
    bars: [{ chords: [chord(9, "minor7", 2), chord(0, "dominant7", 2)] }],
  }, intoVariant).length, 0);
  assert.ok(chartIds(definition("classic-minor-leading-tone", "minor-home")).includes("attya"));

  const cadence = definition("classic-minor-leading-tone", "minor-cadence").variants[0];
  const goodCadence = { bars: [{ chords: [chord(7, "dominant7", 0.5), chord(0, "minormaj7", 3.5)] }] };
  assert.equal(matchApplication(goodCadence, cadence).length, 1);
  assert.equal(matchApplication(form([chord(0, "minormaj7")]), cadence).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(2, "dominant7", 0.5), chord(0, "minormaj7", 3.5)] }] }, cadence).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "minor7", 0.5), chord(0, "minormaj7", 3.5)] }] }, cadence).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7", 2), chord(0, "minormaj7", 2)] }] }, cadence).length, 0);
  assert.equal(matchApplication({
    bars: [{ chords: [chord(7, "dominant7", 0.5), chord(0, "minormaj7", 2), chord(0, "minor7", 1.5)] }],
  }, cadence).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7", 0.5), chord(5, "minormaj7", 3.5)] }] }, cadence).length, 0);

  const dominant = definition("classic-dominant-seventh", "dominant-home").variants[0];
  assert.equal(matchApplication(form([chord(0, "dominant7")]), dominant).length, 1);
  assert.equal(matchApplication(form([chord(0, "dominant7", 2), chord(0, "major7", 2)]), dominant).length, 0);
  assert.equal(matchApplication(form([chord(0, "dominant7sus")]), dominant).length, 0);
  assert.equal(matchApplication(form([chord(0, "dominant7alt")]), dominant).length, 0);
  assert.equal(matchApplication({
    bars: [{ chords: [chord(0, "dominant7", 3.5), chord(0, "dominant7alt", 0.5)] }],
  }, dominant).length, 0);

  function tuneBars(variant, tuneId) {
    return matchApplication(formById(`tune-${tuneId}`), variant).map((spot) => spot.bar);
  }

  const bebopToOne = definition("classic-bebop-resolution", "five-one");
  const bebopVariant = bebopToOne.variants[0];
  assert.ok(chartIds(bebopToOne).includes("tune-up"));
  assert.deepEqual(tuneBars(bebopVariant, "tune-up"), [2, 6, 10, 14]);
  assert.deepEqual(tuneBars(bebopVariant, "autumn-leaves"), [2, 14]);
  assert.deepEqual(tuneBars(bebopVariant, "attya"), [3, 11, 18, 27, 34]);
  assert.deepEqual(tuneBars(bebopVariant, "st-thomas"), [15]);
  const bebopGood = { bars: [{ chords: [chord(7, "dominant7")] }, { chords: [chord(0, "major7")] }] };
  assert.equal(matchApplication(bebopGood, bebopVariant).length, 1);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7")] }, { chords: [chord(0, "major6")] }] }, bebopVariant).length, 1);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7", 2), chord(0, "major7", 2)] }, { chords: [chord(0, "major7")] }] }, bebopVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7alt")] }, { chords: [chord(0, "major7")] }] }, bebopVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7sus")] }, { chords: [chord(0, "major7")] }] }, bebopVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7")] }, { chords: [chord(0, "minor7")] }] }, bebopVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7")] }, { chords: [chord(0, "major7", 1), chord(2, "dominant7", 3)] }] }, bebopVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(8, "dominant7")] }, { chords: [chord(0, "major7")] }] }, bebopVariant).length, 0);

  const bebopToSix = definition("classic-bebop-resolution", "five-to-six").variants[0];
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "dominant7")] }, { chords: [chord(9, "minor7")] }] }, bebopToSix).length, 1);
  assert.equal(matchApplication(bebopGood, bebopToSix).length, 0);
  assert.equal(chartIds(definition("classic-bebop-resolution", "five-to-six")).includes("tune-up"), false);
  assert.equal(chartIds(definition("classic-bebop-resolution", "five-to-six")).length, 0);

  const guideCadence = definition("classic-guide-tone-cadence", "two-five-one");
  const guideVariant = guideCadence.variants[0];
  assert.ok(chartIds(guideCadence).includes("st-thomas"));
  assert.deepEqual(tuneBars(guideVariant, "st-thomas"), [3, 7]);
  assert.deepEqual(tuneBars(guideVariant, "four"), [30]);
  assert.deepEqual(tuneBars(guideVariant, "tune-up"), []);
  const guideGood = {
    bars: [
      { chords: [chord(2, "minor7", 2), chord(7, "dominant7", 2)] },
      { chords: [chord(0, "major7")] },
    ],
  };
  assert.equal(matchApplication(guideGood, guideVariant).length, 1);
  assert.equal(matchApplication({
    bars: [{ chords: [chord(2, "minor7")] }, { chords: [chord(7, "dominant7")] }, { chords: [chord(0, "major7")] }],
  }, guideVariant).length, 0);
  assert.equal(matchApplication({
    bars: [
      { chords: [chord(2, "minor7", 2), chord(7, "minor7", 2)] },
      { chords: [chord(0, "major7")] },
    ],
  }, guideVariant).length, 0);
  assert.equal(matchApplication({
    bars: [
      { chords: [chord(2, "minor6", 2), chord(7, "dominant7", 2)] },
      { chords: [chord(0, "major7")] },
    ],
  }, guideVariant).length, 0);
  assert.equal(matchApplication({
    bars: [
      { chords: [chord(2, "minor7", 2), chord(7, "dominant7", 2)] },
      { chords: [chord(0, "major7", 1), chord(0, "minor7", 3)] },
    ],
  }, guideVariant).length, 0);
  const tritone = definition("classic-guide-tone-cadence", "tritone-sub").variants[0];
  const tritoneGood = {
    bars: [
      { chords: [chord(2, "minor7", 2), chord(1, "dominant7", 2)] },
      { chords: [chord(0, "major7")] },
    ],
  };
  assert.equal(matchApplication(tritoneGood, tritone).length, 1);
  assert.equal(matchApplication(guideGood, tritone).length, 0);
  assert.equal(matchApplication(tritoneGood, guideVariant).length, 0);
  assert.equal(chartIds(definition("classic-guide-tone-cadence", "tritone-sub")).length, 0);

  const blueChange = definition("classic-blue-third", "into-dominant");
  const blueVariant = blueChange.variants[0];
  assert.ok(chartIds(blueChange).includes("nows-time"));
  assert.deepEqual(tuneBars(blueVariant, "nows-time"), [4, 8, 12]);
  assert.ok(tuneBars(blueVariant, "st-thomas").includes(3));
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "minor7", 2), chord(0, "dominant7", 2)] }] }, blueVariant).length, 1);
  assert.equal(matchApplication({ bars: [{ chords: [chord(0, "dominant7", 2), chord(7, "minor7", 2)] }] }, blueVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "halfdim7", 2), chord(0, "dominant7", 2)] }] }, blueVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "minor7", 2), chord(0, "dominant7s9", 2)] }] }, blueVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "minor7", 2), chord(0, "dominant7alt", 2)] }] }, blueVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(7, "minor7", 2), chord(0, "dominant7", 1), chord(0, "major7", 1)] }] }, blueVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(2, "minor7", 2), chord(0, "dominant7", 2)] }] }, blueVariant).length, 0);

  const blueHome = definition("classic-blue-third", "dominant-home");
  const blueHomeVariant = blueHome.variants[0];
  assert.deepEqual(tuneBars(blueHomeVariant, "nows-time"), [1, 2, 3, 5, 7, 10]);
  assert.equal(tuneBars(blueHomeVariant, "nows-time").includes(4), false);
  assert.equal(tuneBars(blueHomeVariant, "nows-time").includes(11), false);
  assert.equal(matchApplication(form([chord(0, "dominant7")]), blueHomeVariant).length, 1);
  assert.equal(matchApplication(form([chord(0, "dominant7", 2)]), blueHomeVariant).length, 0);
  assert.equal(matchApplication(form([chord(0, "dominant7sus")]), blueHomeVariant).length, 0);
  assert.equal(matchApplication(form([chord(0, "dominant7alt")]), blueHomeVariant).length, 0);
  assert.equal(matchApplication(form([chord(0, "dominant7s9")]), blueHomeVariant).length, 0);
  assert.equal(matchApplication({ bars: [{ chords: [chord(0, "dominant7", 3), chord(5, "dominant7", 1)] }] }, blueHomeVariant).length, 0);

  for (const def of catalog.definitions.filter((item) => item.lickId.startsWith("classic-"))) {
    const group = groupFor(def);
    const example = catalog.forms[`${group.exampleLessonId}-form`];
    assert.equal(example.bars[0].chords[0].quality, def.variants[0].pattern[0].quality);
    assert.ok(matchApplication(example, def.variants[0]).some((spot) => spot.bar === 1));
    const harmony = describeApplicationHarmony({
      definition: def,
      variant: def.variants[0],
      lick: entryById(def.lickId).lick,
    });
    const label = formatSessionApplicationLabel(catalog.applications.find((item) => item.id === group.exampleLessonId), {
      definitions: catalog.definitions,
      licks: CLASSIC_LICKS.map((entry) => entry.lick),
    });
    assert.match(label, new RegExp(def.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.equal(label.includes(harmony.compact), true);
  }
});

test("application degrees match each sounding interval, including chord boundaries", () => {
  const degreePc = new Map([
    ["1", 0], ["♭9", 1], ["♭2", 1], ["2", 2], ["9", 2], ["♯9", 3], ["♭3", 3], ["3", 4],
    ["4", 5], ["11", 5], ["♯4", 6], ["♯11", 6], ["♭5", 6], ["5", 7], ["♯5", 8], ["♭6", 8],
    ["♭13", 8], ["6", 9], ["13", 9], ["♭7", 10], ["7", 11], ["maj7", 11],
  ]);
  const tones = {
    major7: [0, 2, 4, 7, 9, 11],
    major6: [0, 2, 4, 7, 9],
    minor7: [0, 2, 3, 5, 7, 10],
    minor11: [0, 2, 3, 5, 7, 10],
    minormaj7: [0, 2, 3, 5, 7, 11],
    dominant7: [0, 2, 4, 7, 9, 10],
    dominant9: [0, 2, 4, 7, 9, 10],
    dominant7b9: [0, 1, 4, 7, 10],
    dominant7b13: [0, 4, 8, 10],
  };
  const excused = new Map([
    ["classic-major-thirds:major-home", new Set([5])],
    ["classic-major-fourths:major-home", new Set([5])],
    ["classic-major-sixths:lydian-from-fifth", new Set([6])],
    ["classic-bebop-resolution:five-one", new Set([11])],
    ["classic-bebop-resolution:five-to-six", new Set([11])],
    ["classic-blue-third:into-dominant", new Set([3])],
    ["classic-blue-third:dominant-home", new Set([3])],
  ]);
  const pc = (value) => ((value % 12) + 12) % 12;

  for (const study of contract.studies) {
    const lick = entryById(study.id).lick;
    assert.deepEqual(study.applicationSoundings.map((claim) => claim.id), study.applications, study.id);
    for (const claim of study.applicationSoundings) {
      const def = entryById(study.id).practiceDefinitions(lick).find((item) => item.id === claim.id);
      const variant = def.variants[0];
      assert.equal(variant.elements, lick.elements, `${study.id} ${claim.id} keeps the home pitches`);
      if (claim.line) assert.ok(def.description.includes(claim.line), `${study.id} ${claim.id}`);
      const slots = [];
      let cursor = 0;
      for (const step of variant.pattern) {
        slots.push({ ...step, start: cursor, end: cursor + step.beats });
        cursor += step.beats;
      }
      let beat = 0;
      const sounded = [];
      for (const element of lick.elements) {
        if (element.type === "note") {
          const start = beat;
          const end = beat + element.beats;
          const active = slots.filter((slot) => slot.start < end - 1e-6 && slot.end > start + 1e-6);
          assert.equal(active.length, 1, `${study.id} ${claim.id} note at ${start} crosses a chord`);
          sounded.push({ pc: pc(element.interval - active[0].root), slot: active[0] });
        }
        beat += element.beats;
      }
      assert.deepEqual(
        sounded.map((note) => note.pc),
        claim.degrees.map((degree) => {
          assert.ok(degreePc.has(degree), degree);
          return degreePc.get(degree);
        }),
        `${study.id} ${claim.id}`,
      );
      const colors = excused.get(`${study.id}:${claim.id}`) ?? new Set();
      const soundedPcs = new Set(sounded.map((note) => note.pc));
      for (const color of colors) assert.ok(soundedPcs.has(color), `${study.id} ${claim.id} color ${color}`);
      for (const slot of slots) {
        const notes = sounded.filter((note) => note.slot === slot);
        for (const quality of slot.qualities) {
          const allowed = tones[quality];
          assert.ok(allowed, quality);
          for (const note of notes) {
            assert.ok(
              allowed.includes(note.pc) || colors.has(note.pc),
              `${study.id} ${claim.id} ${quality} rejects pc ${note.pc}`,
            );
          }
        }
      }
    }
  }

  const adapted = entryById("classic-dominant-seventh").practiceDefinitions(entryById("classic-dominant-seventh").lick)
    .find((item) => item.id === "minor-into-dominant");
  assert.match(adapted.description, /♭9/);
  assert.match(adapted.description, /♭7–5–3–1/);
  assert.doesNotMatch(adapted.description, /♭3–5–♭7–1/);
  const fourths = entryById("classic-major-fourths").practiceDefinitions(entryById("classic-major-fourths").lick)
    .find((item) => item.id === "major-from-fifth");
  assert.match(fourths.description, /9–5/);
  assert.doesNotMatch(fourths.description, /2–7/);
});

test("application harmony names the chord family and the sounded colors", () => {
  const leading = definition("classic-minor-leading-tone", "minor-home");
  const leadingHarmony = describeApplicationHarmony({
    definition: leading,
    variant: leading.variants[0],
    lick: entryById(leading.lickId).lick,
  });
  assert.equal(leadingHarmony.isSingleChord, true);
  assert.equal(leadingHarmony.bottom, "m△7");
  assert.equal(leadingHarmony.degreeLabel, "1");
  assert.equal(leadingHarmony.degreesLabel, "7 · 1 · ♭3 · 5");
  assert.equal(leadingHarmony.groupFamily, "minor");

  const cadence = definition("classic-minor-leading-tone", "minor-cadence");
  const cadenceHarmony = describeApplicationHarmony({
    definition: cadence,
    variant: cadence.variants[0],
    lick: entryById(cadence.lickId).lick,
  });
  assert.equal(cadenceHarmony.isSingleChord, false);
  assert.equal(cadenceHarmony.bottom, "V7→i");
  assert.equal(cadenceHarmony.groupFamily, "progression");

  const dominant = definition("classic-dominant-seventh", "dominant-home");
  const dominantHarmony = describeApplicationHarmony({
    definition: dominant,
    variant: dominant.variants[0],
    lick: entryById(dominant.lickId).lick,
  });
  assert.equal(dominantHarmony.bottom, "7");
  assert.equal(dominantHarmony.degreesLabel, "1 · 3 · 5 · ♭7");
  assert.equal(dominantHarmony.groupFamily, "dominant");

  const bebopHarmony = describeApplicationHarmony({
    definition: definition("classic-bebop-resolution", "five-one"),
    variant: definition("classic-bebop-resolution", "five-one").variants[0],
    lick: entryById("classic-bebop-resolution").lick,
  });
  assert.equal(bebopHarmony.isSingleChord, false);
  assert.equal(bebopHarmony.bottom, "V7→I");
  assert.equal(bebopHarmony.groupFamily, "progression");

  const guideHarmony = describeApplicationHarmony({
    definition: definition("classic-guide-tone-cadence", "two-five-one"),
    variant: definition("classic-guide-tone-cadence", "two-five-one").variants[0],
    lick: entryById("classic-guide-tone-cadence").lick,
  });
  assert.equal(guideHarmony.bottom, "ii–V–I");
  assert.equal(guideHarmony.groupFamily, "progression");

  const blueHarmony = describeApplicationHarmony({
    definition: definition("classic-blue-third", "dominant-home"),
    variant: definition("classic-blue-third", "dominant-home").variants[0],
    lick: entryById("classic-blue-third").lick,
  });
  assert.equal(blueHarmony.bottom, "7");
  assert.equal(blueHarmony.groupFamily, "dominant");
  assert.equal(blueHarmony.degreesLabel, "5 · ♭7 · ♯9 · 3");

  const minorEleventh = definition("classic-major-fifths", "minor-eleventh");
  const eleventhHarmony = describeApplicationHarmony({
    definition: minorEleventh,
    variant: minorEleventh.variants[0],
    lick: entryById(minorEleventh.lickId).lick,
  });
  assert.equal(eleventhHarmony.degreeLabel, "♭3");
  assert.equal(eleventhHarmony.bottom, "m7");
  assert.equal(eleventhHarmony.groupFamily, "minor");

  const grouped = groupChartApplications(catalog.definitions.filter((item) => item.lickId.startsWith("classic-")).map((def) => ({
    info: describeApplicationHarmony({
      definition: def,
      variant: def.variants[0],
      lick: entryById(def.lickId).lick,
    }),
  })));
  assert.deepEqual(grouped.map((bucket) => bucket.family), ["minor", "major", "dominant", "progression"]);
});

test("Learn and Master grading accept the written line and reject a wrong pitch", () => {
  const lick = entryById("classic-minor-leading-tone").lick;
  const notes = expectedNotes(lick, "A", "trombone");
  const correct = gradePerformance({ expected: notes, observations: synthTrack(notes), tempo: 96 });
  assert.equal(correct.passed, true);
  assert.ok(correct.notes.every((note) => note.passed && note.kind === "ok"));

  const wrongNotes = notes.map((note, index) => (index >= notes.length - 2 ? { ...note, midi: note.midi + 1 } : note));
  const wrong = gradePerformance({ expected: notes, observations: synthTrack(wrongNotes), tempo: 96 });
  assert.equal(wrong.passed, false);
  assert.equal(wrong.notes.at(-1).passed, false);

  const raised = notes.map((note) => ({ ...note, midi: note.midi + 12 }));
  const octave = gradePerformance({ expected: notes, observations: synthTrack(raised), tempo: 96 });
  assert.ok(octave.notes.every((note) => note.octaveError && note.kind === "octave"));

  for (const kind of ["learn", "master"]) {
    const octave = octaveModeForLesson(kind, false);
    assert.equal(runFollower(notes.map((note) => note.midi), followerFrames(notes), 0, { octave }).passed, true);
    assert.equal(runFollower(notes.map((note) => note.midi), followerFrames(wrongNotes), 0, { octave }).reason, "wrong");
  }
  assert.equal(runFollower(notes.map((note) => note.midi), followerFrames(raised), 0, { octave: "written" }).passed, false);
  assert.equal(runFollower(notes.map((note) => note.midi), followerFrames(raised), 0, { octave: "any" }).passed, true);

  const learnId = "classic-minor-leading-tone-learn";
  const integrateId = catalog.lessons.find((lesson) => lesson.moduleId === "classic-minor-leading-tone").id;
  const afterQuiz = recordQuizPass(emptyMastery(), learnId, "A");
  const afterLearn = recordLearnPass(afterQuiz, integrateId, "A");
  assert.equal(afterLearn.lessons[learnId], undefined);
  assert.equal(afterLearn.lessons[integrateId], undefined);
  assert.equal(isKeyMastered(afterLearn, "A", "classic-minor-leading-tone"), false);

  const phraseIds = ["classic-bebop-resolution", "classic-guide-tone-cadence", "classic-blue-third"];
  for (const id of phraseIds) {
    for (const keyId of TWELVE_KEY_IDS) {
      for (const displayMode of ["concert", "trumpet", "trombone"]) {
        const phrase = entryById(id).lick;
        const notes = expectedNotes(phrase, keyId, displayMode);
        const correct = gradePerformance({ expected: notes, observations: synthTrack(notes), tempo: 120 });
        assert.equal(correct.passed, true, `${id} ${keyId} ${displayMode}`);
        const longNotes = notes.filter((note) => note.beats >= 1.5);
        const wrongNotes = notes.map((note) => (longNotes.includes(note) ? { ...note, midi: note.midi + 1 } : note));
        const wrong = gradePerformance({ expected: notes, observations: synthTrack(wrongNotes), tempo: 120 });
        assert.equal(wrong.passed, false, `${id} ${keyId} ${displayMode} wrong target`);
        assert.equal(wrong.notes.find((note) => note.startBeat === longNotes[0].startBeat).passed, false, `${id} target note`);
        const raised = notes.map((note) => ({ ...note, midi: note.midi + 12 }));
        const octave = gradePerformance({ expected: notes, observations: synthTrack(raised), tempo: 120 });
        assert.ok(octave.notes.every((note) => note.octaveError && note.kind === "octave"), `${id} ${keyId} ${displayMode} octave`);
      }
    }
    const phrase = entryById(id).lick;
    const notes = expectedNotes(phrase, phrase.defaultKeyId, "trombone");
    const wrongNotes = notes.map((note, index) => (index === 0 ? { ...note, midi: note.midi + 2 } : note));
    for (const kind of ["learn", "master"]) {
      const octave = octaveModeForLesson(kind, false);
      assert.equal(runFollower(notes.map((note) => note.midi), followerFrames(notes), 0, { octave }).passed, true, id);
      assert.equal(runFollower(notes.map((note) => note.midi), followerFrames(wrongNotes), 0, { octave }).reason, "wrong", id);
    }
    const moduleLesson = catalog.lessons.find((lesson) => lesson.moduleId === id).id;
    const passed = recordLearnPass(recordQuizPass(emptyMastery(), `${id}-learn`, "C"), moduleLesson, "C");
    assert.equal(passed.lessons[`${id}-learn`], undefined, id);
    assert.equal(isKeyMastered(passed, "C", id), false, id);
  }
});

function classicMei(lick, keyId, displayMode) {
  const key = getKey(keyId);
  const shownKey = displayKey(key, displayMode, lick.keyQuality);
  const clef = instrumentFromDisplay(displayMode)?.clef ?? "bass";
  const octave = lickOctaveForKey(lick, key.pc, displayMode);
  const signature = keySignatureByLetter(shownKey);
  const count = keySignatureCount(shownKey);
  const keysig = count === 0 ? "0" : count > 0 ? `${count}s` : `${-count}f`;
  const measures = [];
  let written = new Map();
  let tokens = [];
  let measureBeat = 0;
  let noteCount = 0;
  const pushMeasure = () => {
    measures.push(tokens);
    tokens = [];
    written = new Map();
    measureBeat = 0;
  };
  for (const element of lick.elements) {
    if (measureBeat >= 4 - 1e-9) pushMeasure();
    if (element.type === "rest") {
      tokens.push({
        beats: element.beats,
        beamable: false,
        tuplet: false,
        xml: `<rest ${meiDurAttrs(element.beats)}/>`,
      });
    } else {
      const shownMidi = concertMidiToWritten(melodyMidiForInterval(key.pc, element.interval, 0, octave), displayMode);
      const spelled = spellMelodyMidi(shownMidi, shownKey, {
        diatonicStep: element.diatonicStep,
        cellTonicInterval: 0,
        lickKeyQuality: lick.keyQuality,
      });
      const pitch = `${spelled.letter}${spelled.octave}`;
      const current = written.get(pitch) ?? signature[spelled.letter] ?? 0;
      let accid = "";
      if (spelled.acc !== current) {
        const code = { "-2": "ff", "-1": "f", 0: "n", 1: "s", 2: "ss" }[spelled.acc];
        accid = ` accid="${code}"`;
        written.set(pitch, spelled.acc);
      }
      noteCount += 1;
      const pname = spelled.letter.toLowerCase();
      tokens.push({
        beats: element.beats,
        beamable: element.beats < 1 - 1e-6,
        tuplet: false,
        pname,
        oct: spelled.octave,
        xml: `<note xml:id="n${noteCount}" pname="${pname}" oct="${spelled.octave}" ${meiDurAttrs(element.beats)}${accid}></note>`,
      });
    }
    measureBeat += element.beats;
  }
  if (tokens.length) measures.push(tokens);
  const clefAttrs = clef === "bass" ? 'clef.shape="F" clef.line="4"' : 'clef.shape="G" clef.line="2"';
  const body = measures.map((measureTokens, index) => {
    const layer = groupLayerTokens(measureTokens, clef, 0);
    const right = index === measures.length - 1 ? ' right="end"' : "";
    return `<measure n="${index + 1}"${right}><staff n="1"><layer n="1">${layer}</layer></staff></measure>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.0">
  <meiHead><fileDesc><titleStmt><title>DuoJazz</title></titleStmt><pubStmt/></fileDesc></meiHead>
  <music><body><mdiv><score>
    <scoreDef><staffGrp><staffDef n="1" lines="5" ${clefAttrs} keysig="${keysig}" meter.count="4" meter.unit="4"/></staffGrp></scoreDef>
    <section>${body}</section>
  </score></mdiv></body></music>
</mei>`;
}

function decodeMeiMidis(mei, shownKey) {
  const signature = keySignatureByLetter(shownKey);
  const values = { s: 1, f: -1, ss: 2, ff: -2, n: 0 };
  const midis = [];
  const measures = mei.match(/<measure\b[\s\S]*?<\/measure>/g) ?? [mei];
  for (const measure of measures) {
    const written = new Map();
    for (const match of measure.matchAll(/<note\b([^>]*)\/?>/g)) {
      const attrs = match[1];
      const pname = attrs.match(/pname="([a-g])"/)[1];
      const oct = Number(attrs.match(/oct="(-?\d+)"/)[1]);
      const letter = pname.toUpperCase();
      const accid = attrs.match(/accid="(ss|ff|s|f|n)"/);
      const pitch = `${letter}${oct}`;
      const acc = accid ? values[accid[1]] : (written.get(pitch) ?? signature[letter] ?? 0);
      written.set(pitch, acc);
      midis.push(midiForSpelledPitch(letter, acc, oct));
    }
  }
  return midis;
}

test("MEI uses production duration and spelling, and Verovio engraves the line", async () => {
  const cases = [
    ["classic-minor-leading-tone", "A", "concert"],
    ["classic-minor-leading-tone", "F#", "concert"],
    ["classic-minor-leading-tone", "F#", "trumpet"],
    ["classic-dominant-seventh", "G", "trombone"],
    ["classic-major-sixths", "Bb", "trombone"],
    ["classic-bebop-resolution", "C", "concert"],
    ["classic-bebop-resolution", "Gb", "trombone"],
    ["classic-guide-tone-cadence", "C", "trombone"],
    ["classic-guide-tone-cadence", "F#", "trumpet"],
    ["classic-blue-third", "F", "trombone"],
    ["classic-blue-third", "F", "trumpet"],
  ];
  for (const [id, keyId, displayMode] of cases) {
    const lick = entryById(id).lick;
    const mei = classicMei(lick, keyId, displayMode);
    const shownKey = displayKey(getKey(keyId), displayMode, lick.keyQuality);
    const expected = placedMidis(lick, keyId, displayMode).map((midi) => concertMidiToWritten(midi, displayMode));
    assert.equal((mei.match(/<note\b/g) ?? []).length, sounding(lick.elements).length);
    assert.deepEqual(decodeMeiMidis(mei, shownKey), expected);
    if (id === "classic-minor-leading-tone" && keyId === "A" && displayMode === "concert") {
      assert.match(mei, /pname="g"[^>]*accid="s"/);
      assert.match(mei, /clef.shape="F"/);
    }
    if (id === "classic-minor-leading-tone" && keyId === "F#" && displayMode === "concert") {
      assert.match(mei, /pname="e"[^>]*accid="s"/);
    }
    if (displayMode === "trumpet") assert.match(mei, /clef.shape="G"/);
    if (id === "classic-dominant-seventh") {
      assert.match(mei, /pname="f"[^>]*accid="n"|accid="n"[^>]*pname="f"/);
      assert.match(mei, /clef.shape="F"/);
    }
    if (id === "classic-bebop-resolution" && keyId === "C") {
      assert.equal((mei.match(/<measure\b/g) ?? []).length, 2);
      assert.match(mei, /pname="f"[^>]*accid="s"/);
      assert.match(mei, /pname="f"[^>]*accid="n"/);
      assert.equal((mei.match(/<rest\b/g) ?? []).length, 1);
    }
    if (id === "classic-bebop-resolution" && keyId === "Gb") {
      assert.match(mei, /pname="c"[^>]*accid="n"/);
      assert.match(mei, /pname="c"[^>]*accid="f"/);
      assert.match(mei, /clef.shape="F"/);
    }
    if (id === "classic-guide-tone-cadence") {
      assert.equal((mei.match(/<measure\b/g) ?? []).length, 2);
      assert.equal((mei.match(/<rest\b/g) ?? []).length, 1);
    }
    if (id === "classic-blue-third" && displayMode === "trombone") {
      assert.match(mei, /pname="a"[^>]*accid="f"/);
      assert.match(mei, /pname="a"[^>]*accid="n"/);
      assert.match(mei, /dots="1"/);
      assert.match(mei, /clef.shape="F"/);
      assert.equal((mei.match(/<rest\b/g) ?? []).length, 1);
    }
  }

  const file = path.resolve("js/vendor/verovio-6.3.0.js");
  const code = readFileSync(file, "utf8");
  const mod = { exports: {} };
  const load = new Function("exports", "require", "module", "__filename", "__dirname", code);
  load(mod.exports, createRequire(file), mod, file, path.dirname(file));
  const verovio = await new Promise((resolve) => {
    if (mod.exports.module?._vrvToolkit_constructor) resolve(mod.exports);
    else mod.exports.module.onRuntimeInitialized = () => resolve(mod.exports);
  });
  const toolkit = new verovio.toolkit();
  toolkit.setOptions(verovioOptions({}, 720));
  function noteStarts(lick) {
    const starts = [];
    let beat = 0;
    for (const element of lick.elements) {
      if (element.type === "note") starts.push(beat);
      beat += element.beats;
    }
    return starts;
  }

  function renderPhrase(id, keyId, displayMode) {
    const lick = entryById(id).lick;
    const mei = classicMei(lick, keyId, displayMode);
    assert.ok(toolkit.loadData(mei), `${id} ${keyId} ${displayMode}`);
    const pageCount = Number(toolkit.getPageCount());
    let notes = 0;
    for (let page = 1; page <= pageCount; page += 1) {
      notes += (toolkit.renderToSVG(page).match(/\sclass="note"/g) ?? []).length;
    }
    const starts = noteStarts(lick);
    const timemap = toolkit.renderToTimemap({ includeMeasures: true, includeRests: true });
    const onsets = timemap.filter((event) => event.on?.some((eventId) => /^n\d+$/.test(eventId))).map((event) => event.qstamp);
    assert.equal(notes, sounding(lick.elements).length, `${id} engraved notes`);
    assert.deepEqual(onsets, starts, `${id} onsets`);
    const phrase = sounding(lick.elements).map((element, index) => ({ type: "note", beat: starts[index], beats: element.beats }));
    assert.equal(playbackTimemap(timemap, [], 120, false), timemap);
    const swung = playbackTimemap(timemap, phrase, 120, true);
    const swungOn = swung.filter((event) => event.on?.some((eventId) => /^n\d+$/.test(eventId))).map((event) => event.qstamp);
    const offbeat = starts.findIndex((start, index) => index > 0 && phrase[index].beats < 1 && Math.abs((start % 1) - 0.5) < 1e-6);
    if (offbeat > 0) assert.ok(swungOn[offbeat] > starts[offbeat], `${id} swing`);
    return { starts, swungOn };
  }

  const leading = renderPhrase("classic-minor-leading-tone", "A", "trombone");
  assert.ok(leading.swungOn[1] > leading.starts[1]);
  renderPhrase("classic-bebop-resolution", "C", "trombone");
  renderPhrase("classic-guide-tone-cadence", "C", "trombone");
  renderPhrase("classic-blue-third", "F", "trombone");
});
