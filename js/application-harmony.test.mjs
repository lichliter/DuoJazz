import test from "node:test";
import assert from "node:assert/strict";
import {
  describeApplicationHarmony,
  describeChartApplicationChoice,
  findDefinitionVariant,
  formatApplySessionHeader,
  formatSessionApplicationLabel,
  groupChartApplications,
} from "./application-harmony.js";
import { transposeToneKey } from "./chord-tones.js";
import { INSTRUMENTS } from "./instruments.js";
import { phraseMEI } from "./mei.js";
import { getKey, wrapPc } from "./music.js";
import { LICKS, PRACTICE_CATALOG, applicationById, lessonById, lickById } from "./registry.js";
import { TWELVE_KEY_IDS } from "./session.js";

function chartChoiceInfo(moduleId, chartId, { concertKeyOverride = null, displayMode = "piano" } = {}) {
  const groups = PRACTICE_CATALOG.groups.filter((g) => g.moduleId === moduleId);
  const matches = groups.flatMap((group) =>
    group.choices.filter((choice) => choice.chartId === chartId).map((choice) => ({ group, choice })));
  return matches.map(({ group, choice }) => {
    const lesson = lessonById(choice.lessonId);
    const application = applicationById(lesson.applicationId);
    const lick = lickById(application.lickId);
    const { definition, variant } = findDefinitionVariant(
      application.workbookApplicationId,
      application.workbookVariantId,
    );
    const baseChart = PRACTICE_CATALOG.charts.find((c) => c.id === chartId);
    const concertKeyId = concertKeyOverride ?? lesson.defaultKeyId;
    const concertKey = getKey(concertKeyOverride ? concertKeyId : lesson.defaultKeyId);
    void baseChart;
    const info = describeChartApplicationChoice({
      definition,
      variant,
      lick,
      application,
      concertKey,
      displayMode,
    });
    return { group, choice, info };
  });
}

test("Cry Me a River on Recordame computes exact relative fractions, degrees, and concert pairings", () => {
  const items = chartChoiceInfo("cmar", "recordame");
  const byId = new Map(items.map((item) => [item.group.id, item.info]));

  assert.equal(byId.get("cmar:minor-home").top, "1m");
  assert.equal(byId.get("cmar:minor-home").bottom, "m7");
  assert.equal(byId.get("cmar:minor-home").degreesLabel, "9 · 1 · 5 · ♭3");
  assert.equal(byId.get("cmar:minor-home").line, "Am over Am7, Cm over Cm7 · bars 1, 5");

  assert.equal(byId.get("cmar:minor-fifth").top, "5m");
  assert.equal(byId.get("cmar:minor-fifth").bottom, "m7");
  assert.equal(byId.get("cmar:minor-fifth").degreesLabel, "13 · 5 · 9 · ♭7");
  assert.equal(byId.get("cmar:minor-fifth").line, "Em over Am7, Gm over Cm7 · bars 1, 5");

  assert.equal(byId.get("cmar:major-color").top, "6m");
  assert.equal(byId.get("cmar:major-color").bottom, "maj7");
  assert.equal(byId.get("cmar:major-color").degreesLabel, "7 · 6 · 3 · 1");
  assert.deepEqual(byId.get("cmar:major-color").concretePairs, [
    "Gm over B♭maj7",
    "Fm over A♭maj7",
    "E♭m over G♭maj7",
    "Dm over Fmaj7",
  ]);
  assert.equal(byId.get("cmar:major-color").line, "Gm over B♭maj7 (+3 more) · bars 9, 11, 13, 15");

  assert.equal(byId.get("cmar:lydian-major").top, "3m");
  assert.equal(byId.get("cmar:lydian-major").bottom, "maj7");
  assert.equal(byId.get("cmar:lydian-major").degreesLabel, "♯11 · 3 · 7 · 5");
  assert.deepEqual(byId.get("cmar:lydian-major").concretePairs, [
    "Dm over B♭maj7",
    "Cm over A♭maj7",
    "B♭m over G♭maj7",
    "Am over Fmaj7",
  ]);
  assert.equal(byId.get("cmar:lydian-major").line, "Dm over B♭maj7 (+3 more) · bars 9, 11, 13, 15");

  assert.equal(byId.get("cmar:altered-dominant").top, "♭2m");
  assert.equal(byId.get("cmar:altered-dominant").bottom, "7alt");
  assert.equal(byId.get("cmar:altered-dominant").degreesLabel, "♯9 · ♭9 · ♭13 · 3");
  assert.equal(byId.get("cmar:altered-dominant").line, "Fm over E7♯9 · bar 16");
});

test("Recordame transposition to E minor and tenor sax transposes concrete pairings accurately", () => {
  const delta = getKey("E").pc - getKey("A").pc;
  const transposed = PRACTICE_CATALOG.groups
    .filter((g) => g.moduleId === "cmar")
    .flatMap((group) => group.choices.filter((c) => c.chartId === "recordame").map((choice) => {
      const lesson = lessonById(choice.lessonId);
      const application = applicationById(lesson.applicationId);
      const lick = lickById(application.lickId);
      const { definition, variant } = findDefinitionVariant(
        application.workbookApplicationId,
        application.workbookVariantId,
      );
      const concertKey = getKey(transposeToneKey(lesson.defaultKeyId, delta));
      return [
        group.id,
        describeChartApplicationChoice({
          definition,
          variant,
          lick,
          application,
          concertKey,
          displayMode: "piano",
        }),
      ];
    }));
  const em = new Map(transposed);
  assert.equal(em.get("cmar:minor-fifth").line, "Bm over Em7, Dm over Gm7 · bars 1, 5");
  assert.equal(em.get("cmar:altered-dominant").line, "Cm over B7♯9 · bar 16");

  const tenor = new Map(chartChoiceInfo("cmar", "recordame", { displayMode: "tenor-sax" }).map((item) => [item.group.id, item.info]));
  assert.equal(tenor.get("cmar:minor-home").line, "Bm over Bm7, Dm over Dm7 · bars 1, 5");
  assert.equal(tenor.get("cmar:minor-fifth").line, "F♯m over Bm7, Am over Dm7 · bars 1, 5");
  assert.equal(tenor.get("cmar:altered-dominant").line, "Gm over F♯7♯9 · bar 16");
});

test("Special licks compute accurate relative shapes, degrees, and session labels", () => {
  const check = (wbApp, wbVar) => {
    const { definition, variant } = findDefinitionVariant(wbApp, wbVar);
    assert.ok(definition && variant, `${wbApp} / ${wbVar} exists`);
    return describeApplicationHarmony({ definition, variant, lick: lickById(definition.lickId) });
  };

  assert.equal(check("hsr:minor-fifth").compact, "5m / m7");
  assert.equal(check("hsr:halfdim").compact, "♭3m / ø7");
  assert.equal(check("hsr:altered-dominant", "original").compact, "5 alt / 7♭9");
  assert.equal(check("hsr:altered-dominant", "from-flat-seven").compact, "♭7 alt / 7alt");

  assert.equal(check("cbc:dominant").compact, "1 dom / 7");
  assert.equal(check("cbc:minor-ii").compact, "4 dom / m7");
  assert.equal(check("cbc:major-home").compact, "5 dom / maj7");
  assert.equal(check("cbc:lydian-major").compact, "6 dom / maj7");
  assert.equal(check("cbc:altered-dominant").compact, "♯4 dom / 7alt");

  assert.equal(check("1235:dominant", "root").compact, "1 maj / 7");
  assert.equal(check("1235:dominant", "ninth").compact, "2m / 7");
  assert.equal(check("1235:dominant", "fifth").compact, "5m / 7");
  assert.equal(check("1235:dominant", "flat-seven").compact, "♭7 maj / 7");
  assert.equal(check("1235:altered-dominant", "flat-six").compact, "♭6 maj / 7alt");
  assert.equal(check("1235:altered-dominant", "sharp-four").compact, "♯4 maj / 7alt");

  assert.equal(check("tisc:major-home", "minor-third").compact, "3m7 / maj7");
  assert.equal(check("tisc:minor-home", "flat-third").compact, "♭3△7 / m7");
  assert.equal(check("tisc:halfdim", "lydian-flat-five").compact, "♭5△♭5 / ø7");

  assert.equal(check("lg:lydian").compact, "1 Lyd / maj7");
  assert.equal(check("lg:dominant").compact, "♭7 Lyd / 7");
  assert.equal(check("lg:altered-dominant").compact, "3 Lyd / 7alt");
  assert.equal(check("lg:halfdim").compact, "♭5 Lyd / ø7");
  assert.equal(check("lg:dominant-flat-nine").compact, "♭2 Lyd / 7♭9");

  assert.equal(check("bb:major-home").compact, "5 maj / maj7");
  assert.equal(check("bb:minor-home").compact, "4 maj / m7");
  assert.equal(check("bb:dominant").compact, "1 dom / 7");
  assert.equal(check("bb:lydian-major").compact, "2 maj / maj7");
  assert.equal(check("bb:minor-from-flat-third").compact, "♭7 maj / m7");

  assert.equal(check("south-of-the-river-opening:lydian-major").compact, "5△7 / maj7");
  assert.equal(check("south-of-the-river-opening:minor-home").compact, "♭7△7 / m7");
  assert.equal(check("south-of-the-river-opening:dominant-sus").compact, "4△7 / 7sus");
  assert.equal(check("south-of-the-river-climb-and-landing:minor-home").compact, "♭6△7 / m7");
  assert.equal(check("south-of-the-river-climb-and-landing:major-home").compact, "4△7 / maj7");

  assert.equal(check("lotus-inspired:minor-cadence").compact, "1m / V7→i");
  assert.equal(check("se:dominant-targets", "third").compact, "→ 3 / 7");

  assert.equal(
    formatSessionApplicationLabel(applicationById("practice-cmar-minor-fifth-recordame")),
    "5m / m7 · Minor from the fifth",
  );
  assert.equal(
    formatSessionApplicationLabel(applicationById("minor-home")),
    "Minor home",
  );
});

function applyHeader(lessonId, keyId, displayMode = "concert") {
  const lesson = lessonById(lessonId);
  return formatApplySessionHeader({
    application: applicationById(lesson.applicationId),
    concertKey: getKey(keyId),
    displayMode,
  });
}

test("Apply session headers name the concrete relationship and color tones", () => {
  assert.deepEqual(applyHeader("apply-bb-major-home-learn", "G"), {
    title: "G over C△7",
    subtitle: "From the 5th · 9, 13",
  });
  assert.deepEqual(applyHeader("apply-bb-minor-home-learn", "G"), {
    title: "G over D−7",
    subtitle: "From the 4th · 9, 11, 13",
  });
  assert.deepEqual(applyHeader("apply-bb-dominant-learn", "G"), {
    title: "G7",
    subtitle: "Dominant seventh · 9, 11",
  });
  assert.deepEqual(applyHeader("apply-bb-lydian-major-learn", "G"), {
    title: "G over F△7♭5",
    subtitle: "From the 2nd · 9, ♯11, 13",
  });
  assert.deepEqual(applyHeader("apply-bb-minor-from-flat-third-learn", "G"), {
    title: "G over A−7",
    subtitle: "From the ♭7 · 9, 11",
  });
  assert.deepEqual(applyHeader("apply-bb-major-home-learn", "G", "trumpet"), {
    title: "A over D△7",
    subtitle: "From the 5th · 9, 13",
  });
  assert.deepEqual(applyHeader("apply-bb-minor-home-learn", "G", "trumpet"), {
    title: "A over E−7",
    subtitle: "From the 4th · 9, 11, 13",
  });

  assert.deepEqual(applyHeader("apply-cmar-minor-home-learn", "G"), {
    title: "G−7",
    subtitle: "From the root · 9",
  });
  assert.deepEqual(applyHeader("apply-lg-lydian-learn", "F"), {
    title: "F△7♭5",
    subtitle: "From the root · ♯11",
  });
  assert.deepEqual(applyHeader("apply-hsr-dominant-learn", "C"), {
    title: "Cm over F7",
    subtitle: "From the 5th · 9, 11, 13",
  });
  assert.deepEqual(applyHeader("apply-cbc-dominant-learn", "C"), {
    title: "G7",
    subtitle: "From the root · 9, 13",
  });
  assert.deepEqual(applyHeader("apply-cbc-minor-ii-learn", "C"), {
    title: "G7 over D−7",
    subtitle: "From the 4th · 9, 11",
  });
  assert.deepEqual(applyHeader("apply-cbc-major-home-learn", "C"), {
    title: "G7 over C△7",
    subtitle: "From the 5th · 9, ♯11, 13",
  });
  assert.deepEqual(applyHeader("apply-1235-minor-home-learn", "G"), {
    title: "G−7",
    subtitle: "Minor cell · 9",
  });
  assert.deepEqual(applyHeader("apply-fe-major-home-learn", "Bb"), {
    title: "B♭△7",
    subtitle: "From the root · 9",
  });
  assert.deepEqual(applyHeader("apply-fe-ii-v-learn", "Bb"), {
    title: "C−7 → F7",
    subtitle: "ii–V enclosure",
  });
  assert.deepEqual(applyHeader("apply-tm-ii-v-learn", "G"), {
    title: "A−7 → D7",
    subtitle: "ii–V movement",
  });
  assert.deepEqual(applyHeader("apply-tpr-ii-v-i-learn", "D"), {
    title: "E−7 → A7 → D△7",
    subtitle: "ii–V–I resolution",
  });
});

const DEGREE_LETTER_STEPS = {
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
};
const APPLY_ORDINAL_DEGREE = {
  root: "1",
  "2nd": "2",
  "3rd": "3",
  "4th": "4",
  "5th": "5",
  "6th": "6",
  "7th": "7",
};
const LETTER_INDEX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const PROGRESSION_FORBIDDEN = /A♯△7|D♯△7|G♯△7|E♯|B♯|C♭|F♭/;

function chordRootToken(symbol) {
  return String(symbol).match(/[A-G][♭♯]?/u)?.[0] ?? "";
}

test("Apply headers spell the named degree and keep jazz progression roots", () => {
  assert.deepEqual(applyHeader("apply-hsr-major-color-learn", "C"), {
    title: "Cm over E♭△7",
    subtitle: "From the 6th · 9, 13",
  });
  assert.deepEqual(applyHeader("apply-cmar-altered-dominant-learn", "C", "trumpet"), {
    title: "Dm over C♯7alt",
    subtitle: "From the ♭2 · ♭9, ♯9, ♭13",
  });
  assert.deepEqual(applyHeader("apply-cmar-altered-dominant-learn", "G"), {
    title: "Gm over F♯7alt",
    subtitle: "From the ♭2 · ♭9, ♯9, ♭13",
  });
  assert.deepEqual(applyHeader("apply-dct-ii-v-i-learn", "C"), {
    title: "C−7 → F7 → B♭△7",
    subtitle: "ii–V–I decoration",
  });
  assert.deepEqual(applyHeader("apply-ae-major-cell-learn", "C"), {
    title: "A over C△7",
    subtitle: "From the 6th · 9",
  });
  assert.deepEqual(applyHeader("apply-tisc-dominant-flat-nine-learn", "C"), {
    title: "C°△7 over D7♭9",
    subtitle: "From the ♭7 · ♭9, 13",
  });
  assert.deepEqual(applyHeader("apply-acvl-passing-diminished-learn", "C"), {
    title: "Dø7 over F°7",
    subtitle: "From the 6th · ♭13",
  });
  assert.deepEqual(applyHeader("apply-south-of-the-river-opening-lydian-major-learn", "C"), {
    title: "C△7 over F△7",
    subtitle: "From the 5th · 9, ♯11",
  });
  assert.deepEqual(applyHeader("apply-lg-dominant-learn", "C"), {
    title: "C Lyd over D7",
    subtitle: "From the ♭7 · 9, 13",
  });
  assert.deepEqual(applyHeader("apply-lg-dominant-learn", "F"), {
    title: "F Lyd over G7",
    subtitle: "From the ♭7 · 9, 13",
  });
  const minorHome = applyHeader("apply-cbc-minor-home-learn", "C");
  assert.match(minorHome.subtitle, /9/);
  assert.match(minorHome.subtitle, /11/);
  assert.match(minorHome.subtitle, /♯11/);
  assert.match(minorHome.subtitle, /♭13/);
  assert.equal(applyHeader("apply-bb-dominant-learn", "G").title, "G7");
  assert.equal(applyHeader("apply-se-major-targets-learn", "C").title, "C△7");
  assert.match(applyHeader("apply-se-major-targets-learn", "C").subtitle, /^Major targets/);
  assert.equal(applyHeader("apply-dlr-tritone-sub-learn", "C", "trumpet").title, "E♭7♯11 → D△7");
  assert.equal(applyHeader("apply-dlr-tritone-sub-learn", "Eb", "piano").title, "E7♯11 → E♭△7");
  assert.equal(applyHeader("apply-dlr-backdoor-learn", "Db", "piano").title, "B7 → C♯△7");

  const harmRoots = (lessonId, keyId, displayMode = "piano") => {
    const lesson = lessonById(lessonId);
    const inst = INSTRUMENTS.find((item) => item.id === displayMode) ?? INSTRUMENTS[0];
    const mei = phraseMEI(getKey(keyId), displayMode, lesson.applicationId, inst.clef);
    return [...mei.matchAll(/<harm\b[^>]*>([\s\S]*?)<\/harm>/g)]
      .map((match) => match[1].replace(/<[^>]+>/g, "").trim());
  };
  assert.deepEqual(harmRoots("apply-hsr-major-color-learn", "C"), ["EbM7"]);
  assert.deepEqual(harmRoots("apply-dct-ii-v-i-learn", "C"), ["C-7", "F7", "BbM7"]);
  assert.deepEqual(harmRoots("apply-dlr-tritone-sub-learn", "C", "trumpet"), ["Eb7#11", "DM7"]);

  assert.deepEqual(applyHeader("apply-tritone-ii-v-i-tritone-cadence-learn", "B"), {
    title: "C♯−7 → C7 → B△7", subtitle: "ii–♭II7–I",
  });
  assert.equal(PRACTICE_CATALOG.applyLessons.length, 167);
  const modes = INSTRUMENTS.map((instrument) => instrument.id);
  const NAT_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const PROG_STEPS = { 0: 0, 2: 1, 5: 3, 7: 4, 9: 5, 11: 6 };
  const rootInfo = (sym) => {
    const tok = chordRootToken(sym);
    const acc = tok[1] === "♭" ? -1 : tok[1] === "♯" ? 1 : 0;
    return { letter: tok[0], pc: wrapPc(NAT_PC[tok[0]] + acc) };
  };
  const failures = [];
  for (const lesson of PRACTICE_CATALOG.applyLessons) {
    const application = applicationById(lesson.applicationId);
    const { variant } = findDefinitionVariant(
      application.workbookApplicationId,
      application.workbookVariantId,
    );
    const multi = (variant?.pattern?.length ?? 0) > 1;
    for (const keyId of TWELVE_KEY_IDS) {
      for (const displayMode of modes) {
        const header = formatApplySessionHeader({
          application,
          concertKey: getKey(keyId),
          displayMode,
        });
        const where = `${lesson.id} ${keyId} ${displayMode}`;
        if (multi) {
          if (PROGRESSION_FORBIDDEN.test(header.title)) {
            failures.push(`${where}: ${header.title}`);
          }
          const parts = header.title.split(" → ").map(rootInfo);
          for (let index = 1; index < parts.length; index += 1) {
            const up = wrapPc(parts[index].pc - parts[index - 1].pc);
            const want = PROG_STEPS[up];
            const got = (LETTER_INDEX[parts[index].letter] - LETTER_INDEX[parts[index - 1].letter] + 7) % 7;
            // Tritone subs resolving onto E♭, A♭, or B♭ use standard jazz enharmonic E7→E♭, A7→A♭, B7→B♭
            // because exact minor-2nd letter spelling requires F♭/B♭♭/C♭ or D♯△7/G♯△7/A♯△7.
            const unavoidableTritoneEnharmonic = up === 11 && [3, 8, 10].includes(parts[index].pc) && got === 0;
            // ii–♭II7–I lowers the second degree chromatically before resolving.
            const loweredSecond = application.lickId === "tritone-ii-v-i" && up === 11 && got === 0;
            if (want != null && got !== want && !unavoidableTritoneEnharmonic && !loweredSecond) {
              failures.push(`${where}: ${header.title} (step ${index}: letter steps ${got}, want ${want})`);
            }
          }
        }
        if (!header.title.includes(" over ") || !header.subtitle.startsWith("From the ")) continue;
        const [shape, chord] = header.title.split(" over ");
        const token = header.subtitle.slice("From the ".length).split(" · ")[0].trim();
        const degree = APPLY_ORDINAL_DEGREE[token] ?? token;
        const want = DEGREE_LETTER_STEPS[degree];
        const got = (LETTER_INDEX[chordRootToken(shape)[0]] - LETTER_INDEX[chordRootToken(chord)[0]] + 7) % 7;
        if (want == null || got !== want) {
          failures.push(`${where}: ${header.title} / ${header.subtitle} (letter steps ${got}, want ${want})`);
        }
      }
    }
  }
  assert.equal(failures.length, 0, failures.slice(0, 12).join("\n"));
});

test("groupChartApplications groups Cry Me a River matches by chord family", () => {
  const recordameGroups = groupChartApplications(chartChoiceInfo("cmar", "recordame"));
  assert.deepEqual(
    recordameGroups.map((s) => s.heading),
    ["Over minor", "Over major", "Over dominant"],
  );

  const autumnGroups = groupChartApplications(chartChoiceInfo("cmar", "autumn-leaves"));
  assert.deepEqual(
    autumnGroups.map((s) => s.heading),
    ["Over minor", "Over major", "Over dominant", "Over half-diminished"],
  );
});

test("Every application variant in PRACTICE_CATALOG produces clean, bounded fraction labels", () => {
  const licks = new Map(LICKS.map((l) => [l.id, l]));
  for (const definition of PRACTICE_CATALOG.definitions) {
    const lick = licks.get(definition.lickId);
    assert.ok(lick, `Missing lick ${definition.lickId}`);
    for (const variant of definition.variants) {
      const h = describeApplicationHarmony({ definition, variant, lick });
      assert.ok(h.top.length > 0 && h.top.length <= 10, `${definition.lickId}:${definition.id}/${variant.id} top="${h.top}"`);
      assert.ok(h.bottom.length > 0 && h.bottom.length <= 10, `${definition.lickId}:${definition.id}/${variant.id} bottom="${h.bottom}"`);
      assert.ok(h.compact.length > 0);
      assert.ok(h.spoken.length > 0);
      assert.ok(h.groupFamily.length > 0);
      assert.ok(h.groupHeading.length > 0);
      assert.equal(/undefined|NaN|null/.test(h.compact), false, `${definition.lickId}:${definition.id}/${variant.id}: ${h.compact}`);
    }
  }
});
