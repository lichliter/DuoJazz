import test from 'node:test';
import assert from 'node:assert/strict';
import { CHART_LIBRARY, CHART_MODULES } from './registry.js';
import { advanceKey, createSession, recordBackingConfig, sessionPresentation, sessionScreenTitle, completeCard, wrapupCopy, wrapupNextModule } from './session.js';
import { chartBarFailure, chartPassFeedback, expectedNotesFor, gradePerformance, gradeSession, hzFromMidi, synthTrack } from './grade.js';
import { getKey, beatsToSeconds } from './music.js';
import { chordToneIntervals } from './chord-tones.js';
import { emptyMastery, recordQuizPass } from './medals.js';
import { sessionVinylTier } from './app-wrapup.js';
import { INSTRUMENTS } from './instruments.js';

test('timed charts cover every change at its actual duration and keep the full backing form', () => {
  for (const chart of CHART_LIBRARY) {
    const lesson = CHART_MODULES.find(module => module.id === `chart-${chart.id}`).lessons.find(lesson => lesson.chartTimed);
    for (const instrument of INSTRUMENTS) {
      const session = createSession({ lessonId: lesson.id, startKeyId: 'D', instrumentId: instrument.id, swing: false });
      const notes = expectedNotesFor(session), chords = chart.sections.flatMap(section => section.bars.flat());
      const bars = chart.sections.flatMap(section => section.bars).length;
      assert.equal(notes.length, chords.length * 4);
      let beat = 0;
      for (const [index, chord] of chords.entries()) {
        for (const [toneIndex, interval] of chordToneIntervals(chord.quality).entries()) {
          const note = notes[index * 4 + toneIndex];
          assert.equal(note.startBeat, beat + toneIndex * chord.durationBeats / 4);
          assert.equal(note.beats, chord.durationBeats / 4);
          assert.equal(note.midi % 12, (getKey('D').pc + chord.intervalFromTonic + interval + 120) % 12);
        }
        beat += chord.durationBeats;
      }
      const config = recordBackingConfig(session);
      assert.equal(config.lengthBeats, bars * 4);
      assert.equal(config.looping, false);
      assert.equal(config.includeModel, false);
      assert.equal(config.includeGuides, false);
      assert.equal(session.keyQueue.length, 1);
      assert.equal(sessionPresentation(session).hideStaff, true);
      assert.equal(sessionScreenTitle(session), chart.title);
    }
  }
});

test('timed grading rewards accurate timing, reports silence, and gives an overall grade', () => {
  const lesson = CHART_MODULES[0].lessons.find(lesson => lesson.chartTimed);
  const session = createSession({ lessonId: lesson.id, swing: false });
  const notes = expectedNotesFor(session);
  assert.equal(gradeSession(session, synthTrack(notes)).percent, 100);
  const late = gradeSession(session, synthTrack(notes, { delayBeats: 0.48 }));
  assert.ok(late.percent < 40);
  assert.equal(late.passed, false);
  const silent = gradeSession(session, []);
  assert.equal(silent.percent, 0);
  assert.equal(silent.passed, false);
  const partial = gradeSession(session, synthTrack(notes.filter((_, index) => index % 10 !== 0)));
  assert.ok(partial.percent >= 80 && partial.percent < 100);
  assert.equal(partial.passed, true);
  const done = completeCard(session, partial);
  assert.equal(done.screen, 'wrapup');
  const summary = wrapupCopy(done);
  assert.equal(summary.heading, 'Lesson complete');
  assert.equal(summary.kicker, 'Master');
  assert.equal(summary.grade.percent, partial.percent);
  assert.equal(summary.results.length, recordBackingConfig(session).lengthBeats / 4);
  assert.ok(summary.missed.length >= 1);
  assert.equal(wrapupNextModule(done), null);
});

test('half-bar chord tones follow swing timing and old per-chord passes never complete timed Master', () => {
  const parent = CHART_MODULES.find(module => module.id === 'chart-recordame');
  const lesson = parent.lessons.find(lesson => lesson.chartTimed);
  const straight = createSession({ lessonId: lesson.id, tempo: 96, swing: false });
  const swing = { ...straight, swing: true };
  const expected = expectedNotesFor(straight), swung = expectedNotesFor(swing);
  const eighth = expected.findIndex(note => note.startBeat % 1 === 0.5);
  assert.ok(eighth >= 0);
  assert.equal(swung[eighth].startBeat, beatsToSeconds(expected[eighth].startBeat, 96, true) * 96 / 60);
  assert.equal(gradeSession(swing, synthTrack(swung)).percent, 100);
  const practiced = recordQuizPass(emptyMastery(), parent.lessons.find(lesson => lesson.chartPractice).id, 'C');
  assert.deepEqual(practiced.lessons[lesson.id].passedKeys, []);
});

test('timed grading and bar dings use attacks when early notes ring across the beat', () => {
  const session = createSession({ lessonId: 'tones-chart-honeysuckle-rose-timed-master', tempo: 96, swing: false });
  const notes = expectedNotesFor(session);
  for (const early of [0, 0.6]) {
    const frames = [];
    const ding = chartPassFeedback(notes, session.tempo);
    let dings = 0;
    for (const [i, note] of notes.entries()) {
      const start = i === 0 ? 0 : note.startBeat - early;
      const end = (notes[i + 1]?.startBeat ?? note.startBeat + note.beats) - early - 0.07;
      for (let beat = start; beat < end; beat += 0.032) {
        frames.push({ beat, hz: hzFromMidi(note.midi), amp: 0.12 });
        if (ding(beat, frames)) dings++;
      }
    }
    const result = gradeSession(session, frames);
    assert.equal(result.passedCount, early ? 1 : notes.length);
    assert.equal(dings, early ? 0 : notes.at(-1).bar);
  }
});

test('a repeated pitch needs a release or new attack, including at the end of the count-in', () => {
  const expected = [0, 1].map((startBeat, i) => ({ startBeat, midi: 60, beats: 1, bar: 1, number: i + 1 }));
  const frames = Array.from({ length: 55 }, (_, i) => ({ beat: i / 32, hz: hzFromMidi(60), amp: 0.1 }));
  const grade = observations => gradePerformance({ expected, observations, tempo: 96, strictTiming: true }).passedCount;
  assert.equal(grade(frames), 1);
  assert.equal(grade(frames.filter(frame => frame.beat < 0.8 || frame.beat >= 1)), 2);
  assert.equal(grade(frames.map(frame => ({ ...frame, amp: frame.beat >= 0.9 && frame.beat < 1 ? 0.02 : 0.1 }))), 2);
  const countIn = frames.slice(0, 32).map(frame => ({ ...frame, beat: frame.beat - 1 }));
  assert.equal(grade([...countIn, ...frames]), 0);
});

test('timed Master grades quiet confident horns and ignores low-confidence noise', () => {
  const lesson = CHART_MODULES[0].lessons.find(lesson => lesson.chartTimed);
  const session = createSession({ lessonId: lesson.id, swing: false });
  const notes = expectedNotesFor(session);
  const quiet = synthTrack(notes, { amp: 0.004 }).map(frame => ({ ...frame, confidence: 0.95 }));
  assert.equal(gradeSession(session, quiet).passed, true);
  const noise = synthTrack(notes, { amp: 0.004 }).map(frame => ({ ...frame, confidence: 0.3 }));
  assert.equal(gradeSession(session, noise).percent, 0);
});

test('chart dings once for each fully correct bar and resumes feedback after a miss', () => {
  const lesson = CHART_MODULES[0].lessons.find(lesson => lesson.chartTimed);
  const session = createSession({ lessonId: lesson.id, swing: false });
  const notes = expectedNotesFor(session).filter(note => note.bar <= 3);
  const pitched = notes.filter((note, index) => note.bar !== 2 || index % 4 !== 0);
  const observations = [];
  const dingBeats = [];
  const check = chartPassFeedback(notes, session.tempo);
  for (const frame of synthTrack(pitched)) {
    observations.push(frame);
    if (check(frame.beat, observations)) dingBeats.push(frame.beat);
  }
  assert.deepEqual(dingBeats, [1, 3].map(bar => notes.filter(note => note.bar === bar).at(-1).startBeat));

  const firstBar = notes.filter(note => note.bar === 1);
  const lastBeat = firstBar.at(-1).startBeat;
  const learnCheck = chartPassFeedback(firstBar, session.tempo, { writtenOctave: true });
  assert.equal(learnCheck(lastBeat, synthTrack(firstBar, { octave: 1 })), false);
  assert.equal(learnCheck(lastBeat, synthTrack(firstBar)), true);

  let strict = true;
  const dynamic = chartPassFeedback(firstBar, session.tempo, { writtenOctave: () => strict });
  assert.equal(dynamic(lastBeat, synthTrack(firstBar, { octave: 1 })), false);
  strict = false;
  assert.equal(dynamic(lastBeat, synthTrack(firstBar, { octave: 1 })), true);
});

test('chart tier follows the selected key and sequence advancement preserves its starting tier', () => {
  const lessons = CHART_MODULES[0].lessons;
  const timed = lessons.find(lesson => lesson.chartTimed);
  const progress = recordQuizPass(emptyMastery(), timed.id, 'C');
  for (const [startKeyId, tier] of [['C', 'gold'], ['D', 'black']]) {
    assert.equal(sessionVinylTier(createSession({ lessonId: timed.id, startKeyId }), progress), tier);
  }
  const sequence = lessons.filter(lesson => lesson.kind === 'learn')
    .map(lesson => ({ lessonId: lesson.id, keyId: lesson.defaultKeyId }));
  let session = { ...createSession({ lessonId: sequence[0].lessonId, startKeyId: sequence[0].keyId }),
    sequence, sequenceIndex: 0, startVinylTier: 'bronze' };
  for (let i = 1; i < sequence.length; i++) {
    session = advanceKey(session);
    assert.equal(session.startVinylTier, 'bronze');
  }
});

function attackAt(note, beat) {
  return [0, 0.08, 0.16].map(offset => ({ beat: beat + offset, hz: hzFromMidi(note.midi), amp: 0.2 }));
}

function withEarlyDownbeats(notes, lead) {
  const frames = [];
  for (let i = 0; i < notes.length; i += 1) {
    const note = notes[i];
    const downbeat = i === 0 || notes[i - 1].bar !== note.bar;
    const next = notes[i + 1];
    const nextDownbeat = Boolean(next && next.bar !== note.bar);
    const start = note.startBeat + (downbeat ? lead : 0);
    const nextStart = next ? next.startBeat + (nextDownbeat ? lead : 0) : note.startBeat + note.beats;
    for (let beat = start; beat < nextStart - 0.13; beat += 0.032) {
      frames.push({ beat, hz: hzFromMidi(note.midi), amp: 0.12 });
    }
  }
  return frames;
}

test('Beat 1 attacks inside the timing window pass and a count-in hold still fails', () => {
  const session = createSession({ lessonId: 'tones-chart-honeysuckle-rose-timed-master', tempo: 96, swing: false });
  const notes = expectedNotesFor(session);
  for (const lead of [-0.042, -0.2]) {
    const frames = withEarlyDownbeats(notes, lead);
    const seen = [];
    const ding = chartPassFeedback(notes, session.tempo);
    let dings = 0;
    for (const frame of frames) {
      seen.push(frame);
      if (ding(frame.beat, seen)) dings += 1;
    }
    assert.equal(gradeSession(session, seen).passedCount, notes.length, `lead ${lead}`);
    assert.equal(dings, notes.at(-1).bar, `lead ${lead}`);
  }

  const repeated = [0, 1].map((startBeat, index) => ({ startBeat, midi: 60, beats: 1, bar: 1, number: index + 1, index }));
  const hold = (from, to) => {
    const frames = [];
    for (let beat = from; beat < to; beat += 1 / 32) frames.push({ beat, hz: hzFromMidi(60), amp: 0.1 });
    return frames;
  };
  const grade = observations => gradePerformance({ expected: repeated, observations, tempo: 96, strictTiming: true }).passedCount;
  assert.equal(grade([...hold(-1, 0), ...hold(0, 1.8)]), 0);
  assert.equal(grade([...hold(-0.042, 0.8), ...hold(1, 1.8)]), 2);
  assert.equal(grade([...hold(-0.2, 0.8), ...hold(1, 1.8)]), 2);
});

test('chartBarFailure reports the first missed chord tone and ignores silence', () => {
  const session = createSession({ lessonId: 'tones-chart-blue-bossa-0-learn', tempo: 96, swing: false });
  const notes = expectedNotesFor(session);
  const tempo = session.tempo;
  assert.equal(chartBarFailure(notes, [], tempo), null);
  assert.equal(chartBarFailure(notes, attackAt(notes[0], -1), tempo), null);
  for (const lead of [-0.042, -0.2]) {
    const earlyDownbeat = synthTrack(notes.map((note, index) => (
      index === 0 ? { ...note, startBeat: note.startBeat + lead } : note
    )));
    assert.equal(chartBarFailure(notes, earlyDownbeat, tempo), null, `lead ${lead}`);
    assert.equal(gradePerformance({ expected: notes, observations: earlyDownbeat, tempo, strictTiming: true }).passedCount, notes.length);
  }

  const wrong = chartBarFailure(notes, synthTrack(notes.map((note, index) => (
    index === 0 ? { ...note, midi: note.midi + 2 } : note
  ))), tempo);
  assert.equal(wrong.kind, 'wrong-note');
  assert.equal(wrong.index, 0);
  assert.equal(wrong.heardMidi, notes[0].midi + 2);
  assert.equal(wrong.expectedMidi, notes[0].midi);

  const flat = chartBarFailure(notes, synthTrack(notes, { cents: -60 }), tempo);
  assert.equal(flat.kind, 'slightly-flat');
  assert.equal(flat.index, 0);
  assert.ok(flat.cents <= -50 && flat.cents > -80);

  const veryFlat = chartBarFailure(notes, synthTrack(notes, { cents: -90 }), tempo);
  assert.equal(veryFlat.kind, 'very-flat');
  assert.ok(veryFlat.cents <= -80 && veryFlat.cents > -100);

  const high = chartBarFailure(notes, synthTrack(notes, { octave: 1 }), tempo, { writtenOctave: true });
  assert.equal(high.kind, 'wrong-octave-high');
  assert.equal(high.index, 0);
  assert.equal(high.heardMidi, notes[0].midi + 12);
  const low = chartBarFailure(notes, synthTrack(notes, { octave: -1 }), tempo, { writtenOctave: true });
  assert.equal(low.kind, 'wrong-octave-low');
  assert.equal(low.heardMidi, notes[0].midi - 12);
  assert.equal(chartBarFailure(notes, synthTrack(notes, { octave: 1 }), tempo), null);
  assert.equal(chartBarFailure(notes, synthTrack(notes, { octave: 1 }), tempo, { writtenOctave: false }), null);

  const early = chartBarFailure(notes, attackAt(notes[0], -0.5), tempo);
  assert.equal(early.kind, 'early');
  assert.equal(early.index, 0);
  assert.equal(early.heardMidi, notes[0].midi);

  const late = chartBarFailure(notes, attackAt(notes[0], 0.5), tempo);
  assert.equal(late.kind, 'late');
  assert.equal(late.index, 0);
  assert.equal(late.heardMidi, notes[0].midi);

  const missing = chartBarFailure(notes, synthTrack(notes.slice(0, -1)), tempo);
  assert.equal(missing.kind, 'silence');
  assert.equal(missing.index, notes.length - 1);
  assert.equal(missing.heardMidi, null);
  assert.equal(missing.cents, null);
});

test('a held tail from the previous bar is not an attack on the new bar', () => {
  const session = createSession({ lessonId: 'tones-chart-blue-bossa-0-learn', tempo: 96, swing: false });
  const notes = expectedNotesFor(session);
  const tempo = session.tempo;
  const tail = [];
  for (let beat = -1; beat <= -0.09; beat += 1 / 32) {
    tail.push({ beat, hz: hzFromMidi(65), amp: 0.2 });
  }
  assert.equal(chartBarFailure(notes, tail, tempo), null);

  const anticipated = [
    { beat: -0.05, hz: hzFromMidi(notes[0].midi + 2), amp: 0.2 },
    ...synthTrack(notes.slice(1)),
  ];
  const failure = chartBarFailure(notes, anticipated, tempo);
  assert.equal(failure.kind, 'wrong-note');
  assert.equal(failure.index, 0);
  assert.equal(failure.heardMidi, notes[0].midi + 2);
});

test('adjacent semitones are wrong notes and shifted octaves keep intonation', () => {
  const session = createSession({ lessonId: 'tones-chart-blue-bossa-0-learn', tempo: 96, swing: false });
  const notes = expectedNotesFor(session);
  const tempo = session.tempo;
  assert.equal(notes[0].midi, 55);
  const hear = (midi) => [
    ...synthTrack([{ ...notes[0], midi }]),
    ...synthTrack(notes.slice(1)),
  ];
  for (const writtenOctave of [false, true]) {
    for (const octave of [-1, 0, 1]) {
      for (const step of [-1, 1]) {
        const failure = chartBarFailure(notes, hear(notes[0].midi + step + octave * 12), tempo, { writtenOctave });
        assert.equal(failure.kind, 'wrong-note', `octave ${octave} step ${step} written ${writtenOctave}`);
        assert.equal(failure.heardMidi, notes[0].midi + step + octave * 12);
      }
    }
  }

  const at = (cents, octave) => chartBarFailure(
    notes,
    [...synthTrack([notes[0]], { cents, octave }), ...synthTrack(notes.slice(1))],
    tempo,
    { writtenOctave: false },
  );
  for (const octave of [-1, 0, 1]) {
    const flat = at(-60, octave);
    assert.equal(flat.kind, 'slightly-flat', `octave ${octave}`);
    assert.ok(Math.abs(flat.cents - (-60)) < 1, flat.cents);
    const sharp = at(60, octave);
    assert.equal(sharp.kind, 'slightly-sharp', `octave ${octave}`);
    assert.ok(Math.abs(sharp.cents - 60) < 1, sharp.cents);
    const veryFlat = at(-85, octave);
    assert.equal(veryFlat.kind, 'very-flat', `octave ${octave}`);
    assert.ok(Math.abs(veryFlat.cents - (-85)) < 1, veryFlat.cents);
    const verySharp = at(85, octave);
    assert.equal(verySharp.kind, 'very-sharp', `octave ${octave}`);
    assert.ok(Math.abs(verySharp.cents - 85) < 1, verySharp.cents);
  }
});

test('an omitted note does not inherit an attack inside a neighbor pass window', () => {
  const session = createSession({ lessonId: 'tones-chart-recordame-timed-master', tempo: 96, swing: true });
  const notes = expectedNotesFor(session);
  const omitted = notes.find((note) => note.bar === 8 && note.number === 30);
  const previous = notes[omitted.index - 1];
  assert.ok(Math.abs(previous.startBeat - 28) < 1e-9);
  assert.ok(Math.abs(omitted.startBeat - 28.652) < 0.01);
  const frames = synthTrack(notes.filter((note) => note.index !== omitted.index));
  frames.push({ beat: 28.18, hz: hzFromMidi(omitted.midi) * 2 ** (-60 / 1200), amp: 0.2 });
  frames.sort((a, b) => a.beat - b.beat);
  const result = gradeSession(session, frames);
  assert.equal(result.notes[omitted.index].heard, false);
  assert.equal(result.notes[omitted.index].kind, 'silence');
  assert.equal(result.notes[previous.index].passed, true);
  assert.match(result.correction, /Bar 8 · 30th note didn't speak/);
  const explained = chartBarFailure(notes, frames, session.tempo);
  assert.equal(explained.kind, 'silence');
  assert.equal(explained.index, omitted.index);

  const tempo = 96;
  const chord = [0, 1, 2].map((startBeat, index) => ({
    index, number: index + 1, startBeat, beats: 1, bar: 1, midi: 60,
  }));
  const stolen = [
    ...attackAt(chord[0], 0),
    { beat: 0.3, hz: hzFromMidi(61), amp: 0.2 },
    ...attackAt(chord[2], 2),
  ];
  const silent = chartBarFailure(chord, stolen, tempo);
  assert.equal(silent.kind, 'silence');
  assert.equal(silent.index, 1);

  const early = chartBarFailure(chord, [
    ...attackAt(chord[0], 0),
    ...attackAt(chord[1], 0.55),
    ...attackAt(chord[2], 2),
  ], tempo);
  assert.equal(early.kind, 'early');
  assert.equal(early.index, 1);

  const late = chartBarFailure(chord, [
    ...attackAt(chord[0], 0),
    ...attackAt(chord[1], 1.5),
    ...attackAt(chord[2], 2),
  ], tempo);
  assert.equal(late.kind, 'late');
  assert.equal(late.index, 1);
});

test('chartBarFailure excludes adjacent-bar pass windows on silent retries and barline omissions', () => {
  const slow = createSession({ lessonId: 'tones-chart-blue-bossa-0-learn', tempo: 72, swing: false });
  const slowNotes = expectedNotesFor(slow);
  // At 72 BPM a quarter note's strict pass window is ±0.45 beats; a passing beat-4
  // attack at 3.39 becomes -0.61 on the retry and must stay silent when nothing else plays.
  const prevBeatFour = [];
  for (let beat = -0.61; beat <= -0.15; beat += 1 / 32) {
    prevBeatFour.push({ beat, hz: hzFromMidi(slowNotes[3].midi), amp: 0.2 });
  }
  assert.equal(chartBarFailure(slowNotes, prevBeatFour, slow.tempo), null);

  const learn = createSession({ lessonId: 'tones-chart-blue-bossa-0-learn', tempo: 96, swing: false });
  const notes = expectedNotesFor(learn);
  // Omitting beat 1 with a carried attack at -1 from the previous chord reports silence, not wrong-note.
  const omittedRoot = chartBarFailure(notes, [
    { beat: -1, hz: hzFromMidi(notes[3].midi), amp: 0.2 },
    ...synthTrack(notes.slice(1)),
  ], learn.tempo);
  assert.equal(omittedRoot.kind, 'silence');
  assert.equal(omittedRoot.index, 0);

  // Omitting beat 4 while anticipating the next bar's root at 3.95 reports silence, not wrong-note.
  const omittedFourth = chartBarFailure(notes, [
    ...synthTrack(notes.slice(0, 3)),
    { beat: 3.95, hz: hzFromMidi(notes[0].midi), amp: 0.2 },
  ], learn.tempo);
  assert.equal(omittedFourth.kind, 'silence');
  assert.equal(omittedFourth.index, 3);

  // Silent bar with only an anticipated next-bar root at 3.95 stays silent.
  assert.equal(chartBarFailure(notes, [{ beat: 3.95, hz: hzFromMidi(notes[0].midi), amp: 0.2 }], learn.tempo), null);
});
