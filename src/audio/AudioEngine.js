import { HEADSET } from '../core/device.js';
import { synthesise } from './synth.js';

const VOICES = 16;
const RATE = 48000;
const BUS = { bounce: 'effects', table: 'effects', soft: 'effects', rim: 'effects', board: 'effects', swish: 'effects', net: 'effects', serve: 'effects', grab: 'effects', buzzer: 'effects', fanfare: 'effects', spring: 'effects', beep: 'effects', go: 'effects', roll: 'effects', cheer: 'crowd', groan: 'crowd', click: 'ui', hover: 'ui', chime: 'ui' };

export class AudioEngine {
  constructor() { this.ctx = null; this.buffers = {}; this.voices = []; this.next = 0; this.last = {}; this.pitch = 1; }

  /** Render every sound ahead of time, so entering XR is never held up by it. */
  prepare() { this.data = synthesise(RATE); }

  /** Must run inside a user gesture. Safe to call repeatedly. */
  unlock() {
    try {
      if (!this.ctx) this.#init();
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    } catch (e) { console.warn('Audio unavailable', e); }
  }

  #init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC({ latencyHint: 'interactive' }));
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10; limiter.ratio.value = 6; limiter.attack.value = 0.002; limiter.release.value = 0.12;
    this.master = ctx.createGain(); this.master.connect(limiter); limiter.connect(ctx.destination);
    this.bus = {};
    for (const k of ['effects', 'crowd', 'ui']) { this.bus[k] = ctx.createGain(); this.bus[k].connect(this.master); }
    for (const [k, data] of Object.entries(this.data ?? synthesise(RATE))) {
      const b = ctx.createBuffer(1, data.length, RATE); b.copyToChannel(data, 0); this.buffers[k] = b;
    }
    this.data = null;
    for (let i = 0; i < VOICES; i++) {
      const pan = ctx.createPanner();
      pan.panningModel = i < 8 && !HEADSET ? 'HRTF' : 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 0.5; pan.rolloffFactor = 0.8;
      const gain = ctx.createGain(); gain.connect(pan);
      this.voices.push({ pan, gain, src: null });
    }
    const rollPan = ctx.createPanner(); rollPan.refDistance = 0.5; const g = ctx.createGain(); g.gain.value = 0;
    const src = ctx.createBufferSource(); src.buffer = this.buffers.roll; src.loop = true; src.connect(g); g.connect(rollPan); rollPan.connect(this.bus.effects); src.start();
    this.rolling = { g, pan: rollPan, src };
    if (this.settings) this.apply(this.settings);
  }

  apply(s) {
    this.settings = s;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.mute ? 0 : s.master, t, 0.02);
    for (const k of ['effects', 'crowd', 'ui']) this.bus[k].gain.setTargetAtTime(s[k], t, 0.02);
  }

  listener(pos, forward, up) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = forward.x; l.forwardY.value = forward.y; l.forwardZ.value = forward.z;
      l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
    } else { l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z); }
  }

  /** @param {{x,y,z}|null} pos world position, or null for head-locked sound */
  play(name, { gain = 1, rate = 1, pos = null, gap = 0.02 } = {}) {
    const { ctx } = this;
    if (!ctx || ctx.state !== 'running' || !this.buffers[name] || gain < 0.004) return;
    const t = ctx.currentTime;
    if (t - (this.last[name] ?? -1) < gap) return; // a rattling ball should not machine-gun
    this.last[name] = t;
    const v = this.voices[this.next = (this.next + 1) % VOICES];
    try { v.src?.stop(); } catch { /* already ended */ }
    v.gain.disconnect(); v.pan.disconnect();
    const bus = this.bus[BUS[name] ?? 'effects'];
    if (pos) { v.pan.positionX.value = pos.x; v.pan.positionY.value = pos.y; v.pan.positionZ.value = pos.z; v.gain.connect(v.pan); v.pan.connect(bus); } else v.gain.connect(bus);
    const src = ctx.createBufferSource();
    src.buffer = this.buffers[name]; src.playbackRate.value = rate;
    v.gain.gain.setValueAtTime(Math.min(1.4, gain), t);
    src.connect(v.gain); src.start(); v.src = src;
    // A silent voice still costs audio time while it is connected.
    src.onended = () => { if (v.src === src) { v.src = null; v.gain.disconnect(); v.pan.disconnect(); } };
  }

  roll(level, pos) {
    if (!this.rolling) return;
    const t = this.ctx.currentTime;
    this.rolling.g.gain.setTargetAtTime(Math.min(0.5, level), t, 0.04);
    this.rolling.src.playbackRate.setTargetAtTime(0.7 + level, t, 0.05);
    if (pos) { this.rolling.pan.positionX.value = pos.x; this.rolling.pan.positionY.value = pos.y; this.rolling.pan.positionZ.value = pos.z; }
  }

  /** Loudness and brightness follow how hard the ball hit. */
  impact(surface, strength, pos) {
    const jitter = 0.96 + Math.random() * 0.08;
    const k = Math.min(1, strength / 3.2), gain = k ** 1.15;
    const map = { floor: ['bounce', 1.1, 0.92 + k * 0.2], desk: ['table', 0.9, 0.95 + k * 0.15], rim: ['rim', 1.25, 0.97 + k * 0.05], board: ['board', 1.1, 0.95 + k * 0.1], stand: ['soft', 0.8, 1.1], padding: ['soft', 0.9, 1], ball: ['bounce', 0.7, 1.45], hand: ['soft', 0.5, 1.25] };
    const [name, g, r] = map[surface] ?? map.padding;
    this.play(name, { gain: gain * g * 1.3, rate: r * jitter * this.pitch, pos, gap: 0.028 });
  }

  suspend() { this.ctx?.suspend().catch(() => {}); }
}
