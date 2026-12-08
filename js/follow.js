/**
 * Ordered note follower for rapid-fire Play.
 * A note counts when the pitch stays within 50 cents of the target for ~80 ms.
 * Written-octave mode (Lesson 1, and Master after Show notes) uses the engraved MIDI.
 * Any-octave mode (Master while the staff is hidden) accepts one consistent
 * octave shift for the whole phrase: pitch class and intervals must match.
 * A confidently voiced wrong pitch fails the take once it has been held for 120 ms.
 * Shorter transients (glides, grace notes, YIN octave flickers) are ignored, and the
 * previous expected note may keep ringing. A wrong pitch must stay within
 * 50 cents of where it started, so scoops and slides into a note never fail. Timing is not judged.
 * A frame is voiced when YIN confidence is high and the level clears an
 * adaptive floor, so a quiet horn is not rejected by a fixed gate.
 * The same MIDI again needs a new attack: a short gap, or a dip
 * below half of that note's peak.
 */

import { centsBetween, midiFromHz } from "./grade.js";
import { concertMidiToWritten, spellShownMidi } from "./music.js";

export const FOLLOW_CENTS = 50;
export const SLIGHT_OFF_CENTS = 65;
export const VERY_OFF_CENTS = 80;
export const SUSTAIN_MS = 80;
export const WRONG_MS = 120;
export const SILENCE_MS = 1000;
export const NO_SOUND_MS = 8000;
export const REATTACK_GAP_MS = 40;
export const HOLD_GAP_MS = 70;
export const VOICED_MIN_HZ = 40;
export const VOICED_MAX_HZ = 2000;
/** Absolute level floor. A quiet horn can sit near 0.004 rms. */
export const AMP_FLOOR = 0.0015;
/** YIN confidence (1 - d[tau]) required before a frame counts as a note. */
export const CONFIDENCE_MIN = 0.8;
/** Voiced level must clear this multiple of the recent noise floor. */
export const NOISE_RATIO = 3;
const NOISE_WINDOW = 24;

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  if (n % 10 === 1) return `${n}st`;
  if (n % 10 === 2) return `${n}nd`;
  if (n % 10 === 3) return `${n}rd`;
  return `${n}th`;
}

export function hintForIndex(index) {
  return `${ordinal(index + 1)} note`;
}

/** Lesson 1 always uses the written octave. Master does too, once the notes are shown. */
export function octaveModeForLesson(kind, notesRevealed) {
  return kind === "master" && !notesRevealed ? "any" : "written";
}

/** Cents error against the exact expected MIDI. An octave shift is not a match. */
export function nearestPitch(hz, expectedMidi) {
  if (midiFromHz(hz) == null || expectedMidi == null) return null;
  const cents = centsBetween(hz, expectedMidi);
  if (cents == null) return null;
  return { cents, midi: expectedMidi, shift: 0 };
}

/** Closest octave of the expected pitch class. The shift is a multiple of 12. */
export function pitchShiftFor(hz, expectedMidi) {
  if (midiFromHz(hz) == null || expectedMidi == null) return null;
  const written = Math.round(expectedMidi);
  let best = null;
  for (let oct = -6; oct <= 6; oct += 1) {
    const midi = written + oct * 12;
    const cents = centsBetween(hz, midi);
    if (cents == null) continue;
    if (!best || Math.abs(cents) < Math.abs(best.cents)) {
      best = { cents, midi, shift: midi - written };
    }
  }
  return best;
}

export function matchPitch(hz, expectedMidi, limit = FOLLOW_CENTS, options = null) {
  const octave = options?.octave === "any" ? "any" : "written";
  let near = null;
  if (octave === "any") {
    const shift = options?.shift;
    if (shift == null) {
      near = pitchShiftFor(hz, expectedMidi);
    } else {
      const midi = Math.round(expectedMidi) + shift;
      const cents = centsBetween(hz, midi);
      near = cents == null ? null : { cents, midi, shift };
    }
  } else {
    near = nearestPitch(hz, expectedMidi);
  }
  if (!near || Math.abs(near.cents) > limit) return null;
  return near;
}

export function createFollower(expected, origin = null, options = null) {
  const notes = Array.isArray(expected) ? expected.slice() : [];
  return {
    expected: notes,
    index: 0,
    sustainMs: 0,
    armed: true,
    heard: [],
    closest: null,
    started: false,
    ended: false,
    passed: false,
    reason: null,
    hint: null,
    origin,
    lastVoicedT: null,
    peak: 0,
    releaseAmp: 0,
    sawRelease: false,
    noise: [],
    wrongMs: 0,
    wrongAnchor: null,
    wrongSamples: [],
    wrongFrames: [],
    briefMatch: null,
    failure: null,
    octave: options?.octave === "any" ? "any" : "written",
    octaveShift: null,
    pendingShift: null,
  };
}

function confidenceOf(frame) {
  const value = frame?.confidence;
  return typeof value === "number" && Number.isFinite(value) ? value : 1;
}

function rememberNoise(state, amp) {
  if (!state.noise) state.noise = [];
  state.noise.push(Math.max(0, amp));
  if (state.noise.length > NOISE_WINDOW) state.noise.shift();
}

/** Low percentile of recent non-tonal frames, so a steady quiet note does not raise its own gate. */
function noiseFloor(state) {
  const samples = state.noise;
  if (!samples?.length) return 0;
  const sorted = samples.slice().sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.2));
  return sorted[index];
}

function frameIsVoiced(state, frame) {
  const amp = frame?.amp ?? 0;
  const hz = frame?.hz ?? 0;
  const sure = confidenceOf(frame) >= CONFIDENCE_MIN;
  const inBand = hz > VOICED_MIN_HZ && hz < VOICED_MAX_HZ;
  if (!sure || !(amp > AMP_FLOOR)) rememberNoise(state, amp);
  const gate = Math.max(AMP_FLOOR, noiseFloor(state) * NOISE_RATIO);
  return sure && inBand && amp > gate;
}

function medianHz(samples, fallback = null) {
  const valid = Array.isArray(samples)
    ? samples.filter((value) => typeof value === "number" && Number.isFinite(value) && value > 0)
    : [];
  if (!valid.length) return fallback;
  const sorted = valid.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function targetMidiForFailure(state) {
  const expected = state.expected[state.index];
  if (expected == null) return { targetMidi: null, allowAnyOctave: false };
  const allowAnyOctave = state.octave === "any" && state.octaveShift == null;
  const targetMidi = state.octave === "any" && state.octaveShift != null
    ? expected + state.octaveShift
    : expected;
  return { targetMidi, allowAnyOctave };
}

/** Classify why a voiced pitch missed the target: slight/very sharp or flat, wrong octave, or wrong note. */
export function classifyPitchFailure(hz, expectedMidi, { allowAnyOctave = false } = {}) {
  const heard = heardPitch(hz);
  if (!heard || expectedMidi == null) {
    return {
      kind: "wrong-note",
      cents: null,
      direction: null,
      targetMidi: expectedMidi ?? null,
      heardMidi: null,
      heardCents: null,
      heardHz: hz ?? null,
    };
  }
  const targetMidi = allowAnyOctave
    ? (pitchShiftFor(hz, expectedMidi)?.midi ?? expectedMidi)
    : expectedMidi;
  const cents = centsBetween(hz, targetMidi);
  const wrongOctave = !allowAnyOctave
    && pitchClassOf(heard.midi) === pitchClassOf(targetMidi)
    && Math.round(heard.midi) !== Math.round(targetMidi);
  if (wrongOctave) {
    return {
      kind: heard.midi > targetMidi ? "wrong-octave-high" : "wrong-octave-low",
      cents,
      direction: null,
      targetMidi,
      heardMidi: heard.midi,
      heardCents: heard.cents,
      heardHz: hz,
    };
  }
  const abs = Math.abs(cents ?? 0);
  const direction = (cents ?? 0) < 0 ? "flat" : "sharp";
  let kind = "wrong-note";
  if (abs <= SLIGHT_OFF_CENTS + 1e-6) {
    kind = direction === "flat" ? "slightly-flat" : "slightly-sharp";
  } else if (abs <= VERY_OFF_CENTS + 1e-6) {
    kind = direction === "flat" ? "very-flat" : "very-sharp";
  }
  return {
    kind,
    cents,
    direction,
    targetMidi,
    heardMidi: heard.midi,
    heardCents: heard.cents,
    heardHz: hz,
  };
}

function finish(state, reason) {
  if (state.ended) return state;
  state.ended = true;
  state.reason = reason;
  state.passed = reason === "matched";
  state.hint = state.passed ? null : hintForIndex(state.index);
  if (state.passed) {
    state.failure = null;
    return state;
  }
  if (reason === "timeout") {
    state.failure = {
      index: state.index,
      reason: "timeout",
      kind: "timeout",
      cents: null,
      direction: null,
      expectedMidi: state.expected[state.index] ?? null,
      heardMidi: null,
      heardCents: null,
      heardHz: null,
    };
    return state;
  }
  const { targetMidi, allowAnyOctave } = targetMidiForFailure(state);
  if (!state.armed && !state.sawRelease && state.index > 0) {
    state.failure = {
      index: state.index,
      reason: "silence",
      kind: "reattack",
      cents: null,
      direction: null,
      expectedMidi: targetMidi,
      heardMidi: null,
      heardCents: null,
      heardHz: null,
    };
  } else if (state.briefMatch && state.briefMatch.index === state.index) {
    state.failure = {
      index: state.index,
      reason: "silence",
      kind: "too-short",
      cents: state.briefMatch.cents,
      direction: null,
      expectedMidi: targetMidi,
      heardMidi: state.briefMatch.midi,
      heardCents: state.briefMatch.cents,
      heardHz: state.briefMatch.hz,
    };
  } else if (state.closest && state.closest.index === state.index) {
    const classified = classifyPitchFailure(state.closest.hz, targetMidi, { allowAnyOctave });
    state.failure = {
      index: state.index,
      reason: "silence",
      expectedMidi: classified.targetMidi,
      ...classified,
    };
  } else {
    state.failure = {
      index: state.index,
      reason: "silence",
      kind: "silence",
      cents: null,
      direction: null,
      expectedMidi: targetMidi,
      heardMidi: null,
      heardCents: null,
      heardHz: null,
    };
  }
  return state;
}

/** The note that was actually in the air, and how many cents it sits from that note. */
export function heardPitch(hz) {
  const midiFloat = midiFromHz(hz);
  if (midiFloat == null) return null;
  const midi = Math.round(midiFloat);
  const cents = centsBetween(hz, midi);
  if (cents == null) return null;
  return { midi, cents, hz };
}

function matchOptions(state) {
  return {
    octave: state?.octave === "any" ? "any" : "written",
    shift: state?.octave === "any" ? state.octaveShift : null,
  };
}

/** The first note may pick any octave. Later notes stay on that same shift. */
function acceptMatch(state, match) {
  if (!match) return null;
  if (state.octave !== "any" || state.octaveShift != null) return match;
  if (state.pendingShift == null || state.pendingShift === match.shift) {
    state.pendingShift = match.shift;
    return match;
  }
  return null;
}

function clearPending(state) {
  if (state.octaveShift == null) state.pendingShift = null;
}

function commitShift(state, match) {
  if (state.octave === "any" && state.octaveShift == null && Number.isFinite(match?.shift)) {
    state.octaveShift = match.shift;
    state.pendingShift = match.shift;
  }
}

function rememberClosest(state, frame, expectedMidi) {
  const near = matchPitch(frame.hz, expectedMidi, Infinity, matchOptions(state));
  const heard = heardPitch(frame.hz);
  if (!near || !heard) return;
  const previous = state.closest;
  const closer = !previous
    || previous.index !== state.index
    || Math.abs(near.cents) < Math.abs(previous.error);
  if (!closer) return;
  state.closest = {
    index: state.index,
    cents: heard.cents,
    midi: heard.midi,
    hz: frame.hz,
    error: near.cents,
  };
}

function confirm(state, match, frame) {
  commitShift(state, match);
  state.heard.push({
    index: state.index,
    cents: match.cents,
    midi: match.midi,
    hz: frame.hz,
  });
  const prev = state.expected[state.index];
  state.index += 1;
  state.sustainMs = 0;
  state.closest = null;
  const finishedPeak = Math.max(state.peak, frame.amp ?? 0);
  if (state.index >= state.expected.length) {
    state.peak = finishedPeak;
    return finish(state, "matched");
  }
  state.peak = 0;
  const next = state.expected[state.index];
  state.sawRelease = false;
  resetWrong(state);
  state.briefMatch = null;
  if (Math.round(prev) === Math.round(next)) {
    state.armed = false;
    state.releaseAmp = finishedPeak * 0.5;
  } else {
    state.armed = true;
  }
  return state;
}

function pitchClassOf(midi) {
  return ((Math.round(midi) % 12) + 12) % 12;
}

function failWrong(state, hz) {
  if (state.ended) return state;
  const { targetMidi, allowAnyOctave } = targetMidiForFailure(state);
  const classified = classifyPitchFailure(hz, targetMidi, { allowAnyOctave });
  const wrongOctave = classified.kind === "wrong-octave-high" || classified.kind === "wrong-octave-low";
  state.ended = true;
  state.reason = "wrong";
  state.passed = false;
  state.hint = wrongOctave
    ? `${hintForIndex(state.index)}, wrong octave`
    : hintForIndex(state.index);
  state.failure = {
    index: state.index,
    reason: "wrong",
    expectedMidi: classified.targetMidi,
    ...classified,
  };
  return state;
}

function isPreviousRing(state, hz) {
  if (state.index <= 0) return false;
  const prev = state.expected[state.index - 1];
  const expected = state.expected[state.index];
  if (prev == null || expected == null) return false;
  if (Math.round(prev) === Math.round(expected)) return false;
  return matchPitch(hz, prev, FOLLOW_CENTS, matchOptions(state)) != null;
}

function resetWrong(state) {
  state.wrongMs = 0;
  state.wrongAnchor = null;
  state.wrongSamples = [];
  state.wrongFrames = [];
}

function trackWrong(state, frame, prevVoiced) {
  clearPending(state);
  const t = Number(frame.t);
  const amp = frame.amp ?? 0;
  const heard = midiFromHz(frame.hz);
  const drifted = heard == null
    || state.wrongAnchor == null
    || Math.abs(heard - state.wrongAnchor) * 100 > FOLLOW_CENTS;
  if (drifted) {
    // A scoop or slide keeps moving, so only a steady wrong pitch counts.
    state.wrongAnchor = heard;
    state.wrongMs = 0;
    state.wrongSamples = [frame.hz];
    state.wrongFrames = [frame];
  } else if (prevVoiced != null) {
    const gap = t - prevVoiced;
    if (gap > HOLD_GAP_MS) {
      state.wrongMs = 0;
      state.wrongSamples = [frame.hz];
      state.wrongFrames = [frame];
    } else if (gap > 0) {
      state.wrongMs += gap;
      if (!state.wrongSamples) state.wrongSamples = [];
      state.wrongSamples.push(frame.hz);
      if (!state.wrongFrames) state.wrongFrames = [];
      state.wrongFrames.push(frame);
    }
  }
  const expectedMidi = state.expected[state.index];
  if (expectedMidi != null) rememberClosest(state, frame, expectedMidi);
  state.sustainMs = 0;
  state.peak = 0;
  state.started = true;
  state.lastVoicedT = t;
  if (state.wrongMs >= WRONG_MS) return failWrong(state, medianHz(state.wrongSamples, frame.hz));
  return state;
}

function hearPrevious(state, frame) {
  resetWrong(state);
  state.sustainMs = 0;
  state.peak = 0;
  state.started = true;
  state.lastVoicedT = frame.t;
  return state;
}

export function tickFollower(state, now) {
  if (!state || state.ended) return state;
  if (state.origin == null) state.origin = now;
  const elapsed = now - state.origin;
  if (state.started && state.lastVoicedT != null && now - state.lastVoicedT >= SILENCE_MS) {
    return finish(state, "silence");
  }
  if (!state.started && elapsed >= NO_SOUND_MS) return finish(state, "timeout");
  return state;
}

export function stepFollower(state, frame) {
  if (!state || state.ended) return state;
  const t = Number(frame?.t);
  if (!Number.isFinite(t)) return state;
  if (state.origin == null) state.origin = t;
  const amp = frame.amp ?? 0;
  const hz = frame.hz ?? 0;
  const voiced = frameIsVoiced(state, frame);
  if (!voiced) {
    if (!state.armed && state.lastVoicedT != null && t - state.lastVoicedT >= REATTACK_GAP_MS) {
      state.sawRelease = true;
    }
    return tickFollower(state, t);
  }

  const expectedMidi = state.expected[state.index];
  const rawMatch = expectedMidi == null ? null : matchPitch(hz, expectedMidi, FOLLOW_CENTS, matchOptions(state));
  const match = acceptMatch(state, rawMatch);
  const prevVoiced = state.lastVoicedT;

  if (expectedMidi != null && !match && isPreviousRing(state, hz)) {
    return hearPrevious(state, frame);
  }

  if (!state.armed) {
    const gap = prevVoiced == null ? Infinity : t - prevVoiced;
    if (gap >= REATTACK_GAP_MS || amp <= state.releaseAmp) state.sawRelease = true;
    if (!(state.sawRelease && amp > state.releaseAmp && match)) {
      if (!match && expectedMidi != null) return trackWrong(state, frame, prevVoiced);
      resetWrong(state);
      state.started = true;
      state.lastVoicedT = t;
      if (amp > state.peak) state.peak = amp;
      return state;
    }
    state.armed = true;
    state.sustainMs = 0;
    resetWrong(state);
    state.peak = amp;
    state.started = true;
    state.lastVoicedT = t;
    return state;
  }

  if (!match) {
    if (expectedMidi == null) {
      state.started = true;
      state.lastVoicedT = t;
      return state;
    }
    return trackWrong(state, frame, prevVoiced);
  }

  resetWrong(state);
  if (prevVoiced != null) {
    const gap = t - prevVoiced;
    if (gap > HOLD_GAP_MS) {
      state.sustainMs = 0;
      state.peak = 0;
      clearPending(state);
    }
    else if (gap > 0) state.sustainMs += gap;
  }
  if (amp > state.peak) state.peak = amp;
  state.started = true;
  state.lastVoicedT = t;
  state.briefMatch = {
    index: state.index,
    cents: match.cents,
    midi: match.midi,
    hz: frame.hz,
    sustainMs: state.sustainMs,
  };
  if (state.sustainMs >= SUSTAIN_MS) return confirm(state, match, frame);
  return state;
}

export function runFollower(expected, frames, origin = 0, options = null) {
  let state = createFollower(expected, origin, options);
  for (const frame of frames) state = stepFollower(state, frame);
  return state;
}

/**
 * Hold window kept for tests. A matched phrase no longer discards frames for
 * this long: the same pitch stays guarded until a real re-attack, and a new
 * pitch has to hold before it can start the next phrase.
 */
export const APPLY_MATCH_COOLDOWN_MS = 250;

/** A new pitch must hold this long before it can end the release guard. Above a 20 ms flicker, below an eighth note. */
const APPLY_AWAY_MS = 50;

/**
 * Continuous phrase spotter for Apply.
 * Wrong notes, silence, and timeouts rearm the follower instead of failing.
 * A pass counts a hit, then holds the guard while the final note rings.
 * The same written pitch rearms only after a gap or a dip that rises again.
 * A different pitch rearms once it has held long enough to be a real note.
 */
export function createApplySpotter(expected, origin = null, options = null) {
  const notes = Array.isArray(expected) ? expected.slice() : [];
  const octave = options?.octave ?? "any";
  const follower = createFollower(notes, origin, { octave });
  return {
    expected: notes,
    octave,
    origin,
    hits: 0,
    awaitRelease: false,
    releaseAmp: 0,
    releaseMidi: null,
    lastVoicedT: null,
    matchAt: null,
    sawRelease: false,
    sawUnvoiced: false,
    awayFrames: [],
    awayMs: 0,
    awayAnchor: null,
    shadows: [],
    noise: follower.noise,
    follower,
  };
}

function applyResult(state, matched = false) {
  return { state, matched, hits: state?.hits ?? 0 };
}

function rearmApplyFollower(state, origin) {
  const noise = state.follower?.noise ?? state.noise ?? [];
  const follower = createFollower(state.expected, origin, { octave: state.octave });
  follower.noise = noise;
  state.noise = noise;
  state.follower = follower;
  state.awaitRelease = false;
  state.releaseMidi = null;
  state.releaseAmp = 0;
  state.matchAt = null;
  state.sawRelease = false;
  state.sawUnvoiced = false;
  state.awayFrames = [];
  state.awayMs = 0;
  state.awayAnchor = null;
  state.shadows = [];
  return follower;
}

function acceptApplyMatch(state, frame) {
  const follower = state.follower;
  const heard = follower?.heard?.[follower.heard.length - 1];
  const amp = Math.max(follower?.peak || 0, frame?.amp || 0);
  const confirmAmp = Number.isFinite(frame?.amp) ? frame.amp : amp;
  const at = Number(frame?.t);
  const when = Number.isFinite(at) ? at : (follower?.lastVoicedT ?? null);
  state.hits += 1;
  state.awaitRelease = true;
  state.releaseAmp = amp * 0.5;
  state.releaseMidi = heard?.midi ?? null;
  state.lastVoicedT = when;
  state.matchAt = when;
  state.sawRelease = confirmAmp <= state.releaseAmp;
  state.sawUnvoiced = false;
  state.awayFrames = [];
  state.awayMs = 0;
  state.awayAnchor = null;
  state.shadows = [];
  if (follower?.noise) state.noise = follower.noise;
  return applyResult(state, true);
}

function followerWrongOnFrame(follower) {
  return Boolean(follower?.wrongFrames?.length) || follower?.reason === "wrong";
}

function shadowSignature(follower) {
  return `${follower?.index ?? 0}:${follower?.octaveShift ?? "null"}`;
}

function dedupeShadows(state) {
  const primarySig = state.follower && !state.follower.ended ? shadowSignature(state.follower) : null;
  const seen = new Set(primarySig ? [primarySig] : []);
  const next = [];
  for (const shadow of state.shadows ?? []) {
    if (!shadow || shadow.ended) continue;
    const sig = shadowSignature(shadow);
    if (seen.has(sig)) continue;
    seen.add(sig);
    next.push(shadow);
  }
  next.sort((a, b) => (b.lastActiveT ?? -Infinity) - (a.lastActiveT ?? -Infinity)
    || b.index - a.index
    || (b.sustainMs ?? 0) - (a.sustainMs ?? 0));
  state.shadows = next.slice(0, 4);
}

function bestProgressShadow(state) {
  let best = null;
  for (const shadow of state.shadows ?? []) {
    if (!shadow || shadow.ended) continue;
    if (!(shadow.index > 0 || shadow.sustainMs > 0)) continue;
    if (!best
      || shadow.index > best.index
      || (shadow.index === best.index && (shadow.sustainMs ?? 0) > (best.sustainMs ?? 0))) {
      best = shadow;
    }
  }
  return best;
}

function promoteShadow(state, shadow) {
  if (state.noise) shadow.noise = state.noise;
  state.follower = shadow;
  state.shadows = (state.shadows ?? []).filter((item) => item !== shadow && !item.ended);
  dedupeShadows(state);
}

function stepApplyShadows(state, frame, primaryPrevIndex, primaryWrong) {
  const existing = state.shadows ?? [];
  const nextShadows = [];
  let anyShadowOnFirstNote = false;
  const at = Number(frame?.t);
  for (const shadow of existing) {
    const prevIndex = shadow.index;
    const updated = stepFollower(shadow, frame);
    if (updated.ended) {
      if (updated.passed) {
        if (state.noise) updated.noise = state.noise;
        state.follower = updated;
        return acceptApplyMatch(state, frame);
      }
      continue;
    }
    const wrong = followerWrongOnFrame(updated);
    if (!wrong) {
      if (Number.isFinite(at)) updated.lastActiveT = at;
      if (prevIndex === 0 || (prevIndex === 1 && updated.index === 1)) {
        anyShadowOnFirstNote = true;
      }
    }
    nextShadows.push(updated);
  }
  state.shadows = nextShadows;

  const firstExpected = state.expected[0];
  const ringingFirstNote = primaryPrevIndex === 1
    && !primaryWrong
    && state.follower?.index === 1;
  const canSpawn = primaryPrevIndex > 0
    && !ringingFirstNote
    && !anyShadowOnFirstNote
    && firstExpected != null
    && frame
    && applyFrameVoiced(state, frame)
    && matchPitch(frame.hz, firstExpected, FOLLOW_CENTS, { octave: state.octave }) != null
    && !state.shadows.some((shadow) => shadow.index === 0);

  if (canSpawn) {
    const candidate = createFollower(state.expected, Number.isFinite(at) ? at : state.origin, { octave: state.octave });
    candidate.noise = (state.follower?.noise ?? state.noise ?? []).slice();
    const stepped = stepFollower(candidate, frame);
    if (stepped.ended) {
      if (stepped.passed) {
        if (state.noise) stepped.noise = state.noise;
        state.follower = stepped;
        return acceptApplyMatch(state, frame);
      }
    } else {
      if (!followerWrongOnFrame(stepped) && Number.isFinite(at)) stepped.lastActiveT = at;
      state.shadows.push(stepped);
    }
  }
  dedupeShadows(state);
  return null;
}

function replayIntoFollower(state, frames) {
  let settled = null;
  for (const replayed of frames) {
    state.follower = stepFollower(state.follower, replayed);
    const ended = Boolean(state.follower?.ended);
    settled = settleApplyFollower(state, replayed, false);
    if (settled?.matched || ended) return settled;
  }
  return settled;
}

function settleApplyFollower(state, frame, allowRestep) {
  const follower = state.follower;
  if (!follower?.ended) return null;
  if (follower.passed) return acceptApplyMatch(state, frame);
  const promoted = bestProgressShadow(state);
  if (promoted) {
    promoteShadow(state, promoted);
    return applyResult(state, false);
  }
  if (follower.reason === "wrong" && allowRestep && frame) {
    const buffered = follower.wrongFrames?.length ? follower.wrongFrames : [frame];
    const origin = Number(buffered[0]?.t);
    rearmApplyFollower(state, Number.isFinite(origin) ? origin : Number(frame.t));
    return replayIntoFollower(state, buffered);
  }
  const at = Number(frame?.t);
  rearmApplyFollower(state, Number.isFinite(at) ? at : state.follower?.origin);
  return applyResult(state, false);
}

function applyFrameVoiced(state, frame) {
  const probe = state.follower;
  if (!probe) return false;
  if (!probe.noise) probe.noise = state.noise ?? [];
  return frameIsVoiced(probe, frame);
}

function applyPitchAway(frame, midi) {
  if (midi == null || !(frame?.hz > 0)) return false;
  return matchPitch(frame.hz, midi, FOLLOW_CENTS, { octave: "written" }) == null;
}

function clearAway(state) {
  state.awayFrames = [];
  state.awayMs = 0;
  state.awayAnchor = null;
}

function applyReleaseDecision(state, frame) {
  const t = Number(frame?.t);
  if (!state.awaitRelease || !Number.isFinite(t) || state.matchAt == null) return { ready: false };
  const voiced = applyFrameVoiced(state, frame);
  const amp = frame?.amp ?? 0;
  const gap = state.lastVoicedT == null ? Infinity : t - state.lastVoicedT;

  if (!voiced) {
    state.sawUnvoiced = true;
    if (gap >= REATTACK_GAP_MS) {
      state.sawRelease = true;
      clearAway(state);
      return { ready: true, replay: [] };
    }
    return { ready: false };
  }

  if (!applyPitchAway(frame, state.releaseMidi)) {
    // The written pitch that just matched keeps ringing. A dip or callback jitter alone is not a new attack.
    clearAway(state);
    const gapped = state.sawUnvoiced && gap >= REATTACK_GAP_MS;
    const rose = state.sawRelease && amp > state.releaseAmp;
    if (gapped || rose) return { ready: true, replay: [frame] };
    state.sawUnvoiced = false;
    if (amp <= state.releaseAmp) state.sawRelease = true;
    state.lastVoicedT = t;
    return { ready: false };
  }

  state.sawUnvoiced = false;
  const heard = midiFromHz(frame.hz);
  const drifted = heard == null
    || state.awayAnchor == null
    || Math.abs(heard - state.awayAnchor) * 100 > FOLLOW_CENTS
    || gap > HOLD_GAP_MS;
  if (drifted) {
    state.awayAnchor = heard;
    state.awayMs = 0;
    state.awayFrames = [frame];
  } else {
    state.awayMs += gap;
    state.awayFrames.push(frame);
  }
  state.lastVoicedT = t;
  if (state.awayMs >= APPLY_AWAY_MS) return { ready: true, replay: state.awayFrames.slice() };
  return { ready: false };
}

export function stepApplySpotter(state, frame) {
  if (!state) return { state, matched: false, hits: 0 };
  if (state.awaitRelease) {
    const decision = applyReleaseDecision(state, frame);
    if (!decision.ready) return applyResult(state, false);
    const replay = decision.replay ?? [];
    const originAt = Number(replay[0]?.t ?? frame?.t);
    rearmApplyFollower(state, Number.isFinite(originAt) ? originAt : state.origin);
    const settled = replayIntoFollower(state, replay);
    if (settled) return settled;
    return applyResult(state, false);
  }
  const prevIndex = state.follower?.index ?? 0;
  state.follower = stepFollower(state.follower, frame);
  if (state.follower?.ended && state.follower.passed) {
    return acceptApplyMatch(state, frame);
  }
  const primaryWrong = followerWrongOnFrame(state.follower);
  const shadowHit = stepApplyShadows(state, frame, prevIndex, primaryWrong);
  if (shadowHit) return shadowHit;
  const settled = settleApplyFollower(state, frame, true);
  if (settled) return settled;
  return applyResult(state, false);
}

export function tickApplySpotter(state, now) {
  if (!state) return { state, matched: false, hits: 0 };
  if (state.awaitRelease || !state.follower) return applyResult(state, false);
  if (state.shadows?.length) {
    const nextShadows = [];
    for (const shadow of state.shadows) {
      const ticked = tickFollower(shadow, now);
      if (ticked.ended) {
        if (ticked.passed) {
          if (state.noise) ticked.noise = state.noise;
          state.follower = ticked;
          return acceptApplyMatch(state, { t: now, amp: ticked.peak || 0 });
        }
        continue;
      }
      nextShadows.push(ticked);
    }
    state.shadows = nextShadows;
  }
  state.follower = tickFollower(state.follower, now);
  if (!state.follower?.ended) return applyResult(state, false);
  if (state.follower.passed) return acceptApplyMatch(state, { t: now, amp: state.follower.peak || 0 });
  const promoted = bestProgressShadow(state);
  if (promoted) {
    promoteShadow(state, promoted);
    return applyResult(state, false);
  }
  rearmApplyFollower(state, now);
  return applyResult(state, false);
}

export function noteName(midi, shownKey) {
  const rounded = Math.round(midi);
  const spelled = spellShownMidi(rounded, shownKey || true);
  return `${spelled.name}${spelled.octave}`;
}

function formatHeard(midi, cents, shownKey) {
  const rounded = Math.round(cents);
  const body = rounded === 0 ? "0¢" : `${rounded > 0 ? "+" : "−"}${Math.abs(rounded)}¢`;
  return `${noteName(midi, shownKey)} ${body}`;
}

export function formatLevelDb(amp) {
  if (!(amp > 0)) return "— dB";
  const db = 20 * Math.log10(amp);
  if (!Number.isFinite(db)) return "— dB";
  return `${db.toFixed(1)} dB`;
}

/** Live debug line: rms, dB, nearest note and cents, YIN confidence. */
export function formatLiveLine(frame, shownKey = null) {
  const amp = frame?.rms ?? frame?.amp ?? 0;
  const confidence = typeof frame?.confidence === "number" && Number.isFinite(frame.confidence)
    ? frame.confidence.toFixed(2)
    : "—";
  const heard = frame?.hz > VOICED_MIN_HZ && frame.hz < VOICED_MAX_HZ ? heardPitch(frame.hz) : null;
  const note = heard ? formatHeard(heard.midi, heard.cents, shownKey) : "—";
  const level = Number.isFinite(amp) ? Number(amp).toFixed(4) : "0.0000";
  return `${level} rms · ${formatLevelDb(amp)} · ${note} · conf ${confidence}`;
}

/** Expected names, and what was heard for each note (name and cents). */
export function describeAttempt(state, shownKey = null) {
  const expected = state.expected.map((midi) => noteName(midi, shownKey));
  const heard = state.expected.map((_, index) => {
    const hit = state.heard.find((row) => row.index === index);
    if (hit) return formatHeard(hit.midi, hit.cents, shownKey);
    if (state.closest && state.closest.index === index) {
      return formatHeard(state.closest.midi, state.closest.cents, shownKey);
    }
    return "—";
  });
  return {
    expected,
    heard,
    text: `Expected ${expected.join(" ")} · Heard ${heard.join(" · ")}`,
  };
}

/** Keep the strip only while it still belongs to this key. A new key gets a fresh line. */
export function debugTextForKey(lastDebug, keyId, freshText) {
  if (lastDebug && lastDebug.keyId === keyId && lastDebug.text) return lastDebug.text;
  return freshText;
}

/**
 * Format a follower failure into user-facing note location + verdict copy in the player's
 * written transposition, keeping target note names hidden when staff notes are blurred.
 */
export function formatFailureFeedback(
  input,
  { displayMode = "concert", shownKey = null, notesVisible = true, expectedLabel = null } = {},
) {
  const failure = input?.failure ?? (input?.kind ? input : null);
  if (!failure) return null;
  const index = Number.isInteger(failure.index) ? failure.index : 0;
  const noteOrdinal = hintForIndex(index);
  const expectedText = notesVisible
    ? (expectedLabel || (failure.expectedMidi != null
      ? noteName(concertMidiToWritten(failure.expectedMidi, displayMode), shownKey)
      : null))
    : null;
  const heardText = failure.heardMidi != null
    ? noteName(concertMidiToWritten(failure.heardMidi, displayMode), shownKey)
    : null;
  const centsText = Number.isFinite(failure.cents)
    ? `${failure.cents >= 0 ? "+" : "−"}${Math.round(Math.abs(failure.cents))}¢`
    : "";
  const noteText = failure.kind === "timeout"
    ? ""
    : (expectedText ? `${noteOrdinal} · ${expectedText}` : noteOrdinal);

  let tone = "warn";
  let verdictText = "Try again";
  switch (failure.kind) {
    case "slightly-flat":
      tone = "warn";
      verdictText = centsText ? `♭ Slightly flat (${centsText})` : "♭ Slightly flat";
      break;
    case "very-flat":
      tone = "error";
      verdictText = centsText ? `♭ Very flat (${centsText})` : "♭ Very flat";
      break;
    case "slightly-sharp":
      tone = "warn";
      verdictText = centsText ? `♯ Slightly sharp (${centsText})` : "♯ Slightly sharp";
      break;
    case "very-sharp":
      tone = "error";
      verdictText = centsText ? `♯ Very sharp (${centsText})` : "♯ Very sharp";
      break;
    case "wrong-note":
      tone = "error";
      verdictText = heardText ? `Wrong note · heard ${heardText}` : "Wrong note";
      break;
    case "wrong-octave-high":
      tone = "error";
      verdictText = heardText ? `Octave too high · heard ${heardText}` : "Octave too high";
      break;
    case "wrong-octave-low":
      tone = "error";
      verdictText = heardText ? `Octave too low · heard ${heardText}` : "Octave too low";
      break;
    case "too-short":
      tone = "warn";
      verdictText = "Too brief · hold a bit longer";
      break;
    case "reattack":
      tone = "warn";
      verdictText = "Repeat the note · new attack";
      break;
    case "early":
      tone = "warn";
      verdictText = "Early";
      break;
    case "late":
      tone = "warn";
      verdictText = "Late";
      break;
    case "silence":
      tone = "warn";
      verdictText = "Not heard";
      break;
    case "timeout":
      tone = "warn";
      verdictText = "No sound heard";
      break;
    default:
      tone = "warn";
      verdictText = "Try again";
      break;
  }

  const ariaLabel = [noteText, verdictText].filter(Boolean).join(". ");
  return {
    index,
    kind: failure.kind,
    tone,
    noteText,
    verdictText,
    ariaLabel,
  };
}
