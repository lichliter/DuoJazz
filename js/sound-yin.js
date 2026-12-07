/**
 * YIN pitch detector shared by the sound-page grade check and Node tests.
 * Same threshold and window idea as pitch-worklet.js, without AudioWorklet.
 */

export const YIN_THRESHOLD = 0.15;

export function rms(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

/** YIN period estimate. Confidence is 1 − d[tau] at the chosen lag. */
export function yinPitch(buf, sampleRate) {
  const n = buf.length;
  const half = n >> 1;
  if (half < 4 || !(sampleRate > 0)) return { hz: 0, confidence: 0 };
  let running = 0;
  let left = 1;
  let middle = 1;
  let best = 1;
  for (let lag = 1; lag < half; lag += 1) {
    let sum = 0;
    for (let i = 0; i < half; i += 1) {
      const delta = buf[i] - buf[i + lag];
      sum += delta * delta;
    }
    // Retain the Float32 rounding of both stages of the YIN difference table.
    const difference = Math.fround(sum);
    running += difference;
    const right = running > 0 ? Math.fround(difference * lag / running) : 1;
    if (lag === 2 || (lag > 2 && right < best)) best = right;
    if (lag > 2 && middle < YIN_THRESHOLD && !(right < middle)) {
      const tau = lag - 1;
      const denom = 2 * middle - right - left;
      const period = denom ? tau + (right - left) / (2 * denom) : tau;
      const confidence = Math.max(0, Math.min(1, 1 - middle));
      return { hz: period > 0 ? sampleRate / period : 0, confidence };
    }
    left = middle;
    middle = right;
  }
  return { hz: 0, confidence: Math.max(0, Math.min(1, 1 - best)) };
}

export function yinFrequency(buf, sampleRate) {
  return yinPitch(buf, sampleRate).hz;
}

export function collectPitchTrack(pcm, sampleRate, tempo, { hop = 1024, window = 2048 } = {}) {
  const beatDur = 60 / tempo;
  const observations = [];
  for (let i = 0; i + window <= pcm.length; i += hop) {
    const frame = pcm.subarray(i, i + window);
    const amp = rms(frame);
    const hz = amp > 0.008 ? yinFrequency(frame, sampleRate) : 0;
    observations.push({ beat: i / sampleRate / beatDur, hz, amp });
  }
  return observations;
}

export function hzFromMidi(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function addTone(pcm, sampleRate, { midi, start, duration, amp = 0.2, harmonics = [1] }) {
  const hz = hzFromMidi(midi);
  const i0 = Math.max(0, Math.floor(start * sampleRate));
  const n = Math.max(1, Math.floor(duration * sampleRate));
  for (let i = 0; i < n && i0 + i < pcm.length; i += 1) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.01) * Math.min(1, (duration - t) / 0.04);
    let s = 0;
    for (let h = 0; h < harmonics.length; h += 1) {
      s += Math.sin(2 * Math.PI * hz * harmonics[h] * t) * (harmonics[h] === 1 ? 1 : 0.35 / harmonics[h]);
    }
    pcm[i0 + i] += s * amp * env;
  }
}

export function addNoiseBurst(pcm, sampleRate, { start, duration, amp = 0.04, highpass = 0 }) {
  const i0 = Math.max(0, Math.floor(start * sampleRate));
  const n = Math.max(1, Math.floor(duration * sampleRate));
  let prev = 0;
  for (let i = 0; i < n && i0 + i < pcm.length; i += 1) {
    const env = 1 - i / n;
    const white = Math.random() * 2 - 1;
    const hp = white - prev;
    prev = white;
    pcm[i0 + i] += (highpass ? hp : white) * amp * env;
  }
}
