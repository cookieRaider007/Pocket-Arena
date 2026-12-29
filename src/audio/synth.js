/**
 * All sounds are synthesised at start-up; no samples are shipped.
 * Impacts use modal synthesis: a few decaying resonances plus a short noise contact.
 */
const TAU = Math.PI * 2;

function modal(sr, dur, modes, noise, seed = 1) {
  const n = Math.floor(sr * dur), out = new Float32Array(n);
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 1073741823.5 - 1);
  for (const [f, a, d, bend = 0] of modes) {
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      ph += (TAU * f * (1 + bend * Math.exp(-t * 60))) / sr;
      out[i] += Math.sin(ph) * a * Math.exp(-t / d);
    }
  }
  if (noise) {
    let lp = 0, hp = 0, prev = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, x = rnd();
      lp += (x - lp) * noise.lp; hp = noise.hp * (hp + lp - prev); prev = lp;
      out[i] += hp * noise.a * Math.exp(-t / noise.d);
    }
  }
  return finish(out, sr);
}

function finish(out, sr, peak = 0.9) {
  const n = out.length, fi = Math.floor(sr * 0.0006), fo = Math.floor(sr * 0.012);
  let m = 1e-6;
  for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(out[i]));
  for (let i = 0; i < n; i++) out[i] *= (peak / m) * Math.min(1, i / fi) * Math.min(1, (n - i) / fo);
  return out;
}

function shaped(sr, dur, env, cutoff, { q = 0.4, seed = 3 } = {}) {
  const n = Math.floor(sr * dur), out = new Float32Array(n);
  let s = seed, low = 0, band = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    s = (s * 16807) % 2147483647;
    const x = s / 1073741823.5 - 1, f = 2 * Math.sin((Math.PI * Math.min(cutoff(t), sr / 6.5)) / sr);
    low += f * band; const high = x - low - q * band; band += f * high;
    out[i] = band * env(t);
  }
  return finish(out, sr);
}

const bump = (t, c, w) => Math.exp(-(((t - c) / w) ** 2));

export function synthesise(sr) {
  return {
    bounce: modal(sr, 0.24, [[148, 1, 0.045, 0.7], [296, 0.4, 0.028, 0.4], [612, 0.16, 0.016], [1180, 0.07, 0.008]], { a: 0.8, d: 0.006, lp: 0.42, hp: 0.96 }, 11),
    table: modal(sr, 0.2, [[210, 1, 0.03, 0.4], [430, 0.5, 0.018], [905, 0.2, 0.01]], { a: 0.7, d: 0.005, lp: 0.5, hp: 0.95 }, 12),
    soft: modal(sr, 0.18, [[115, 1, 0.035, 0.5], [240, 0.3, 0.02]], { a: 0.5, d: 0.012, lp: 0.16, hp: 0.95 }, 13),
    rim: modal(sr, 0.75, [[523, 0.55, 0.16], [861, 0.8, 0.13], [1392, 0.55, 0.1], [2117, 0.4, 0.07], [3180, 0.22, 0.045], [4630, 0.1, 0.025], [176, 0.7, 0.04, 0.3]], { a: 0.7, d: 0.004, lp: 0.7, hp: 0.9 }, 14),
    board: modal(sr, 0.4, [[186, 1, 0.07, 0.2], [402, 0.6, 0.05], [745, 0.38, 0.035], [1490, 0.18, 0.018], [2600, 0.08, 0.01]], { a: 0.6, d: 0.006, lp: 0.5, hp: 0.94 }, 15),
    // Two overlapping whips of cord, then the tail settling.
    swish: shaped(sr, 0.5, (t) => 0.75 * bump(t, 0.045, 0.028) + bump(t, 0.125, 0.045) + 0.3 * bump(t, 0.24, 0.07), (t) => 2300 + 4200 * bump(t, 0.11, 0.07) + 700 * Math.sin(t * 90), { q: 0.75, seed: 16 }),
    net: shaped(sr, 0.32, (t) => bump(t, 0.06, 0.04) + 0.3 * bump(t, 0.17, 0.05), (t) => 1700 + 1800 * bump(t, 0.06, 0.05), { q: 0.9, seed: 17 }),
    serve: modal(sr, 0.22, [[320, 0.7, 0.03, 0.5], [760, 0.5, 0.02], [1720, 0.2, 0.012]], { a: 0.5, d: 0.008, lp: 0.4, hp: 0.93 }, 18),
    grab: modal(sr, 0.09, [[190, 0.7, 0.014], [410, 0.3, 0.008]], { a: 1, d: 0.01, lp: 0.2, hp: 0.93 }, 19),
    click: modal(sr, 0.07, [[1350, 0.6, 0.008], [2650, 0.35, 0.005]], { a: 0.35, d: 0.003, lp: 0.6, hp: 0.9 }, 20),
    hover: modal(sr, 0.04, [[1900, 0.5, 0.005]], null, 21),
    beep: modal(sr, 0.2, [[880, 1, 0.09], [1760, 0.25, 0.05]], null, 22),
    go: modal(sr, 0.5, [[1318.5, 1, 0.22], [2637, 0.25, 0.1], [1975, 0.3, 0.15]], null, 23),
    chime: modal(sr, 1.1, [[784, 0.7, 0.32], [1174.7, 0.6, 0.36], [1568, 0.45, 0.4], [2349, 0.2, 0.2]], null, 24),
    fanfare: fanfare(sr), spring: spring(sr),
    buzzer: buzzer(sr),
    cheer: crowd(sr, 2.6, 1), groan: crowd(sr, 1.4, -1),
    roll: roll(sr),
  };
}

/** Steel on a stiff spring: a low twang that wobbles, with the hinge rattling against its stop. */
function spring(sr) {
  const n = Math.floor(sr * 0.7), out = new Float32Array(n);
  let s = 53, lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, wobble = 0.6 + 0.4 * Math.cos(TAU * 15 * t);
    s = (s * 16807) % 2147483647; lp += (s / 1073741823.5 - 1 - lp) * 0.35;
    const rattle = Math.max(0, Math.cos(TAU * 15 * t)) ** 12;
    out[i] = (Math.sin(TAU * (118 * t + 0.35 * Math.sin(TAU * 15 * t))) + 0.45 * Math.sin(TAU * 271 * t) * Math.exp(-t * 9)) * wobble * Math.exp(-t * 6.5) + lp * rattle * Math.exp(-t * 8) * 0.7;
  }
  return finish(out, sr, 0.7);
}

/** A low thump, then brass climbing to a held chord. */
function fanfare(sr) {
  const dur = 1.9, n = Math.floor(sr * dur), out = new Float32Array(n);
  const notes = [[392, 0, 0.13], [523.3, 0.12, 0.13], [659.3, 0.24, 0.13], [784, 0.36, 1.5], [523.3, 0.36, 1.5], [659.3, 0.36, 1.5], [1046.5, 0.38, 1.45]];
  for (const [f, start, len] of notes) {
    let lp = 0;
    for (let i = Math.floor(start * sr); i < Math.min(n, (start + len) * sr); i++) {
      const t = i / sr - start, vib = 1 + 0.004 * Math.sin(TAU * 5.5 * t) * Math.min(1, t * 3);
      const saw = ((t * f * vib) % 1) + ((t * f * 1.004) % 1) - 1, env = Math.min(1, t / 0.015) * Math.min(1, (len - t) / 0.05) * Math.exp(-t * 1.5);
      lp += (saw - lp) * (0.08 + 0.3 * Math.exp(-t * 7)); // bright attack, mellow hold
      out[i] += lp * env * 0.4;
    }
  }
  for (let i = 0; i < sr * 0.35; i++) { const t = i / sr; out[i] += Math.sin(TAU * (52 * t + 3.2 * (1 - Math.exp(-t * 26)))) * Math.exp(-t * 11) * 0.8; }
  return finish(out, sr, 0.85);
}

function buzzer(sr) {
  const n = Math.floor(sr * 1.15), out = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr; let x = 0;
    for (const f of [233, 236.5, 311, 466]) x += ((t * f) % 1) - 0.5;
    lp += (x - lp) * 0.24;
    out[i] = lp * Math.min(1, t / 0.012) * Math.min(1, (1.15 - t) / 0.09);
  }
  return finish(out, sr, 0.7);
}

/** Many short, detuned voices over breath noise. dir > 0 rises, dir < 0 sinks. */
function crowd(sr, dur, dir) {
  const n = Math.floor(sr * dur), out = new Float32Array(n);
  let s = dir > 0 ? 77 : 99; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let v = 0; v < 26; v++) {
    const f0 = 150 + rnd() * 260, t0 = rnd() * dur * 0.3, len = dur * (0.35 + rnd() * 0.45), g = 0.4 + rnd() * 0.6, vib = 4 + rnd() * 3;
    let ph = rnd(), y1 = 0, y2 = 0;
    const form = 620 + rnd() * 500, r = 0.965, c = 2 * r * Math.cos((TAU * form) / sr);
    for (let i = Math.floor(t0 * sr); i < Math.min(n, (t0 + len) * sr); i++) {
      const t = i / sr - t0, e = Math.max(0, Math.sin((Math.PI * t) / len)) ** 0.7;
      ph += (f0 * (1 + dir * 0.22 * Math.min(1, t / 0.5) + 0.012 * Math.sin(TAU * vib * t))) / sr;
      const y = ((ph % 1) - 0.5) * 0.1 + c * y1 - r * r * y2; y2 = y1; y1 = y;
      out[i] += y * e * g * 0.12;
    }
  }
  const air = shaped(sr, dur, (t) => (t / 0.18) * Math.exp(1 - t / 0.18) * 0.3 + Math.max(0, Math.sin((Math.PI * t) / dur)) ** 1.4, () => (dir > 0 ? 1500 : 700), { q: 1.4, seed: 31 });
  for (let i = 0; i < n; i++) out[i] += air[i] * (dir > 0 ? 0.8 : 0.35);
  return finish(out, sr, 0.8);
}

function roll(sr) {
  const n = sr, out = new Float32Array(n); let s = 41, a = 0, b = 0;
  for (let i = 0; i < n; i++) { s = (s * 16807) % 2147483647; const x = s / 1073741823.5 - 1; a += (x - a) * 0.05; b += (a - b) * 0.05; out[i] = (a - b) * (0.8 + 0.2 * Math.sin((TAU * 14 * i) / sr)); }
  const f = Math.floor(sr * 0.05); // crossfade the ends so the loop is seamless
  for (let i = 0; i < f; i++) out[i] = out[i] * (i / f) + out[n - f + i] * (1 - i / f);
  return finish(out.slice(0, n - f), sr, 0.6);
}
