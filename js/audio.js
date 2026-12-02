import {
  COUNT_IN_BEATS,
  beatsToSeconds,
  eventUsesSwing,
  formBarStarts,
  formForApplication,
  formMeterBeats,
} from "./music.js";
import { SampleLibrary } from "./sound-samples.js";
import {
  SAMPLE_FALLBACK_NOTICE,
  countInEvents,
  eventIsAudibleFrom,
  livePlaybackEvents,
} from "./sound-band.js";
import {
  BASS_BUS_GAIN,
  BASS_NOTE_GAIN,
  DRUM_BUS_GAIN,
  MELODY_BUS_GAIN,
  PIANO_BUS_GAIN,
  PIANO_NOTE_GAIN,
  busGain,
  melodyPlayGain,
  nearestSampleMidi,
} from "./melody-gain.js";

function midiToHz(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export { SAMPLE_FALLBACK_NOTICE };

export class Transport {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.pianoBus = null;
    this.bassBus = null;
    this.drumBus = null;
    this.melodyBus = null;
    this.playing = false;
    this.paused = false;
    this.epoch = 0;
    this.nodes = [];
    this.raf = 0;
    this.startedAt = 0;
    this.pausedBeats = 0;
    this.performanceBeats = 0;
    this.chorusLengthBeats = 0;
    this.looping = true;
    this.tempo = 96;
    this.swing = true;
    this.onUpdate = () => {};
    this.onEnded = () => {};
    this.lastConfig = null;
    this.cueGain = 1;
    this.ended = false;
    this.library = null;
    this.sampleStatus = "idle";
    this.sampleNotice = "";
    this.loadPromise = null;
    this.melodyKind = "piano";
    this.sampleRequest = 0;
    this.scheduledChorus = 0;
    this.continuation = null;
    this.beatsPerBar = 0;
  }

  meterBeats() {
    const explicit = Number(this.lastConfig?.beatsPerBar);
    if (explicit > 0) return explicit;
    if (this.beatsPerBar > 0) return this.beatsPerBar;
    const applicationId = this.lastConfig?.applicationId;
    if (!applicationId) return 4;
    try {
      const meter = formMeterBeats(formForApplication(applicationId));
      return meter > 0 ? meter : 4;
    } catch {
      return 4;
    }
  }

  assignMeter(config) {
    this.barStarts = null;
    if (Array.isArray(config?.barStarts) && config.barStarts.length) {
      this.barStarts = config.barStarts;
    }
    const explicit = Number(config?.beatsPerBar);
    if (explicit > 0) {
      this.beatsPerBar = explicit;
      return;
    }
    if (config?.applicationId) {
      try {
        const form = formForApplication(config.applicationId);
        const starts = formBarStarts(form);
        if (starts.length) this.barStarts = starts;
        const meter = formMeterBeats(form);
        this.beatsPerBar = meter > 0 ? meter : 4;
        return;
      } catch { /* Fall through to 4/4. */ }
    }
    this.beatsPerBar = 4;
  }

  async ensure() {
    if (this.ctx && this.ctx.state !== "closed") {
      if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") await this.ctx.resume();
      this.ensureBuses();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.stopAllNodes();
    // AudioNodes belong to their creating context, even after it closes.
    this.pianoBus = this.bassBus = this.drumBus = this.melodyBus = null;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.85;
    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 3;
    this.master.connect(compressor);
    compressor.connect(this.ctx.destination);
    this.ensureBuses();
    if (this.ctx.state === "suspended") await this.ctx.resume();
  }

  ensureBuses() {
    if (!this.ctx || this.pianoBus) return;
    this.pianoBus = this.ctx.createGain();
    this.bassBus = this.ctx.createGain();
    this.drumBus = this.ctx.createGain();
    this.melodyBus = this.ctx.createGain();
    this.pianoBus.gain.value = PIANO_BUS_GAIN;
    this.bassBus.gain.value = BASS_BUS_GAIN;
    this.drumBus.gain.value = DRUM_BUS_GAIN;
    this.melodyBus.gain.value = MELODY_BUS_GAIN;
    this.pianoBus.connect(this.master);
    this.bassBus.connect(this.master);
    this.drumBus.connect(this.master);
    this.melodyBus.connect(this.master);
  }

  applyMix(duckBacking) {
    this.ensureBuses();
    const duck = Boolean(duckBacking);
    this.pianoBus.gain.value = busGain("piano", duck);
    this.bassBus.gain.value = busGain("bass", duck);
    this.drumBus.gain.value = busGain("drum", duck);
    this.melodyBus.gain.value = busGain("melody", duck);
  }

  samplesReady() {
    return Boolean(this.library?.backingReady);
  }

  async prepareBacking({ onProgress, sampleSet = "piano" } = {}) {
    const request = ++this.sampleRequest;
    this.melodyKind = sampleSet;
    if (this.library?.backingReady && this.library.hasMelody(sampleSet)) {
      this.sampleStatus = "ready";
      this.sampleNotice = "";
      return { status: "ready", coldMs: this.library.coldMs, fromCache: this.library.fromCache };
    }
    this.sampleStatus = "loading";
    const pending = (this.loadPromise ?? Promise.resolve()).then(async () => {
      const result = this.library?.backingReady && this.library.hasMelody(sampleSet)
        ? { status: "ready", coldMs: this.library.coldMs, fromCache: this.library.fromCache }
        : await this.loadBacking((progress) => {
          if (request === this.sampleRequest) onProgress?.(progress);
        }, sampleSet);
      if (request === this.sampleRequest) {
        this.sampleStatus = result.status;
        this.sampleNotice = result.notice ?? "";
      }
      return result;
    }).finally(() => {
      if (this.loadPromise === pending) this.loadPromise = null;
    });
    this.loadPromise = pending;
    return pending;
  }

  async loadBacking(onProgress, sampleSet = "piano") {
    try {
      await this.ensure();
      if (!this.library) this.library = new SampleLibrary();
      await this.library.load(this.ctx, { onProgress, sampleSet });
      if (this.library.backingReady && this.library.hasMelody(sampleSet)) {
        return { status: "ready", coldMs: this.library.coldMs, fromCache: this.library.fromCache };
      }
      return { status: "fallback", notice: SAMPLE_FALLBACK_NOTICE };
    } catch {
      this.library = this.library ?? new SampleLibrary();
      return { status: "fallback", notice: SAMPLE_FALLBACK_NOTICE };
    }
  }

  trackSource(source, ...graphNodes) {
    this.nodes.push(source);
    source.onended = () => {
      source.onended = null;
      const index = this.nodes.indexOf(source);
      if (index !== -1) this.nodes.splice(index, 1);
      for (const node of [source, ...graphNodes]) {
        try {
          node.disconnect();
        } catch {}
      }
    };
  }

  stopAllNodes() {
    for (const node of [...this.nodes]) {
      try {
        node.stop();
      } catch {
        /* already stopped */
      }
      node.onended?.();
    }
    this.nodes = [];
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  stop({ fromEnd = false } = {}) {
    this.epoch += 1;
    this.continuation = null;
    this.stopAllNodes();
    this.playing = false;
    this.paused = false;
    this.pausedBeats = 0;
    this.performanceBeats = 0;
    if (!fromEnd) this.ended = false;
    this.onUpdate(this.snapshot());
  }

  pause() {
    if (!this.playing) return;
    this.pausedBeats = this.currentBeats();
    this.epoch += 1;
    this.continuation = null;
    this.stopAllNodes();
    this.playing = false;
    this.paused = true;
    this.onUpdate(this.snapshot());
  }

  currentBeats(audioTime = this.ctx?.currentTime) {
    if (!this.playing || !this.ctx) return this.paused ? this.pausedBeats : 0;
    const elapsed = audioTime - this.startedAt;
    const beats = elapsed / (60 / this.tempo);
    if (this.looping && this.chorusLengthBeats > 0 && elapsed >= 0) {
      const lengthSeconds = beatsToSeconds(this.chorusLengthBeats, this.tempo, false);
      const chorus = Math.floor((elapsed + 1e-9) / lengthSeconds);
      return Math.max(0, (elapsed - chorus * lengthSeconds) / (60 / this.tempo));
    }
    return beats;
  }

  barStartsForSnapshot() {
    if (Array.isArray(this.barStarts) && this.barStarts.length) return this.barStarts;
    if (Array.isArray(this.lastConfig?.barStarts) && this.lastConfig.barStarts.length) return this.lastConfig.barStarts;
    const applicationId = this.lastConfig?.applicationId;
    if (!applicationId) return null;
    try {
      const starts = formBarStarts(formForApplication(applicationId));
      return starts.length ? starts : null;
    } catch {
      return null;
    }
  }

  snapshot() {
    const beats = this.playing ? this.currentBeats() : this.pausedBeats;
    const inCountIn = (this.playing || this.paused) && beats < 0;
    const formBeats = Math.max(0, beats);
    let bar = 0;
    let beatInBar = 0;
    if (!inCountIn) {
      const starts = this.barStartsForSnapshot();
      if (Array.isArray(starts) && starts.length) {
        const length = this.chorusLengthBeats > 0 ? this.chorusLengthBeats : 0;
        const pos = length > 0 ? formBeats % length : formBeats;
        const startAt = (row) => (typeof row === "number" ? row : row.start);
        let index = 0;
        for (let i = 1; i < starts.length; i += 1) {
          if (startAt(starts[i]) <= pos + 1e-6) index = i;
          else break;
        }
        bar = index + 1;
        beatInBar = Math.floor(Math.max(0, pos - startAt(starts[index])) + 1e-6) + 1;
      } else {
        const meter = this.meterBeats();
        const bars = Math.max(1, this.chorusLengthBeats / meter);
        bar = Math.floor(formBeats / meter) % bars + 1;
        beatInBar = Math.floor(formBeats % meter) + 1;
      }
    }
    return {
      playing: this.playing,
      paused: this.paused,
      ended: this.ended,
      beats,
      inCountIn,
      bar,
      beatInBar,
      sampleStatus: this.sampleStatus,
      sampleNotice: this.sampleNotice,
    };
  }

  tone(time, freq, duration, { type = "sine", gain = 0.12, attack = 0.01, decay = 0.08, bus } = {}) {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(gain, time + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(duration, attack + decay));
    osc.connect(env);
    env.connect(bus ?? this.master);
    this.trackSource(osc, env);
    osc.start(time);
    osc.stop(time + duration + 0.05);
  }

  playSuccessDing() {
    if (this.ctx?.state !== "running") return;
    // Keep the cue above the microphone's accepted pitch range.
    this.tone(this.ctx.currentTime, 2093, 0.17, { gain: 0.15, attack: 0.003 });
  }

  playBuffer(buffer, time, { bus, gain = 0.2, duration = 0.5, playbackRate = 1, attack = 0.002, release = 0.07 } = {}) {
    if (!buffer) return;
    const src = this.ctx.createBufferSource();
    const env = this.ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = playbackRate;
    // Preserve the recorded attack and let note-off decay beyond the written gate.
    const noteOff = time + Math.max(attack, duration);
    const end = noteOff + release;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), time + attack);
    env.gain.setValueAtTime(Math.max(0.0002, gain), noteOff);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(env);
    env.connect(bus ?? this.master);
    this.trackSource(src, env);
    src.start(time);
    src.stop(end + 0.01);
  }

  noiseClick(time, { strong = false, gain = 0.18 } = {}) {
    const duration = strong ? 0.05 : 0.03;
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * duration, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    src.buffer = buffer;
    filter.type = "highpass";
    filter.frequency.value = strong ? 1800 : 1200;
    env.gain.setValueAtTime(gain, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    this.trackSource(src, filter, env);
    src.start(time);
    src.stop(time + duration);
  }

  eventTime(event, origin) {
    const swing = eventUsesSwing(event, this.swing);
    const start = beatsToSeconds(event.beat, this.tempo, swing);
    const dur = beatsToSeconds(event.beat + (event.durationBeats ?? 0.5), this.tempo, swing) - start;
    const time = origin + start;
    if (time + dur < this.ctx.currentTime) return null;
    return { time: Math.max(time, this.ctx.currentTime), dur };
  }

  scheduleEvent(event, origin) {
    const placed = this.eventTime(event, origin);
    if (!placed) return;
    const { time, dur } = placed;
    const vel = event.velocity ?? 0.7;
    const sampled = this.samplesReady();

    if (event.type === "click") {
      if (sampled) {
        const drum = event.strong ? "ride" : "hatClosed";
        const buffer = this.library.drum(drum);
        this.playBuffer(buffer, time, {
          bus: this.drumBus ?? this.master,
          gain: event.strong ? 0.34 : 0.22,
          duration: event.strong ? 0.9 : 0.22,
        });
        return;
      }
      this.noiseClick(time, { strong: event.strong, gain: event.strong ? 0.22 : 0.1 });
      return;
    }
    if (event.type === "cue") {
      const g = 0.16 * this.cueGain;
      if (g < 0.01) return;
      const freq = event.kind === "downbeat" ? 880 : 660;
      this.tone(time, freq, 0.18, { type: "triangle", gain: g, attack: 0.005, decay: 0.12 });
      this.tone(time, freq * 1.5, 0.12, { type: "sine", gain: g * 0.4, attack: 0.005, decay: 0.1 });
      return;
    }
    if (event.type === "melody") {
      const pick = this.library?.nearest(this.melodyKind, event.midi);
      if (pick?.buffer) {
        const sampleMidi = nearestSampleMidi(this.melodyKind, pick.midi);
        this.playBuffer(pick.buffer, time, {
          bus: this.melodyBus ?? this.master,
          gain: melodyPlayGain(this.melodyKind, sampleMidi, vel),
          attack: 0.002,
          release: this.melodyKind === "piano" ? 0.16 : this.melodyKind === "guitar" ? 0.12 : 0.045,
          duration: dur,
          playbackRate: pick.playbackRate,
        });
        return;
      }
      this.tone(time, midiToHz(event.midi), dur * 0.92, {
        type: "triangle",
        gain: 0.18,
        attack: 0.012,
        decay: 0.09,
      });
      this.tone(time, midiToHz(event.midi) * 2, dur * 0.6, {
        type: "sine",
        gain: 0.04,
        attack: 0.02,
        decay: 0.08,
      });
      return;
    }
    if (event.type === "piano" && sampled) {
      for (const midi of event.midis) {
        const pick = this.library.nearest("piano", midi);
        this.playBuffer(pick.buffer, time, {
          bus: this.pianoBus ?? this.master,
          gain: PIANO_NOTE_GAIN * vel,
          release: 0.16,
          duration: dur,
          playbackRate: pick.playbackRate,
        });
      }
      return;
    }
    if (event.type === "chord") {
      for (const midi of event.midis) {
        this.tone(time, midiToHz(midi), dur * 0.95, {
          type: "sine",
          gain: 0.045,
          attack: 0.03,
          decay: 0.2,
        });
      }
      return;
    }
    if (event.type === "guide") {
      for (const midi of event.midis) {
        this.tone(time, midiToHz(midi), dur * 0.8, {
          type: "triangle",
          gain: 0.03,
          attack: 0.02,
          decay: 0.15,
        });
      }
      return;
    }
    if (event.type === "bass") {
      if (sampled) {
        const pick = this.library.nearest("bass", event.midi);
        this.playBuffer(pick.buffer, time, {
          bus: this.bassBus ?? this.master,
          gain: BASS_NOTE_GAIN * vel,
          duration: dur,
          playbackRate: pick.playbackRate,
        });
        return;
      }
      this.tone(time, midiToHz(event.midi), dur * 0.88, {
        type: "sine",
        gain: 0.16,
        attack: 0.008,
        decay: 0.1,
      });
      return;
    }
    if (event.type === "drum" && sampled) {
      const buffer = this.library.drum(event.drum);
      const ride = event.drum.includes("ride") || event.drum.includes("Ride");
      const gain = event.drum === "kick" ? 0.45 * vel : ride ? 0.28 * vel : 0.32 * vel;
      this.playBuffer(buffer, time, {
        bus: this.drumBus ?? this.master,
        gain,
        duration: Math.max(dur, ride ? 1.4 : 0.35),
        playbackRate: 1,
      });
    }
  }

  scheduleCountIn(origin) {
    for (const event of countInEvents({ sampled: this.samplesReady() })) {
      this.scheduleEvent(event, origin);
    }
  }

  tick(epoch) {
    if (epoch !== this.epoch || !this.playing) return;
    if (this.continuation) {
      this.scheduleContinuation();
      if (epoch !== this.epoch || !this.playing) return;
    }
    const beats = this.currentBeats();
    this.performanceBeats = beats;
    const lengthSeconds = beatsToSeconds(this.chorusLengthBeats, this.tempo, false);
    const elapsed = this.ctx.currentTime - this.startedAt;
    if (this.looping && this.lastConfig && lengthSeconds > 0) {
      const currentChorus = Math.max(0, Math.floor((elapsed + 1e-9) / lengthSeconds));
      const lookAhead = 0.1 + beatsToSeconds(0.75, this.tempo, false);
      const upcomingChorus = currentChorus + 1;
      const scheduleThrough = elapsed + lookAhead >= upcomingChorus * lengthSeconds
        ? upcomingChorus : currentChorus;
      for (let chorus = Math.max(this.scheduledChorus + 1, currentChorus); chorus <= scheduleThrough; chorus += 1) {
        this.armChorus(this.lastConfig, {
          countIn: false,
          fromBeat: 0,
          origin: this.startedAt + chorus * lengthSeconds,
        });
        this.scheduledChorus = chorus;
      }
    }
    this.onUpdate(this.snapshot());
    if (epoch !== this.epoch || !this.playing) return;
    if (!this.looping && elapsed + 1e-9 >= lengthSeconds) {
      this.ended = true;
      this.stop({ fromEnd: true });
      this.onEnded();
      return;
    }
    this.raf = window.requestAnimationFrame(() => this.tick(epoch));
  }

  scheduleContinuation() {
    const run = this.continuation;
    const boundary = this.startedAt + beatsToSeconds(this.chorusLengthBeats, this.tempo, false);
    const remaining = boundary - this.ctx.currentTime;
    if (remaining > 0.08) return;
    if (run.pending === undefined) {
      run.pending = run.select() ?? null;
      if (run.pending) {
        // Schedule the downbeat ahead of time, while the playhead still tracks the current segment.
        const length = this.chorusLengthBeats;
        const beatsPerBar = this.beatsPerBar;
        const barStarts = this.barStarts;
        this.armChorus(run.pending.config, { countIn: false, fromBeat: 0, origin: boundary });
        run.pending.lengthBeats = this.chorusLengthBeats;
        run.pending.beatsPerBar = this.beatsPerBar;
        run.pending.barStarts = this.barStarts;
        this.chorusLengthBeats = length;
        this.beatsPerBar = beatsPerBar;
        this.barStarts = barStarts;
      }
    }
    if (remaining > 0 || !run.pending) return;
    const next = run.pending;
    run.pending = undefined;
    this.startedAt = boundary;
    this.chorusLengthBeats = next.lengthBeats;
    this.beatsPerBar = next.beatsPerBar;
    this.barStarts = next.barStarts;
    this.lastConfig = next.config;
    next.onStart();
  }

  armChorus(config, { countIn, fromBeat, origin = this.startedAt }) {
    this.assignMeter(config);
    const sampled = this.samplesReady();
    const source = config.events ?? livePlaybackEvents(config, { sampled });
    const events = source.filter((event) => eventIsAudibleFrom(event, fromBeat));
    if (countIn) this.scheduleCountIn(origin);
    for (const event of events) this.scheduleEvent(event, origin);
    this.chorusLengthBeats = config.lengthBeats ?? (config.stage === "learn" ? 8 : 32);
  }

  async start(config, { resume = false, countIn: withCountIn = true, nextSegment = null } = {}) {
    const generation = this.epoch;
    await this.ensure();
    if (this.epoch !== generation) return;
    this.stopAllNodes();
    this.epoch += 1;
    const epoch = this.epoch;
    this.tempo = config.tempo;
    this.swing = config.swing;
    this.looping = config.looping;
    this.assignMeter(config);
    // Adjacent segments share the same tempo and mix. The selector returns null to end playback.
    this.continuation = nextSegment ? { select: nextSegment, pending: undefined } : null;
    this.cueGain = config.cueGain ?? 1;
    if (typeof config.duckBacking === "boolean") this.applyMix(config.duckBacking);
    this.playing = true;
    this.paused = false;
    this.ended = false;
    const fromBeat = resume ? this.pausedBeats : 0;
    const countIn = withCountIn && (!resume || fromBeat < 0);
    // A preview still needs time for a written pickup ahead of beat one.
    const events = !resume && !withCountIn
      ? config.events ?? livePlaybackEvents(config, { sampled: this.samplesReady() })
      : null;
    const startBeat = events ? Math.min(0, ...events.map(event => event.beat)) : fromBeat;
    const countInSeconds = countIn && !resume ? beatsToSeconds(COUNT_IN_BEATS, this.tempo, false) : 0;
    this.startedAt = this.ctx.currentTime + countInSeconds - beatsToSeconds(startBeat, this.tempo, false);
    this.pausedBeats = 0;
    this.scheduledChorus = 0;
    this.lastConfig = events ? { ...config, events } : config;
    this.armChorus(this.lastConfig, {
      countIn,
      fromBeat: countIn && !resume ? -COUNT_IN_BEATS : startBeat,
    });
    this.onUpdate(this.snapshot());
    this.tick(epoch);
  }
}
