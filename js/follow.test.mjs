import test from "node:test";
import assert from "node:assert/strict";
import { expectedNotesFor, hzFromMidi } from "./grade.js";
import { displayKey, getKey, midiForSpelledPitch } from "./music.js";
import { createSession, currentKeyId, sessionKeyQuality, TWELVE_KEY_IDS } from "./session.js";
import { addTone, rms, yinPitch } from "./sound-yin.js";
import {
  AMP_FLOOR,
  APPLY_MATCH_COOLDOWN_MS,
  CONFIDENCE_MIN,
  FOLLOW_CENTS,
  NOISE_RATIO,
  NO_SOUND_MS,
  REATTACK_GAP_MS,
  SILENCE_MS,
  SLIGHT_OFF_CENTS,
  SUSTAIN_MS,
  VERY_OFF_CENTS,
  VOICED_MAX_HZ,
  VOICED_MIN_HZ,
  classifyPitchFailure,
  createApplySpotter,
  createFollower,
  octaveModeForLesson,
  debugTextForKey,
  describeAttempt,
  formatFailureFeedback,
  formatLiveLine,
  matchPitch,
  noteName,
  runFollower,
  stepApplySpotter,
  stepFollower,
  tickApplySpotter,
  tickFollower,
} from "./follow.js";

function tone(midi, start, dur = 120, { cents = 0, amp = 0.25, step = 20, confidence } = {}) {
  const hz = hzFromMidi(midi) * 2 ** (cents / 1200);
  const frames = [];
  for (let t = start; t <= start + dur; t += step) {
    const frame = { t, hz, amp };
    if (confidence != null) frame.confidence = confidence;
    frames.push(frame);
  }
  return frames;
}

function play(expected, frames, options) {
  return runFollower(expected, frames, 0, options);
}

test("notes in order pass once each has been held", () => {
  const state = play([60, 64, 67], [
    ...tone(60, 0),
    ...tone(64, 220),
    ...tone(67, 440),
  ]);
  assert.equal(state.passed, true);
  assert.equal(state.reason, "matched");
  assert.equal(state.hint, null);
  assert.equal(state.heard.length, 3);
  assert.ok(SUSTAIN_MS >= 80);
  assert.equal(FOLLOW_CENTS, 50);
});

test("extra wrong notes do not fail or steal the next pitch", () => {
  const state = play([60, 64], [
    ...tone(70, 0, 100),
    ...tone(60, 200),
    ...tone(63, 400, 80),
    ...tone(64, 560),
  ]);
  assert.equal(state.passed, true);
  assert.equal(state.heard.length, 2);
});

test("an octave shift fails instead of matching", () => {
  const state = play([60, 64], [
    ...tone(72, 0),
    ...tone(76, 220),
  ]);
  assert.equal(state.passed, false);
  assert.equal(state.ended, true);
  assert.equal(state.reason, "wrong");
  assert.equal(state.hint, "1st note, wrong octave");
  assert.equal(state.heard.length, 0);
});

test("60 cents flat does not match", () => {
  assert.equal(matchPitch(hzFromMidi(60) * 2 ** (-60 / 1200), 60), null);
  const state = play([60, 64, 67], [
    ...tone(60, 0),
    ...tone(64, 220),
    ...tone(67, 440, 160, { cents: -60 }),
  ]);
  assert.equal(state.passed, false);
  assert.equal(state.ended, true);
  assert.equal(state.reason, "wrong");
  const ended = tickFollower(state, state.lastVoicedT + SILENCE_MS);
  assert.equal(ended.ended, true);
  assert.equal(ended.passed, false);
  assert.equal(ended.reason, "wrong");
  assert.equal(ended.hint, "3rd note");
  const shown = displayKey(getKey("G"), "concert", "minor");
  const described = describeAttempt(ended, shown);
  assert.match(described.text, /Expected/);
  assert.equal(described.heard[2], "G♭4 +40¢");
  assert.doesNotMatch(described.heard[2], /−60¢/);
});

test("49 cents flat still matches", () => {
  const state = play([60], [...tone(60, 0, 120, { cents: -49 })]);
  assert.equal(state.passed, true);
  assert.ok(Math.abs(state.heard[0].cents) <= FOLLOW_CENTS);
});

test("a missing note fails on that note and does not skip ahead", () => {
  let state = play([60, 64, 67], [
    ...tone(60, 0),
    ...tone(67, 220),
  ]);
  assert.equal(state.passed, false);
  state = tickFollower(state, state.lastVoicedT + SILENCE_MS);
  assert.equal(state.ended, true);
  assert.equal(state.hint, "2nd note");
  assert.equal(state.heard.length, 1);
});

test("a repeated note needs a new attack, not one long tone", () => {
  const held = play([60, 60], [...tone(60, 0, 500)]);
  assert.equal(held.passed, false);
  assert.equal(held.heard.length, 1);
  const ended = tickFollower(held, held.lastVoicedT + SILENCE_MS);
  assert.equal(ended.hint, "2nd note");

  const gap = play([60, 60], [
    ...tone(60, 0, 120),
    ...tone(60, 260, 160),
  ]);
  assert.equal(gap.passed, true);
  assert.equal(gap.heard.length, 2);
});

test("an amplitude dip re-arms a repeated note", () => {
  const frames = [
    ...tone(60, 0, 80, { amp: 0.3 }),
    ...tone(60, 100, 40, { amp: 0.05 }),
    ...tone(60, 160, 160, { amp: 0.3 }),
  ];
  const state = play([60, 60], frames);
  assert.equal(state.passed, true);
  assert.equal(state.heard.length, 2);
});

test("a different octave is a different note, and the written one still matches", () => {
  const held = play([60, 72], [...tone(60, 0, 400)]);
  assert.equal(held.heard.length, 1);
  assert.equal(held.passed, false);
  assert.equal(held.ended, false);
  assert.notEqual(held.reason, "wrong");
  const split = play([60, 72], [
    ...tone(60, 0, 120),
    ...tone(72, 280, 160),
  ]);
  assert.equal(split.passed, true);
  assert.equal(split.heard[1].midi, 72);
});

test("silence ends the attempt one second after sound, and never before", () => {
  let state = play([60, 64], [...tone(60, 0, 100)]);
  state = tickFollower(state, state.lastVoicedT + SILENCE_MS - 1);
  assert.equal(state.ended, false);
  state = tickFollower(state, state.lastVoicedT + SILENCE_MS);
  assert.equal(state.ended, true);
  assert.equal(state.reason, "silence");
  assert.equal(state.passed, false);
});

test("eight seconds of no sound ends the attempt", () => {
  let state = createFollower([60, 64], 0);
  state = tickFollower(state, NO_SOUND_MS - 1);
  assert.equal(state.ended, false);
  state = tickFollower(state, NO_SOUND_MS);
  assert.equal(state.ended, true);
  assert.equal(state.reason, "timeout");
  assert.equal(state.hint, "1st note");
  assert.equal(state.passed, false);
});

test("a quiet second before the first note does not end the attempt", () => {
  let state = createFollower([60], 0);
  state = tickFollower(state, SILENCE_MS);
  assert.equal(state.ended, false);
  for (const frame of tone(60, SILENCE_MS + 20)) state = stepFollower(state, frame);
  assert.equal(state.passed, true);
});

test("diagnostics name the expected notes and the cents that were heard", () => {
  const state = play([60], [...tone(60, 0, 120, { cents: -12 })]);
  const shown = displayKey(getKey("G"), "concert", "minor");
  const described = describeAttempt(state, shown);
  assert.equal(described.expected[0].includes("C"), true);
  assert.match(described.heard[0], /−12¢/);
  assert.match(described.text, /Expected/);
});

test("pitches outside 40–2000 Hz are unvoiced and do not keep an attempt alive", () => {
  assert.equal(VOICED_MIN_HZ, 40);
  assert.equal(VOICED_MAX_HZ, 2000);
  let quiet = createFollower([60], 0);
  for (const hz of [0, 20, 40, 2000, 2500]) {
    quiet = stepFollower(quiet, { t: 400, hz, amp: 0.5 });
  }
  assert.equal(quiet.started, false);
  assert.equal(quiet.lastVoicedT, null);
  assert.equal(quiet.ended, false);

  const frames = [
    ...tone(60, 0, 60),
    { t: 80, hz: 20, amp: 0.5 },
    { t: 90, hz: 2400, amp: 0.5 },
    ...tone(60, 100, 40),
  ];
  assert.equal(play([60], frames).passed, true);

  let noisy = play([60, 64], [...tone(60, 0, 60)]);
  const voicedAt = noisy.lastVoicedT;
  noisy = stepFollower(noisy, { t: voicedAt + 500, hz: 15, amp: 0.8 });
  assert.equal(noisy.started, true);
  assert.equal(noisy.lastVoicedT, voicedAt);
  assert.equal(noisy.ended, false);
  noisy = stepFollower(noisy, { t: voicedAt + SILENCE_MS, hz: 3000, amp: 0.8 });
  assert.equal(noisy.lastVoicedT, voicedAt);
  assert.equal(noisy.ended, true);
  assert.equal(noisy.reason, "silence");
});

test("an unmatched note shows the heard pitch, not the target with a large cent error", () => {
  const hz = hzFromMidi(73) * 2 ** (1 / 1200);
  const frames = [];
  for (let t = 0; t <= 160; t += 20) frames.push({ t, hz, amp: 0.3 });
  const state = play([74], frames);
  const shown = displayKey(getKey("D"), "concert", "major");
  const described = describeAttempt(state, shown);
  assert.equal(described.heard[0], "C♯5 +1¢");
  assert.doesNotMatch(described.heard[0], /D/);
  assert.doesNotMatch(described.heard[0], /99/);
});

test("a quiet take near 0.004 rms still passes", () => {
  const amp = 0.004;
  const state = play([60, 64, 67], [
    ...tone(60, 0, 120, { amp }),
    ...tone(64, 220, 120, { amp }),
    ...tone(67, 440, 120, { amp }),
  ]);
  assert.equal(state.passed, true);
  assert.equal(state.heard.length, 3);
  assert.equal(AMP_FLOOR, 0.0015);
  assert.ok(amp > AMP_FLOOR);
  assert.ok(amp < 0.01);
});

test("low-confidence noise is not voiced and does not hold an attempt open", () => {
  let quiet = createFollower([60], 0);
  for (let t = 0; t <= 200; t += 20) {
    quiet = stepFollower(quiet, { t, hz: 180, amp: 0.08, confidence: 0.2 });
  }
  assert.ok(0.2 < CONFIDENCE_MIN);
  assert.equal(quiet.started, false);
  assert.equal(quiet.lastVoicedT, null);
  assert.equal(quiet.ended, false);

  let state = play([60, 64], [...tone(60, 0, 80)]);
  const voicedAt = state.lastVoicedT;
  state = stepFollower(state, { t: voicedAt + SILENCE_MS, hz: 180, amp: 0.2, confidence: 0.1 });
  assert.equal(state.lastVoicedT, voicedAt);
  assert.equal(state.ended, true);
  assert.equal(state.reason, "silence");
});

test("a frame must clear three times the recent noise floor", () => {
  let state = createFollower([60], 0);
  for (let t = 0; t < 240; t += 20) {
    state = stepFollower(state, { t, hz: 440, amp: 0.002, confidence: 0.3 });
  }
  assert.equal(state.started, false);
  state = stepFollower(state, { t: 260, hz: hzFromMidi(60), amp: 0.004, confidence: 0.95 });
  assert.equal(state.started, false);
  assert.equal(NOISE_RATIO, 3);
  for (const frame of tone(60, 280, 160, { amp: 0.008, confidence: 0.95 })) {
    state = stepFollower(state, frame);
  }
  assert.equal(state.passed, true);
});

test("a repeated note re-attacks from a relative dip at a low level", () => {
  const frames = [
    ...tone(60, 0, 100, { amp: 0.004 }),
    ...tone(60, 120, 40, { amp: 0.0016 }),
    ...tone(60, 180, 160, { amp: 0.004 }),
  ];
  const state = play([60, 60], frames);
  assert.equal(state.passed, true);
  assert.equal(state.heard.length, 2);
});

test("a twelfth is not an octave match, and a short 3rd-harmonic misread does not stick", () => {
  const fundamental = hzFromMidi(69);
  const harmonic = fundamental * 3;
  assert.equal(matchPitch(harmonic, 69), null);

  const burst = [];
  for (let t = 0; t <= 400; t += 20) burst.push({ t, hz: harmonic, amp: 0.2, confidence: 0.93 });
  const stuck = play([69, 67], burst);
  assert.equal(stuck.heard.length, 0);
  assert.equal(stuck.index, 0);
  assert.equal(stuck.passed, false);
  assert.equal(stuck.ended, true);
  assert.equal(stuck.reason, "wrong");
  assert.equal(stuck.hint, "1st note");

  const flicker = [];
  for (let t = 0; t <= 100; t += 20) flicker.push({ t, hz: harmonic, amp: 0.2, confidence: 0.93 });
  const recovered = play([69, 67], [
    ...flicker,
    ...tone(69, 140, 160, { amp: 0.2, confidence: 0.95 }),
    ...tone(67, 360, 160, { amp: 0.2, confidence: 0.95 }),
  ]);
  assert.equal(recovered.passed, true);
  assert.equal(recovered.heard.length, 2);
  assert.equal(recovered.heard[0].midi, 69);
  assert.notEqual(recovered.heard[0].midi, 88);
});

const TROMBONE_PARTIALS = [
  { ratio: 1, gain: 0.22 },
  { ratio: 2, gain: 0.85 },
  { ratio: 3, gain: 1 },
  { ratio: 4, gain: 0.28 },
];

function addGlide(pcm, sampleRate, { from, to, start, duration, amp, glide }) {
  const i0 = Math.max(0, Math.floor(start * sampleRate));
  const n = Math.floor(duration * sampleRate);
  const glideN = Math.max(1, Math.floor(glide * sampleRate));
  const phases = TROMBONE_PARTIALS.map(() => 0);
  for (let i = 0; i < n && i0 + i < pcm.length; i += 1) {
    const k = Math.min(1, i / glideN);
    const smooth = k * k * (3 - 2 * k);
    const midi = from + (to - from) * smooth;
    const hz = hzFromMidi(midi);
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.015) * Math.min(1, (duration - t) / 0.04);
    let sample = 0;
    for (let p = 0; p < TROMBONE_PARTIALS.length; p += 1) {
      phases[p] += (2 * Math.PI * hz * TROMBONE_PARTIALS[p].ratio) / sampleRate;
      sample += Math.sin(phases[p]) * TROMBONE_PARTIALS[p].gain;
    }
    pcm[i0 + i] += sample * amp * env;
  }
}

function renderTromboneLick(sampleRate) {
  const midis = [69, 67, 62, 58, 57, 55];
  const noteDur = 0.34;
  const gap = 0.08;
  const total = 0.05 + midis.length * (noteDur + gap);
  const pcm = new Float32Array(Math.ceil(total * sampleRate));
  let cursor = 0.04;
  let prev = midis[0] + 2;
  for (const midi of midis) {
    addGlide(pcm, sampleRate, {
      from: prev,
      to: midi,
      start: cursor,
      duration: noteDur,
      amp: 0.16,
      glide: 0.045,
    });
    cursor += noteDur + gap;
    prev = midi;
  }
  return { pcm, midis };
}

function scaleToRms(pcm, target) {
  let sum = 0;
  for (let i = 0; i < pcm.length; i += 1) sum += pcm[i] * pcm[i];
  const level = Math.sqrt(sum / pcm.length);
  const gain = level > 0 ? target / level : 1;
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) out[i] = pcm[i] * gain;
  return out;
}

function framesFromPcm(pcm, sampleRate) {
  const window = 2048;
  const hop = 1024;
  const frames = [];
  for (let i = 0; i + window <= pcm.length; i += hop) {
    const slice = pcm.subarray(i, i + window);
    const amp = rms(slice);
    let hz = 0;
    let confidence = 0;
    if (amp > AMP_FLOOR) {
      const pitch = yinPitch(slice, sampleRate);
      hz = pitch.hz;
      confidence = pitch.confidence;
    }
    frames.push({ t: (i / sampleRate) * 1000, hz, amp, confidence });
  }
  return frames;
}

test("a synthetic trombone lick with a weak fundamental passes, including a quiet copy", () => {
  const sampleRate = 48000;
  const rendered = renderTromboneLick(sampleRate);
  const loud = framesFromPcm(rendered.pcm, sampleRate);
  const state = play(rendered.midis, loud);
  assert.equal(state.passed, true, describeAttempt(state).text);
  assert.equal(state.heard.length, rendered.midis.length);

  const quietPcm = scaleToRms(rendered.pcm, 0.004);
  const quiet = play(rendered.midis, framesFromPcm(quietPcm, sampleRate));
  assert.equal(quiet.passed, true, describeAttempt(quiet).text);
});

function mixSpeakerBacking(pcm, sampleRate) {
  // Speaker bleed under the horn. Bass ~0.05 sits near the sound-lab mix
  // (0.55 × 0.1) and stays below this trombone's weak fundamental.
  const beat = 0.5;
  const bass = [43, 41, 38, 36, 43, 41];
  const piano = [48, 51, 53];
  for (let i = 0; i < bass.length; i += 1) {
    addTone(pcm, sampleRate, {
      midi: bass[i],
      start: i * beat,
      duration: beat * 0.92,
      amp: 0.05,
      harmonics: [1, 2],
    });
  }
  const duration = pcm.length / sampleRate;
  for (let start = 0; start < duration; start += beat) {
    for (const midi of piano) {
      addTone(pcm, sampleRate, {
        midi,
        start,
        duration: beat * 0.42,
        amp: 0.025,
        harmonics: [1, 2, 3],
      });
    }
  }
}

test("speaker bleed under a trombone take still passes, and backing alone does not", () => {
  const sampleRate = 48000;
  const rendered = renderTromboneLick(sampleRate);
  const mixed = new Float32Array(rendered.pcm);
  mixSpeakerBacking(mixed, sampleRate);
  const withBand = play(rendered.midis, framesFromPcm(mixed, sampleRate));
  assert.equal(withBand.passed, true, describeAttempt(withBand).text);
  assert.equal(withBand.heard.length, rendered.midis.length);

  const onlyBand = new Float32Array(rendered.pcm.length);
  mixSpeakerBacking(onlyBand, sampleRate);
  let backing = play(rendered.midis, framesFromPcm(onlyBand, sampleRate));
  if (!backing.ended) {
    const end = (framesFromPcm(onlyBand, sampleRate).at(-1)?.t ?? 0) + NO_SOUND_MS;
    backing = tickFollower(backing, end);
  }
  assert.equal(backing.passed, false);
  assert.notEqual(backing.reason, "matched");
});

test("YIN on a lone 3rd harmonic does not stick the follower on that note", () => {
  const sampleRate = 48000;
  const duration = 0.45;
  const pcm = new Float32Array(Math.ceil((duration + 0.02) * sampleRate));
  const harmonic = hzFromMidi(69) * 3;
  const n = Math.floor(duration * sampleRate);
  for (let i = 0; i < n; i += 1) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.02) * Math.min(1, (duration - t) / 0.03);
    pcm[i] = Math.sin(2 * Math.PI * harmonic * t) * 0.2 * env;
  }
  const frames = framesFromPcm(pcm, sampleRate);
  const voiced = frames.filter((frame) => frame.hz > 0 && frame.confidence >= CONFIDENCE_MIN);
  assert.ok(voiced.length > 5);
  const sorted = voiced.map((frame) => frame.hz).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  assert.ok(Math.abs(1200 * Math.log2(median / harmonic)) < 40);
  const state = play([69], frames);
  assert.equal(state.passed, false);
  assert.equal(state.heard.length, 0);
  assert.equal(state.index, 0);
  assert.equal(state.ended, true);
  assert.equal(state.reason, "wrong");
  assert.equal(state.hint, "1st note");
});

test("the live debug line shows level, note, cents, and confidence", () => {
  const shown = displayKey(getKey("G"), "concert", "minor");
  const hz = hzFromMidi(69) * 2 ** (-12 / 1200);
  const line = formatLiveLine({ hz, amp: 0.004, rms: 0.004, confidence: 0.91 }, shown);
  assert.match(line, /0\.0040 rms/);
  assert.match(line, /dB/);
  assert.match(line, /A4 −12¢/);
  assert.match(line, /conf 0\.91/);
});

test("a wrong note held 150 ms fails on that note", () => {
  const state = play([60, 64, 67], [
    ...tone(60, 0),
    ...tone(64, 220),
    ...tone(70, 440, 150),
  ]);
  assert.equal(state.passed, false);
  assert.equal(state.ended, true);
  assert.equal(state.reason, "wrong");
  assert.equal(state.hint, "3rd note");
  assert.equal(state.index, 2);
  assert.equal(state.heard.length, 2);
});

test("the right pitch class an octave high fails after 120 ms", () => {
  const state = play([60, 64, 67], [
    ...tone(60, 0),
    ...tone(64, 220),
    ...tone(79, 440, 150),
  ]);
  assert.equal(state.passed, false);
  assert.equal(state.ended, true);
  assert.equal(state.reason, "wrong");
  assert.equal(state.hint, "3rd note, wrong octave");
});

test("a 100 ms grace note is ignored", () => {
  const state = play([60, 64], [
    ...tone(65, 0, 100),
    ...tone(60, 140, 160),
    ...tone(64, 360, 160),
  ]);
  assert.equal(state.passed, true);
  assert.equal(state.reason, "matched");
  assert.equal(state.heard.length, 2);
});

test("an octave flicker shorter than 120 ms does not fail the take", () => {
  const state = play([69, 67], [
    ...tone(69, 0, 40),
    ...tone(81, 60, 80),
    ...tone(69, 180, 160),
    ...tone(67, 400, 160),
  ]);
  assert.equal(state.passed, true, describeAttempt(state).text);
  assert.equal(state.heard[0].midi, 69);
  assert.equal(state.heard[1].midi, 67);
});

test("the previous expected note still ringing is not a wrong note", () => {
  let ringing = play([60, 64], [...tone(60, 0, 500)]);
  assert.equal(ringing.heard.length, 1);
  assert.equal(ringing.ended, false);
  assert.notEqual(ringing.reason, "wrong");
  ringing = tickFollower(ringing, ringing.lastVoicedT + SILENCE_MS);
  assert.equal(ringing.reason, "silence");
  assert.equal(ringing.hint, "2nd note");

  const continued = play([60, 64, 67], [
    ...tone(60, 0, 400),
    ...tone(64, 420, 160),
    ...tone(67, 640, 160),
  ]);
  assert.equal(continued.passed, true, describeAttempt(continued).text);
  assert.equal(continued.reason, "matched");
});

test("Brian's concert lick 2–19 cents flat still passes", () => {
  const midis = [69, 67, 62, 58, 57, 55];
  const flats = [2, 8, 19, 11, 5, 14];
  let cursor = 40;
  const frames = [];
  for (let i = 0; i < midis.length; i += 1) {
    frames.push(...tone(midis[i], cursor, 280, { cents: -flats[i], amp: 0.2, confidence: 0.95 }));
    cursor += 360;
  }
  const state = play(midis, frames);
  assert.equal(state.passed, true, describeAttempt(state).text);
  assert.equal(state.heard.length, midis.length);
  for (let i = 0; i < midis.length; i += 1) {
    assert.equal(state.heard[i].midi, midis[i]);
    assert.ok(state.heard[i].cents < -1 && state.heard[i].cents > -20, state.heard[i].cents);
  }
});

test("the debug strip clears when the key advances", () => {
  const gMinor = displayKey(getKey("G"), "concert", "minor");
  const cMajor = displayKey(getKey("C"), "concert", "major");
  const previous = describeAttempt(createFollower([67]), gMinor).text;
  const next = describeAttempt(createFollower([60]), cMajor).text;
  assert.notEqual(previous, next);
  assert.match(next, /^Expected /);
  assert.equal(debugTextForKey({ keyId: "G", text: previous }, "C", next), next);
  assert.equal(debugTextForKey({ keyId: "G", text: previous }, "G", next), previous);
  assert.equal(debugTextForKey(null, "C", next), next);
});

function midiFromNoteLabel(label) {
  const match = /^([A-G])(𝄫|♭|♯|𝄪)?(-?\d+)$/.exec(label);
  assert.ok(match, label);
  const acc = { "𝄫": -2, "♭": -1, "♯": 1, "𝄪": 2 }[match[2]] ?? 0;
  return midiForSpelledPitch(match[1], acc, Number(match[3]));
}

test("debug note names keep the written octave with the letter", () => {
  const abMinor = displayKey(getKey("Ab"), "concert", "minor");
  assert.equal(noteName(59, abMinor), "C♭4");

  const sevenSharps = { pc: 1, usesFlats: false, sigCount: 7 };
  assert.equal(noteName(60, sevenSharps), "B♯3");

  for (const keyId of TWELVE_KEY_IDS) {
    const session = createSession({
      lessonId: "learn-lick",
      keyMode: "one",
      startKeyId: keyId,
    });
    const shown = displayKey(
      getKey(currentKeyId(session)),
      session.displayMode,
      sessionKeyQuality(session),
    );
    const notes = expectedNotesFor(session);
    assert.ok(notes.length > 0, keyId);
    for (const note of notes) {
      const label = noteName(note.midi, shown);
      assert.equal(
        midiFromNoteLabel(label),
        Math.round(note.midi),
        `${keyId} ${note.midi} -> ${label}`,
      );
    }
  }
});

test("a slow scoop up into the first note does not fail", () => {
  const scoop = [];
  for (let t = 0; t <= 260; t += 20) {
    scoop.push({ t, hz: hzFromMidi(66 + (t / 260) * 2.8), amp: 0.25 });
  }
  const state = play([69, 67], [
    ...scoop,
    ...tone(69, 280, 160),
    ...tone(67, 480, 160),
  ]);
  assert.equal(state.passed, true, describeAttempt(state).text);
});

test("a wrong note held steady after a scoop still fails", () => {
  const scoop = [];
  for (let t = 0; t <= 100; t += 20) {
    scoop.push({ t, hz: hzFromMidi(68 + t / 100), amp: 0.25 });
  }
  const state = play([67], [...scoop, ...tone(70, 120, 160)]);
  assert.equal(state.reason, "wrong");
  assert.equal(state.hint, "1st note");
});

test("hidden Master notes accept one consistent octave, and shown notes do not", () => {
  assert.equal(octaveModeForLesson("master", false), "any");
  assert.equal(octaveModeForLesson("master", true), "written");
  assert.equal(octaveModeForLesson("learn", false), "written");
  assert.equal(octaveModeForLesson("integrate", false), "written");
  const any = { octave: "any" };
  const down = play([60, 64, 67], [
    ...tone(48, 0, 120),
    ...tone(52, 200, 120),
    ...tone(55, 400, 120),
  ], any);
  assert.equal(down.passed, true, describeAttempt(down).text);
  assert.equal(down.octaveShift, -12);
  const up = play([60, 64], [
    ...tone(72, 0, 120),
    ...tone(76, 200, 120),
  ], any);
  assert.equal(up.passed, true);
  assert.equal(up.octaveShift, 12);
  const mixed = play([60, 64, 67], [
    ...tone(48, 0, 120),
    ...tone(64, 200, 120),
    ...tone(67, 400, 120),
  ], any);
  assert.equal(mixed.passed, false);
  assert.equal(mixed.hint, "2nd note, wrong octave");
  const written = play([60, 64], [
    ...tone(48, 0, 160),
    ...tone(52, 220, 160),
  ]);
  assert.equal(written.passed, false);
  assert.equal(written.hint, "1st note, wrong octave");
  const stepped = play([60, 64], [
    ...tone(62, 0, 160),
    ...tone(66, 220, 160),
  ], any);
  assert.equal(stepped.passed, false);
  assert.equal(stepped.hint, "1st note");
});

test("classifyPitchFailure separates slightly off, very off, wrong octave, and wrong note", () => {
  assert.equal(SLIGHT_OFF_CENTS, 65);
  assert.equal(VERY_OFF_CENTS, 80);
  const target = 62; // D4
  const atCents = (cents, allowAnyOctave = false) =>
    classifyPitchFailure(hzFromMidi(target) * 2 ** (cents / 1200), target, { allowAnyOctave });

  assert.equal(atCents(-51).kind, "slightly-flat");
  assert.equal(atCents(-65).kind, "slightly-flat");
  assert.equal(atCents(-66).kind, "very-flat");
  assert.equal(atCents(-80).kind, "very-flat");
  assert.equal(atCents(51).kind, "slightly-sharp");
  assert.equal(atCents(65).kind, "slightly-sharp");
  assert.equal(atCents(66).kind, "very-sharp");
  assert.equal(atCents(80).kind, "very-sharp");

  const wrongSemiUp = atCents(100);
  assert.equal(wrongSemiUp.kind, "wrong-note");
  assert.equal(wrongSemiUp.heardMidi, 63);

  const wrongSemiDown = atCents(-85);
  assert.equal(wrongSemiDown.kind, "wrong-note");
  assert.equal(wrongSemiDown.heardMidi, 61);

  assert.equal(atCents(1200).kind, "wrong-octave-high");
  assert.equal(atCents(1185).kind, "wrong-octave-high");
  assert.equal(atCents(-1200).kind, "wrong-octave-low");
  assert.equal(atCents(1185, true).kind, "slightly-flat");
});

test("follower failure captures steady pitch, short attempts, brief hits, reattacks, silence, and timeout", () => {
  // Vibrato/drift around +74 cents uses median sample rather than instantaneous last frame.
  const vibratoFrames = [
    ...tone(60, 0),
    { t: 200, hz: hzFromMidi(64) * 2 ** (70 / 1200), amp: 0.25 },
    { t: 220, hz: hzFromMidi(64) * 2 ** (74 / 1200), amp: 0.25 },
    { t: 240, hz: hzFromMidi(64) * 2 ** (78 / 1200), amp: 0.25 },
    { t: 260, hz: hzFromMidi(64) * 2 ** (74 / 1200), amp: 0.25 },
    { t: 280, hz: hzFromMidi(64) * 2 ** (71 / 1200), amp: 0.25 },
    { t: 300, hz: hzFromMidi(64) * 2 ** (74 / 1200), amp: 0.25 },
    { t: 320, hz: hzFromMidi(64) * 2 ** (79 / 1200), amp: 0.25 },
  ];
  const sharpFail = play([60, 64, 67], vibratoFrames);
  assert.equal(sharpFail.ended, true);
  assert.equal(sharpFail.failure.index, 1);
  assert.equal(sharpFail.failure.kind, "very-sharp");
  assert.ok(Math.abs(sharpFail.failure.cents - 74) < 1);

  // Brief wrong pitch (< WRONG_MS) followed by silence uses closest attempt.
  let briefWrong = play([60, 64], [
    ...tone(60, 0),
    ...tone(64, 220, 60, { cents: -58 }),
  ]);
  assert.equal(briefWrong.ended, false);
  briefWrong = tickFollower(briefWrong, briefWrong.lastVoicedT + SILENCE_MS);
  assert.equal(briefWrong.ended, true);
  assert.equal(briefWrong.failure.index, 1);
  assert.equal(briefWrong.failure.kind, "slightly-flat");

  // Brief on-pitch touch (< SUSTAIN_MS) followed by silence reports too-short.
  let tooBrief = play([60, 64], [
    ...tone(60, 0),
    ...tone(64, 220, 40),
  ]);
  assert.equal(tooBrief.ended, false);
  tooBrief = tickFollower(tooBrief, tooBrief.lastVoicedT + SILENCE_MS);
  assert.equal(tooBrief.ended, true);
  assert.equal(tooBrief.failure.index, 1);
  assert.equal(tooBrief.failure.kind, "too-short");

  // Repeated note without new attack followed by silence reports reattack.
  let heldRepeat = play([60, 60], [...tone(60, 0, 400)]);
  heldRepeat = tickFollower(heldRepeat, heldRepeat.lastVoicedT + SILENCE_MS);
  assert.equal(heldRepeat.failure.index, 1);
  assert.equal(heldRepeat.failure.kind, "reattack");

  // Pure silence after 1st note reports silence on 2nd note.
  let silentNext = play([60, 64], [...tone(60, 0)]);
  silentNext = tickFollower(silentNext, silentNext.lastVoicedT + SILENCE_MS);
  assert.equal(silentNext.failure.index, 1);
  assert.equal(silentNext.failure.kind, "silence");

  // 8s no-sound timeout reports timeout.
  const timedOut = tickFollower(createFollower([60, 64], 0), NO_SOUND_MS);
  assert.equal(timedOut.failure.index, 0);
  assert.equal(timedOut.failure.kind, "timeout");

  // Hidden Master: 1st note allows any octave, 2nd note enforces committed shift.
  const masterFirst = play([60, 64], [...tone(74, 0, 160)], { octave: "any" });
  assert.equal(masterFirst.failure.kind, "wrong-note");
  assert.equal(masterFirst.failure.heardMidi, 74);

  const masterSecond = play([60, 64], [
    ...tone(48, 0, 120),
    ...tone(64, 200, 160),
  ], { octave: "any" });
  assert.equal(masterSecond.failure.index, 1);
  assert.equal(masterSecond.failure.kind, "wrong-octave-high");
});

test("formatFailureFeedback respects written transposition and hides target note when blurred", () => {
  const gMinorConcert = displayKey(getKey("G"), "concert", "minor");
  const gMinorTrumpet = displayKey(getKey("G"), "trumpet", "minor");
  const gMinorAlto = displayKey(getKey("G"), "alto-sax", "minor");

  // Concert 3rd note D3 (MIDI 50), heard E♭3 (MIDI 51)
  const wrongState = play([57, 55, 50], [
    ...tone(57, 0),
    ...tone(55, 220),
    ...tone(51, 440, 160),
  ]);
  const concert = formatFailureFeedback(wrongState, {
    displayMode: "concert",
    shownKey: gMinorConcert,
    notesVisible: true,
  });
  assert.equal(concert.tone, "error");
  assert.equal(concert.noteText, "3rd note · D3");
  assert.equal(concert.verdictText, "Wrong note · heard E♭3");

  // Trumpet (+2 semitones): D3 concert -> E3 written; E♭3 concert -> F3 written
  const trumpet = formatFailureFeedback(wrongState, {
    displayMode: "trumpet",
    shownKey: gMinorTrumpet,
    notesVisible: true,
  });
  assert.equal(trumpet.noteText, "3rd note · E3");
  assert.equal(trumpet.verdictText, "Wrong note · heard F3");

  // Alto sax (+9 semitones): D3 concert -> B3 written; E♭3 concert -> C4 written
  const alto = formatFailureFeedback(wrongState, {
    displayMode: "alto-sax",
    shownKey: gMinorAlto,
    notesVisible: true,
  });
  assert.equal(alto.noteText, "3rd note · B3");
  assert.equal(alto.verdictText, "Wrong note · heard C4");

  // Master mode with notes blurred hides expected note name, still shows what we heard
  const hiddenMaster = formatFailureFeedback(wrongState, {
    displayMode: "concert",
    shownKey: gMinorConcert,
    notesVisible: false,
  });
  assert.equal(hiddenMaster.noteText, "3rd note");
  assert.equal(hiddenMaster.verdictText, "Wrong note · heard E♭3");

  // Slightly sharp formatting + expectedLabel override
  const sharpState = play([57, 55], [
    ...tone(57, 0),
    ...tone(55, 220, 160, { cents: 58 }),
  ]);
  const sharp = formatFailureFeedback(sharpState, {
    displayMode: "concert",
    shownKey: gMinorConcert,
    notesVisible: true,
    expectedLabel: "G3",
  });
  assert.equal(sharp.tone, "warn");
  assert.equal(sharp.noteText, "2nd note · G3");
  assert.equal(sharp.verdictText, "♯ Slightly sharp (+58¢)");

  // Timeout omits note ordinal prefix
  const timedOut = formatFailureFeedback(tickFollower(createFollower([57], 0), NO_SOUND_MS), {
    displayMode: "concert",
    shownKey: gMinorConcert,
    notesVisible: true,
  });
  assert.equal(timedOut.noteText, "");
  assert.equal(timedOut.verdictText, "No sound heard");
});

test("formatFailureFeedback names early and late attacks", () => {
  const shown = displayKey(getKey("C"), "concert", "major");
  const early = formatFailureFeedback({
    index: 0,
    kind: "early",
    expectedMidi: 60,
    heardMidi: 60,
    cents: -4,
  }, {
    displayMode: "concert",
    shownKey: shown,
    notesVisible: true,
    expectedLabel: "C4",
  });
  assert.equal(early.tone, "warn");
  assert.equal(early.verdictText, "Early");
  assert.equal(early.noteText, "1st note · C4");

  const earlyHidden = formatFailureFeedback({
    index: 0,
    kind: "early",
    expectedMidi: 60,
    heardMidi: 60,
  }, {
    displayMode: "concert",
    shownKey: shown,
    notesVisible: false,
  });
  assert.equal(earlyHidden.noteText, "1st note");
  assert.equal(earlyHidden.verdictText, "Early");

  const late = formatFailureFeedback({
    index: 3,
    kind: "late",
    expectedMidi: 65,
    heardMidi: 65,
    cents: 8,
  }, {
    displayMode: "concert",
    shownKey: shown,
    notesVisible: true,
    expectedLabel: "F4",
  });
  assert.equal(late.tone, "warn");
  assert.equal(late.verdictText, "Late");
  assert.equal(late.noteText, "4th note · F4");

  const lateHidden = formatFailureFeedback({
    index: 1,
    kind: "late",
    expectedMidi: 62,
    heardMidi: 62,
  }, {
    notesVisible: false,
    shownKey: shown,
  });
  assert.equal(lateHidden.noteText, "2nd note");
  assert.equal(lateHidden.verdictText, "Late");
});

function driveSpotter(expected, frames, options) {
  let state = createApplySpotter(expected, frames[0]?.t ?? 0, options);
  const hits = [];
  for (const frame of frames) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (!result.matched && !state.awaitRelease) {
      assert.equal(state.follower.ended, false);
      assert.equal(state.follower.reason, null);
    }
    if (result.matched) hits.push(result.hits);
  }
  return { state, hits };
}

test("Apply spotter resets through improvised wrong notes and catches note 0 on that frame", () => {
  let state = createApplySpotter([60, 64, 67], 0);
  for (let t = 0; t < 80; t += 20) {
    state = stepApplySpotter(state, { t, hz: 0, amp: 0.0002, confidence: 0.1 }).state;
  }
  const noise = state.follower.noise;
  assert.ok(noise.length > 0);
  let sawRestep = false;
  const frames = [
    ...tone(60, 100),
    ...tone(64, 300),
    ...tone(60, 500, 320),
    ...tone(64, 860),
    ...tone(67, 1060),
  ];
  const hits = [];
  for (const frame of frames) {
    const before = state.follower;
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) assert.equal(state.awaitRelease, true);
    if (!result.matched && !state.awaitRelease) {
      assert.equal(state.follower.ended, false);
      assert.equal(state.follower.reason, null);
    }
    if (result.matched) hits.push(result.hits);
    if (before.reason === "wrong" && state.follower !== before && state.follower.started) {
      sawRestep = true;
      assert.equal(state.follower.lastVoicedT, frame.t);
      assert.equal(state.follower.noise, noise);
      assert.equal(state.noise, noise);
      assert.ok(state.follower.heard.some((row) => row.index === 0));
    }
  }
  assert.equal(sawRestep, true);
  assert.deepEqual(hits, [1]);
  assert.equal(state.hits, 1);
  assert.equal(state.awaitRelease, true);
  assert.equal(state.follower.passed, true);
});

test("Apply spotter silence and timeout rearm without a failure", () => {
  let state = createApplySpotter([60, 64], 0);
  for (const frame of tone(60, 0, 40)) state = stepApplySpotter(state, frame).state;
  const noise = state.follower.noise;
  const silenced = stepApplySpotter(state, { t: 40 + SILENCE_MS, hz: 0, amp: 0, confidence: 0 });
  state = silenced.state;
  assert.equal(silenced.matched, false);
  assert.equal(state.hits, 0);
  assert.equal(state.follower.ended, false);
  assert.equal(state.follower.reason, null);
  assert.equal(state.follower.noise, noise);

  const timed = tickApplySpotter(state, state.follower.origin + NO_SOUND_MS);
  state = timed.state;
  assert.equal(timed.matched, false);
  assert.equal(state.follower.ended, false);
  assert.equal(state.follower.reason, null);
  assert.equal(state.follower.noise, noise);
  assert.equal(state.hits, 0);

  const fresh = tickApplySpotter(createApplySpotter([60, 64], 0), NO_SOUND_MS);
  assert.equal(fresh.matched, false);
  assert.equal(fresh.state.follower.ended, false);
  assert.equal(fresh.state.follower.reason, null);
  const again = driveSpotter([60, 64], [
    ...tone(60, 20),
    ...tone(64, 220),
  ]);
  assert.deepEqual(again.hits, [1]);
  let resumed = fresh.state;
  const resumedHits = [];
  for (const frame of [...tone(60, resumed.follower.origin + 20), ...tone(64, resumed.follower.origin + 220)]) {
    const result = stepApplySpotter(resumed, frame);
    resumed = result.state;
    if (result.matched) resumedHits.push(result.hits);
  }
  assert.deepEqual(resumedHits, [1]);
});

test("Apply spotter holds a ringing final pitch-class and counts the next clean phrase", () => {
  const phrase = [60, 64, 48];
  const first = driveSpotter(phrase, [
    ...tone(60, 0),
    ...tone(64, 200),
    ...tone(48, 400),
  ]);
  assert.deepEqual(first.hits, [1]);
  let state = first.state;
  assert.equal(state.awaitRelease, true);
  assert.equal(state.releaseMidi, 48);
  const matchedAt = state.matchAt;
  const hold = [];
  for (let t = 520; t <= matchedAt + APPLY_MATCH_COOLDOWN_MS + 180; t += 20) {
    hold.push({ t, hz: hzFromMidi(48), amp: 0.25 });
  }
  for (const frame of hold) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    assert.equal(result.matched, false);
    assert.equal(state.hits, 1);
    assert.equal(state.awaitRelease, true);
    assert.equal(state.follower.passed, true);
    assert.equal(state.follower.heard.length, phrase.length);
  }
  const releaseAt = hold.at(-1).t + REATTACK_GAP_MS + 10;
  const released = stepApplySpotter(state, { t: releaseAt, hz: 0, amp: 0, confidence: 0 });
  state = released.state;
  assert.equal(released.matched, false);
  assert.equal(state.awaitRelease, false);
  assert.equal(state.hits, 1);
  assert.equal(state.follower.ended, false);
  const second = [];
  let hits = state.hits;
  for (const frame of [
    ...tone(60, releaseAt + 40),
    ...tone(64, releaseAt + 240),
    ...tone(48, releaseAt + 440),
  ]) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) {
      hits = result.hits;
      second.push(result.hits);
    }
  }
  assert.deepEqual(second, [2]);
  assert.equal(hits, 2);
  assert.equal(state.awaitRelease, true);
});

test("Apply spotter matches one consistent octave shift and ignores a mixed one", () => {
  const shifted = driveSpotter([60, 64, 67], [
    ...tone(72, 0),
    ...tone(76, 200),
    ...tone(79, 400),
  ]);
  assert.deepEqual(shifted.hits, [1]);
  assert.equal(shifted.state.follower.octaveShift, 12);

  let state = createApplySpotter([60, 64, 67], 0);
  assert.equal(state.octave, "any");
  assert.equal(state.follower.octave, "any");
  for (const frame of [...tone(72, 0, 160), ...tone(64, 200, 200)]) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    assert.equal(result.matched, false);
    assert.equal(state.follower.ended, false);
  }
  assert.equal(state.hits, 0);
  const recovered = [];
  for (const frame of [...tone(48, 500), ...tone(52, 700), ...tone(55, 900)]) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) recovered.push(result.hits);
  }
  assert.deepEqual(recovered, [1]);
  assert.equal(state.follower.octaveShift, -12);

  const written = createApplySpotter([60, 64], 0, { octave: "written" });
  assert.equal(written.follower.octave, "written");
  let writtenState = written;
  for (const frame of [...tone(72, 0, 200), ...tone(76, 220, 200)]) {
    const result = stepApplySpotter(writtenState, frame);
    writtenState = result.state;
    assert.equal(result.matched, false);
    assert.equal(writtenState.hits, 0);
    assert.equal(writtenState.follower.ended, false);
  }
});

function breadButterMidis() {
  const session = createSession({
    lessonId: "apply-bb-major-home-learn",
    startKeyId: "G",
    keyMode: "one",
  });
  return expectedNotesFor(session).map((note) => note.midi);
}

function heldNotes(midis, start, noteMs, { amp = 0.25, step = 20 } = {}) {
  const frames = [];
  for (let index = 0; index < midis.length; index += 1) {
    const at = start + index * noteMs;
    const hz = hzFromMidi(midis[index]);
    for (let t = at; t < at + noteMs; t += step) {
      frames.push({ t, hz, amp, confidence: 0.95 });
    }
  }
  return frames;
}

test("a decaying Bread and Butter final note does not become the next opening note", () => {
  const midis = breadButterMidis();
  const phrase = heldNotes(midis, 0, 120);
  let state = createApplySpotter(midis, 0);
  const hits = [];
  for (const frame of phrase) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
  assert.equal(state.awaitRelease, true);
  assert.equal(state.releaseMidi, midis.at(-1));
  const decayAmp = state.releaseAmp * 0.4;
  assert.ok(decayAmp <= state.releaseAmp);
  assert.ok(decayAmp > AMP_FLOOR);
  let t = phrase.at(-1).t;
  const decayUntil = state.matchAt + APPLY_MATCH_COOLDOWN_MS + 200;
  while (t < decayUntil) {
    t += 20;
    const result = stepApplySpotter(state, {
      t,
      hz: hzFromMidi(midis.at(-1)),
      amp: decayAmp,
      confidence: 0.95,
    });
    state = result.state;
    assert.equal(result.matched, false);
    assert.equal(state.hits, 1);
    assert.equal(state.awaitRelease, true);
    assert.equal(state.follower.passed, true);
  }
  for (const frame of heldNotes(midis.slice(1), t + 20, 120)) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
});

test("a 20 ms octave flicker does not release an Apply phrase or score a false repeat", () => {
  const midis = breadButterMidis();
  const phrase = heldNotes(midis, 0, 120);
  let state = createApplySpotter(midis, 0);
  const hits = [];
  for (const frame of phrase) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
  const finalHz = hzFromMidi(midis.at(-1));
  let t = phrase.at(-1).t;
  const flickerAt = state.matchAt + APPLY_MATCH_COOLDOWN_MS + 40;
  while (t + 20 < flickerAt) {
    t += 20;
    const result = stepApplySpotter(state, { t, hz: finalHz, amp: 0.25, confidence: 0.95 });
    state = result.state;
    assert.equal(state.awaitRelease, true);
    assert.equal(state.hits, 1);
  }
  t += 20;
  const flicker = stepApplySpotter(state, {
    t,
    hz: hzFromMidi(midis.at(-1) + 12),
    amp: 0.25,
    confidence: 0.95,
  });
  state = flicker.state;
  assert.equal(flicker.matched, false);
  assert.equal(state.awaitRelease, true);
  assert.equal(state.hits, 1);
  for (let i = 0; i < 10; i += 1) {
    t += 20;
    const result = stepApplySpotter(state, { t, hz: finalHz, amp: 0.25, confidence: 0.95 });
    state = result.state;
    assert.equal(result.matched, false);
    assert.equal(state.awaitRelease, true);
    assert.equal(state.hits, 1);
    assert.equal(state.follower.passed, true);
  }
  for (const frame of heldNotes(midis.slice(1), t + 20, 120)) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
});

test("back-to-back Bread and Butter phrases at 120 ms per note both count", () => {
  const midis = breadButterMidis();
  const noteMs = 120;
  const played = driveSpotter(midis, [
    ...heldNotes(midis, 0, noteMs),
    ...heldNotes(midis, midis.length * noteMs, noteMs),
  ]);
  assert.deepEqual(played.hits, [1, 2]);
  assert.equal(played.state.hits, 2);
});

test("restarting Bread and Butter after two notes keeps the new opening note", () => {
  const midis = breadButterMidis();
  const noteMs = 160;
  const played = driveSpotter(midis, [
    ...heldNotes(midis.slice(0, 2), 0, noteMs),
    ...heldNotes(midis, 2 * noteMs, noteMs),
  ]);
  assert.deepEqual(played.hits, [1]);
  assert.equal(played.state.hits, 1);
});

test("a one-note Apply phrase waits for a real re-attack", () => {
  const phrase = heldNotes([60], 0, 120);
  let state = createApplySpotter([60], 0);
  const hits = [];
  for (const frame of phrase) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
  let t = phrase.at(-1).t;
  const ringUntil = state.matchAt + APPLY_MATCH_COOLDOWN_MS + 120;
  while (t < ringUntil) {
    t += 20;
    const result = stepApplySpotter(state, { t, hz: hzFromMidi(60), amp: 0.25, confidence: 0.95 });
    state = result.state;
    assert.equal(result.matched, false);
    assert.equal(state.hits, 1);
    assert.equal(state.awaitRelease, true);
  }
  const decayAmp = state.releaseAmp * 0.4;
  assert.ok(decayAmp <= state.releaseAmp);
  const decayUntil = t + 200;
  while (t < decayUntil) {
    t += 20;
    const result = stepApplySpotter(state, { t, hz: hzFromMidi(60), amp: decayAmp, confidence: 0.95 });
    state = result.state;
    assert.equal(result.matched, false);
    assert.equal(state.hits, 1);
    assert.equal(state.awaitRelease, true);
  }
  for (const frame of heldNotes([60], t + 20, 120)) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1, 2]);
});

test("a 40 ms delayed voiced callback on the held final note does not score a false repeat", () => {
  const midis = breadButterMidis();
  const phrase = heldNotes(midis, 0, 120);
  let state = createApplySpotter(midis, 0);
  const hits = [];
  for (const frame of phrase) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
  assert.equal(state.awaitRelease, true);
  // Single 40 ms callback jitter on the same ringing final G (every frame voiced, no silence).
  let t = phrase.at(-1).t + 40;
  const finalHz = hzFromMidi(midis.at(-1));
  for (let i = 0; i < 6; i += 1) {
    const result = stepApplySpotter(state, { t, hz: finalHz, amp: 0.25, confidence: 0.95 });
    state = result.state;
    assert.equal(result.matched, false);
    assert.equal(state.awaitRelease, true);
    t += 20;
  }
  // Playing only notes 2–8 in the upper octave must not count as hit 2.
  const upperTail = midis.slice(1).map((midi) => midi + 12);
  for (const frame of heldNotes(upperTail, t, 120)) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
});

test("a decaying final note preserves its attack peak and confirmation-frame dip for immediate re-attack", () => {
  const hz = hzFromMidi(60);
  let state = createApplySpotter([60], 0);
  const hits = [];
  // Attack peaks at 0.24, then decays to 0.08 by confirmation (t = 80 ms).
  const onset = [
    { t: 0, hz, amp: 0.24, confidence: 0.95 },
    { t: 20, hz, amp: 0.20, confidence: 0.95 },
    { t: 40, hz, amp: 0.14, confidence: 0.95 },
    { t: 60, hz, amp: 0.10, confidence: 0.95 },
    { t: 80, hz, amp: 0.08, confidence: 0.95 },
  ];
  for (const frame of onset) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
  assert.equal(state.releaseAmp, 0.12);
  assert.equal(state.sawRelease, true);
  // Immediate fresh attack at 0.22 right after the 0.08 confirmation frame must count hit 2.
  const reattack = [
    { t: 100, hz, amp: 0.22, confidence: 0.95 },
    { t: 120, hz, amp: 0.22, confidence: 0.95 },
    { t: 140, hz, amp: 0.22, confidence: 0.95 },
    { t: 160, hz, amp: 0.22, confidence: 0.95 },
    { t: 180, hz, amp: 0.22, confidence: 0.95 },
  ];
  for (const frame of reattack) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1, 2]);
});

test("a loud penultimate note does not raise the final note's release threshold", () => {
  const midis = breadButterMidis();
  const noteMs = 120;
  const frames = [];
  let cursor = 0;
  for (let i = 0; i < midis.length; i += 1) {
    const amp = i === midis.length - 2 ? 0.50 : i === midis.length - 1 ? 0.12 : 0.25;
    for (let dt = 0; dt < noteMs; dt += 20) {
      frames.push({ t: cursor + dt, hz: hzFromMidi(midis[i]), amp, confidence: 0.95 });
    }
    cursor += noteMs;
  }
  let state = createApplySpotter(midis, 0);
  const hits = [];
  for (const frame of frames) {
    const result = stepApplySpotter(state, frame);
    state = result.state;
    if (result.matched) hits.push(result.hits);
  }
  assert.deepEqual(hits, [1]);
  assert.equal(state.releaseAmp, 0.06);
  // Dip to 0.04 on the final G, then re-attack at 0.14 into a full upper-octave repeat.
  const dip = { t: cursor, hz: hzFromMidi(midis.at(-1)), amp: 0.04, confidence: 0.95 };
  state = stepApplySpotter(state, dip).state;
  cursor += 20;
  const upperRepeat = midis.map((midi) => midi + 12);
  for (const midi of upperRepeat) {
    for (let dt = 0; dt < noteMs; dt += 20) {
      const result = stepApplySpotter(state, { t: cursor + dt, hz: hzFromMidi(midi), amp: 0.14, confidence: 0.95 });
      state = result.state;
      if (result.matched) hits.push(result.hits);
    }
    cursor += noteMs;
  }
  assert.deepEqual(hits, [1, 2]);
});

test("restarting Tenor Madness an octave lower when note 0 matches the next expected note still scores", () => {
  const tmMidis = [69, 64, 60, 57, 60, 62, 63, 64, 60, 62, 64, 67, 65];
  const lower = tmMidis.map((midi) => midi - 12);
  const noteMs = 120;
  const played = driveSpotter(tmMidis, [
    ...heldNotes(tmMidis.slice(0, 3), 0, noteMs),
    ...heldNotes(lower, 3 * noteMs, noteMs),
  ]);
  assert.deepEqual(played.hits, [1]);
  assert.equal(played.state.hits, 1);

  const nested = driveSpotter(tmMidis, [
    ...heldNotes([81, 69, 64, 60], 0, noteMs),
    ...heldNotes(lower, 4 * noteMs, noteMs),
  ]);
  assert.deepEqual(nested.hits, [1]);
  assert.equal(nested.state.hits, 1);
});

test("long phrases with repeated opening pitch classes keep the advancing restart shadow", () => {
  const boMidis = [55, 60, 62, 63, 64, 65, 66, 67, 64, 65, 67, 65, 64, 60, 57, 55, 60];
  const upper = boMidis.map((midi) => midi + 12);
  const noteMs = 120;
  const played = driveSpotter(boMidis, [
    ...heldNotes(boMidis.slice(0, 16), 0, noteMs),
    ...heldNotes(upper, 16 * noteMs, noteMs),
  ]);
  assert.deepEqual(played.hits, [1]);
  assert.equal(played.state.hits, 1);
});

test("restarting Bread and Butter in another octave at 120 ms per note registers hits cleanly", () => {
  const midis = breadButterMidis();
  const upper = midis.map((midi) => midi + 12);
  const noteMs = 120;
  const played = driveSpotter(midis, [
    ...heldNotes(midis.slice(0, 2), 0, noteMs),
    ...heldNotes(upper, 2 * noteMs, noteMs),
    ...heldNotes(upper, (2 + upper.length) * noteMs, noteMs),
  ]);
  assert.deepEqual(played.hits, [1, 2]);
  assert.equal(played.state.hits, 2);
});
