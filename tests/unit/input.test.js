import { describe, it, expect } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { ReleaseEstimator } from '../../src/input/ReleaseEstimator.js';
import { MenuGesture } from '../../src/input/MenuGesture.js';
import { flickLaunch } from '../../src/shooting/FingerFlick.js';
import { Store, DEFAULTS } from '../../src/core/Store.js';
import { synthesise } from '../../src/audio/synth.js';
import { Placement } from '../../src/xr/Placement.js';
import { Object3D } from 'three';

const OPT = { spike: 9, deadzone: 0.14 };
const feed = (fn, n = 20, hz = 72) => { const e = new ReleaseEstimator(); for (let i = 0; i < n; i++) e.push(i / hz, fn(i / hz, i), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (i / hz) * 6)); return e.estimate(OPT); };

describe('release velocity', () => {
  it('recovers a steady swing and its spin', () => { const r = feed((t) => new Vector3(0, t * 1.2, -t * 1.6)); expect(r.vel.length()).toBeCloseTo(2, 2); expect(r.ang.x).toBeCloseTo(6, 1); });
  it('ignores a one-frame tracking spike', () => { const r = feed((t, i) => new Vector3(i === 16 ? 0.09 : 0, 0, -t * 1.5)); expect(Math.abs(r.vel.x)).toBeLessThan(0.35); expect(r.vel.z).toBeCloseTo(-1.5, 0); });
  it('does not depend only on the last frame', () => { const r = feed((t) => new Vector3(0, 0, -Math.min(t, 18 / 72) * 2)); expect(-r.vel.z).toBeGreaterThan(1.4); });
  it('tolerates millimetre jitter', () => { const r = feed((t, i) => new Vector3(Math.sin(i * 12.9) * 0.001, Math.cos(i * 7.7) * 0.001, -t * 2)); expect(r.vel.distanceTo(new Vector3(0, 0, -2))).toBeLessThan(0.2); });
  it('sets a still ball down without a push', () => { const r = feed((t, i) => new Vector3(Math.sin(i * 5) * 0.0005, 0, 0)); expect(r.vel.length()).toBe(0); });
});

describe('menu gesture', () => {
  const play = (apertures, over = {}) => { const g = new MenuGesture(); let n = 0; const all = [...Array(20).fill(0.06), ...apertures]; all.forEach((a, i) => { if (g.update(i / 72, 1 / 72, { tracked: true, palmFacing: true, busy: false, aperture: a, ...over })) n++; }); return n; };
  const tap = [...Array(6).fill(0.008), ...Array(6).fill(0.06)];
  it('needs two taps', () => { expect(play(tap)).toBe(0); expect(play([...tap, ...tap])).toBe(1); });
  it('is ignored while holding, turned away, or too slow', () => { expect(play([...tap, ...tap], { busy: true })).toBe(0); expect(play([...tap, ...tap], { palmFacing: false })).toBe(0); expect(play([...tap, ...Array(50).fill(0.06), ...tap])).toBe(0); });
  it('ignores long pinches, and cools down', () => { const long = [...Array(30).fill(0.008), ...Array(5).fill(0.06)]; expect(play([...long, ...long])).toBe(0); expect(play([...tap, ...tap, ...tap, ...tap])).toBe(1); });
});

describe('finger flick', () => {
  const ball = { x: 0, y: 0.13, z: 0.195 }, o = { g: 7.5, scale: 1, assist: 0, sensitivity: 1 };
  const speed = (r) => Math.hypot(r.vel.x, r.vel.y, r.vel.z);
  it('stronger flicks go faster', () => { const f = (v) => speed(flickLaunch(ball, { x: 0, y: 0.13, z: 0.215 }, { x: 0, y: 0, z: -v }, o)); expect(f(0.6)).toBeLessThan(f(1.2)); expect(f(1.2)).toBeLessThan(f(2.4)); });
  it('contact point changes the loft and direction', () => { const lo = flickLaunch(ball, { x: 0, y: 0.12, z: 0.21 }, { x: 0, y: 0, z: -1.3 }, o), hi = flickLaunch(ball, { x: 0, y: 0.14, z: 0.21 }, { x: 0, y: 0, z: -1.3 }, o); expect(lo.loft).toBeGreaterThan(hi.loft); expect(flickLaunch(ball, { x: 0.01, y: 0.13, z: 0.21 }, { x: 0, y: 0, z: -1.3 }, o).vel.x).toBeLessThan(-0.05); });
});

describe('saved data', () => {
  const mem = (v) => { let s = v; return { getItem: () => s, setItem: (_, x) => { s = x; }, get value() { return s; } }; };
  it('round-trips and survives garbage', () => { const m = mem('{nope'); const a = new Store(m); expect(a.settings).toEqual(DEFAULTS.settings); a.stats.made = 12; a.save(true); expect(new Store(m).stats.made).toBe(12); });
  it('fills in settings added by later versions', () => { const a = new Store(mem('{"schema":1,"settings":{"assist":0.2},"stats":{"made":9}}')); expect(a.settings.assist).toBe(0.2); expect(a.settings.gravity).toBe(DEFAULTS.settings.gravity); expect(a.stats.made).toBe(9); });
  it('works when storage is blocked', () => { const a = new Store({ getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } }); a.save(true); expect(a.settings.mode).toBe('natural'); });
});

it('placement snaps to a detected surface and respects size limits', () => {
  const p = new Placement(new Object3D(), structuredClone(DEFAULTS.placement));
  p.planes = [{ y: 0.74, minX: -1, maxX: 1, minZ: -1.5, maxZ: 0 }];
  p.recenter(new Vector3(0, 1.2, 0), new Vector3(0, 0, -1)); expect(p.position.y).toBe(0.74);
  p.begin(); p.nudge({ scale: 50 }); for (let i = 0; i < 99; i++) p.update(0.02); expect(p.scale).toBeCloseTo(2.2, 3);
});

it('every synthesised sound is finite, audible and not clipped', () => {
  const t = performance.now(), s = synthesise(48000);
  for (const [k, d] of Object.entries(s)) { let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); expect(m, k).toBeGreaterThan(0.3); expect(m, k).toBeLessThanOrEqual(1); }
  console.log('synth ms', (performance.now() - t).toFixed(0));
});
