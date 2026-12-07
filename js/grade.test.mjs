import test from "node:test";
import assert from "node:assert/strict";
import {
  PASS_THRESHOLD,
  expectedNotesFor,
  finishCard,
  gradePerformance,
  gradeSession,
  hasPitchTake,
  synthTrack,
  centsBetween,
} from "./grade.js";
import { createSession, jumpToCard, currentKeyId, skipResult, wrapupCopy } from "./session.js";
import {
  emptyMastery,
  medalForCount,
  displayMedal,
  homeMedalMark,
  recordLearnPass,
  recordQuizPass,
  isKeyMastered,
  lessonPassedCount,
  lessonPassedKeys,
  normalizeMastery,
} from "./medals.js";
import { PitchMonitor, micCopy } from "./pitch.js";

function learnQuiz() {
  return jumpToCard(createSession({ lessonId: "learn-lick", startKeyId: "G" }), "quiz");
}

test("correct synthetic track passes around the 80% threshold", () => {
  const session = learnQuiz();
  const expected = expectedNotesFor(session);
  assert.equal(expected.length, 6);
  assert.equal(expected[0].startBeat, 0);
  const result = gradePerformance({
    expected,
    observations: synthTrack(expected),
    tempo: 96,
  });
  assert.equal(result.passed, true);
  assert.equal(result.percent, 100);
  assert.equal(result.correction, null);
});

test("timestamp windows retain input-order ties and work on out-of-order takes", () => {
  const expected = [0, 0.5].map((startBeat, index) => ({
    midi: 69, beats: 0.5, startBeat, number: index + 1, bar: 1,
  }));
  const observations = [
    { beat: -0.125, hz: 440, amp: 0.2 },
    { beat: 0.125, hz: 440, amp: 0.2 },
    { beat: 0.5, hz: 440, amp: 0.2 },
  ];
  const grade = (rows) => gradePerformance({ expected, observations: rows, tempo: 96 });
  assert.deepEqual(grade(observations).notes.map(n => n.timingBeats), [-0.125, 0]);
  const reversed = observations.toReversed();
  assert.deepEqual(grade(reversed).notes.map(n => n.timingBeats), [0.125, 0]);
  assert.ok(observations.every(row => !Object.hasOwn(row, "used")));
});

test("a little flat within 50 cents still passes; 80 cents fails as flat", () => {
  const expected = expectedNotesFor(learnQuiz());
  const close = gradePerformance({
    expected,
    observations: synthTrack(expected, { cents: -40 }),
    tempo: 96,
  });
  assert.equal(close.passed, true);
  const wide = gradePerformance({
    expected,
    observations: synthTrack(expected, { cents: -80 }),
    tempo: 96,
  });
  assert.equal(wide.passed, false);
  assert.match(wide.correction, /flat/i);
  assert.ok(Math.abs(centsBetween(220 * 2 ** (-80 / 1200), 57)) > 50);
});

test("late onsets fail timing while the pitch can still be correct", () => {
  const expected = expectedNotesFor(learnQuiz());
  const late = gradePerformance({
    expected,
    observations: synthTrack(expected, { delayBeats: 0.9 }),
    tempo: 96,
  });
  assert.equal(late.passed, false);
  assert.match(late.correction, /late/i);
});

test("wrong octave is flagged but does not fail the note", () => {
  const expected = expectedNotesFor(learnQuiz());
  const result = gradePerformance({
    expected,
    observations: synthTrack(expected, { octave: 1 }),
    tempo: 96,
  });
  assert.equal(result.passed, true);
  assert.ok(result.notes.every((note) => note.octaveError && note.passed));
  assert.match(result.correction, /wrong octave/i);
});

test("silence fails every note", () => {
  const expected = expectedNotesFor(learnQuiz());
  const result = gradePerformance({
    expected,
    observations: synthTrack(expected, { silence: true }),
    tempo: 96,
  });
  assert.equal(result.passed, false);
  assert.equal(result.percent, 0);
  assert.match(result.correction, /didn't speak/i);
});

test("five of six notes is a pass; four of six is not", () => {
  const expected = expectedNotesFor(learnQuiz());
  const almost = synthTrack(expected.slice(0, 5));
  const pass = gradePerformance({ expected, observations: almost, tempo: 96 });
  assert.equal(pass.passedCount, 5);
  assert.equal(pass.passed, 5 / 6 >= PASS_THRESHOLD);
  const short = gradePerformance({
    expected,
    observations: synthTrack(expected.slice(0, 4)),
    tempo: 96,
  });
  assert.equal(short.passed, false);
});

test("integration quiz grades the cell at the door, not beat 0", () => {
  const session = jumpToCard(createSession({
    lessonId: "integrate-minor-home",
    startKeyId: "G",
  }), "quiz");
  const expected = expectedNotesFor(session);
  assert.equal(expected[0].bar, 7);
  assert.ok(expected[0].startBeat >= 24);
  const result = gradeSession(session, synthTrack(expected));
  assert.equal(result.passed, true);
  assert.equal(result.cardId, "play");
});

test("the play-along card is graded", () => {
  const session = createSession({ lessonId: "learn-lick" });
  const expected = expectedNotesFor(session);
  const result = gradeSession(session, synthTrack(expected));
  assert.equal(result.graded, true);
  assert.equal(result.cardId, "play");
});

test("Listen Your-turn take is graded like Play against the current octave", () => {
  const echo = { ...jumpToCard(createSession({ lessonId: "integrate-minor-home", melodyRegister: 1 }), "listen"), listenStage: "echo" };
  const expected = expectedNotesFor(echo);
  assert.equal(expected[0].midi, expectedNotesFor(jumpToCard(createSession({ lessonId: "integrate-minor-home" }), "play"))[0].midi + 12);
  const result = gradeSession(echo, synthTrack(expected));
  assert.equal(result.graded, true);
  assert.equal(result.passed, true);
  assert.equal(result.percent, 100);
  assert.equal(result.cardId, "play");
});

test("a graded card with no take reports Skipped and is never a pass", () => {
  const play = jumpToCard(createSession({ lessonId: "learn-lick" }), "play");
  const skippedPlay = finishCard(play, []);
  assert.equal(skippedPlay.outcome, "skipped");
  assert.equal(skippedPlay.graded, false);
  assert.equal(skippedPlay.passed, false);
  const quiz = jumpToCard(createSession({ lessonId: "learn-lick" }), "quiz");
  const skippedQuiz = finishCard(quiz, []);
  assert.equal(skippedQuiz.outcome, "skipped");
  assert.equal(skippedQuiz.passed, false);
  const silence = finishCard(play, [{ beat: 0, hz: 0, amp: 0 }]);
  assert.equal(silence.outcome, "skipped");
  const echo = createSession({ lessonId: "integrate-minor-home" });
  assert.equal(finishCard(echo, []).outcome, "skipped");
  assert.equal(finishCard(createSession({ lessonId: "learn-lick" }), []).outcome, "skipped");
});

test("pitch observations reset between cards so a leftover take cannot grade the next card", () => {
  const monitor = new PitchMonitor();
  const play = jumpToCard(createSession({ lessonId: "learn-lick", startKeyId: "G" }), "play");
  const expected = expectedNotesFor(play);
  monitor.feed(synthTrack(expected));
  assert.equal(hasPitchTake(monitor.observations), true);
  assert.equal(finishCard(play, monitor.observations).passed, true);
  monitor.reset();
  assert.equal(monitor.observations.length, 0);
  assert.equal(hasPitchTake(monitor.observations), false);
  const quiz = jumpToCard(createSession({ lessonId: "learn-lick", startKeyId: "G" }), "quiz");
  const leftoverWouldPass = finishCard(quiz, synthTrack(expectedNotesFor(quiz)));
  assert.equal(leftoverWouldPass.passed, true);
  const afterReset = finishCard(quiz, monitor.observations);
  assert.equal(afterReset.outcome, "skipped");
  assert.equal(afterReset.passed, false);
  monitor.feed(synthTrack(expected));
  monitor.reset();
  monitor.feed(synthTrack(expected));
  assert.equal(finishCard(play, monitor.observations).passed, true);
});

test("skipping a graded card is Skipped and never a pass", () => {
  const play = jumpToCard(createSession({ lessonId: "learn-lick" }), "play");
  const skipped = skipResult(play);
  assert.equal(skipped.outcome, "skipped");
  assert.equal(skipped.passed, false);
  assert.equal(skipped.graded, false);
  const copy = wrapupCopy({
    ...play,
    screen: "wrapup",
    cardResults: [
      { cardId: "play", ...skipped, correction: "1st note didn't speak", graded: true, passed: false, percent: 0, outcome: "missed" },
    ],
  });
  assert.equal(copy.heading, "Lesson complete");
  assert.equal(copy.kicker, "Learn");
  assert.equal(copy.grade.percent, 0);
  assert.equal(copy.grade.label, "0 of 12 keys passed");
  assert.equal(copy.results[0].summary, "0% · miss · 1st note didn't speak");
  assert.equal(copy.results[0].passed, false);
  assert.equal(copy.missed.length, 12);
  assert.equal(copy.missed[0].status, "failed");
  assert.equal(copy.missed[0].detail, "1st note didn't speak");
  assert.equal(copy.missed[1].status, "skipped");
});

test("medal thresholds are bronze 1, silver 6, gold 12", () => {
  assert.equal(medalForCount(0), "none");
  assert.equal(medalForCount(1), "bronze");
  assert.equal(medalForCount(5), "bronze");
  assert.equal(medalForCount(6), "silver");
  assert.equal(medalForCount(11), "silver");
  assert.equal(medalForCount(12), "gold");
  assert.equal(displayMedal("bronze"), "Bronze");
  assert.equal(displayMedal("none"), "No medal");
  assert.equal(homeMedalMark(0, "none"), "");
  assert.equal(homeMedalMark(2, "bronze"), "Bronze");
  assert.equal(homeMedalMark(6, "silver"), "Silver");
  assert.equal(homeMedalMark(12, "gold"), "Gold");
});

test("a key is mastered only from Master the lick", () => {
  let mastery = emptyMastery();
  mastery = recordQuizPass(mastery, "learn-lick", "G");
  mastery = recordQuizPass(mastery, "integrate-minor-home", "G");
  mastery = recordLearnPass(mastery, "master-lick", "G");
  assert.equal(isKeyMastered(mastery, "G"), false);
  assert.equal(mastery.medal, "none");
  mastery = recordQuizPass(mastery, "master-lick", "G");
  assert.equal(isKeyMastered(mastery, "G"), true);
  assert.equal(mastery.medal, "bronze");
  assert.equal(mastery.upgraded, true);
  const again = recordQuizPass(mastery, "master-lick", "C");
  assert.equal(again.masteredKeys.length, 2);
  assert.equal(again.medal, "bronze");
});

test("mastery is monotonic across keys and ignores later misses", () => {
  let mastery = emptyMastery();
  const keys = ["G", "C", "F", "Bb", "Eb", "Ab"];
  for (const key of keys) {
    mastery = recordQuizPass(mastery, "master-lick", key);
  }
  assert.equal(mastery.medal, "silver");
  assert.equal(mastery.masteredKeys.length, 6);
  const frozen = normalizeMastery(mastery);
  assert.equal(frozen.medal, "silver");
  assert.equal(lessonPassedCount(frozen, "master-lick"), 6);
  assert.deepEqual(lessonPassedKeys(frozen, "master-lick"), keys);
  assert.equal(currentKeyId(learnQuiz()), "G");
});

test("twelve mastered keys are gold and later passes do not demote", () => {
  let mastery = emptyMastery();
  for (const key of ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]) {
    mastery = recordQuizPass(mastery, "master-lick", key);
  }
  assert.equal(mastery.medal, "gold");
  assert.equal(mastery.masteredKeys.length, 12);
  const again = recordQuizPass(mastery, "integrate-altered-dominant", "C");
  assert.equal(again.medal, "gold");
  assert.equal(again.upgraded, false);
});

test("wrap-up copy surfaces score, pass, and the one correction", () => {
  const session = {
    ...learnQuiz(),
    screen: "wrapup",
    cardResults: [
      { cardId: "play", outcome: "missed", graded: true, passed: false, percent: 50, correction: "Bar 1 · 3rd note a little flat" },
    ],
  };
  const copy = wrapupCopy(session);
  assert.equal(copy.results[0].percent, 50);
  assert.equal(copy.results[0].correction, "Bar 1 · 3rd note a little flat");
  assert.equal(copy.results[0].summary, "50% · miss · Bar 1 · 3rd note a little flat");
  assert.equal(copy.missed[0].label, "G minor");
  assert.equal(copy.missed[0].detail, "Bar 1 · 3rd note a little flat");
});

test("trombone G minor Lesson 1 is graded in the written bass octave", () => {
  const session = createSession({
    lessonId: "learn-lick",
    startKeyId: "G",
    instrumentId: "trombone",
  });
  const notes = expectedNotesFor(session);
  assert.deepEqual(notes.map((note) => note.midi), [57, 55, 50, 46, 45, 43]);
});

test("mic copy covers denied, no-signal, and listening", () => {
  assert.match(micCopy("denied"), /blocked/i);
  assert.match(micCopy("no-signal"), /no signal/i);
  assert.equal(micCopy("listening"), "");
  assert.equal(micCopy("idle"), "");
  assert.match(micCopy("unsupported"), /ipad safari/i);
});
