import { Quaternion, Vector3 } from 'three';
import { BALL } from '../core/layout.js';
import { G } from './PhysicsWorld.js';
import { BONES } from '../input/HandModel.js';

const UP = new Vector3(0, 1, 0);
const d = new Vector3();
/** Speed in m/s that knocks a ball off its cradle. Quick reaches stay below it. */
const KNOCK = 2;

/**
 * Kinematic capsules for fingertips, fingers and palms, plus one for each controller.
 * They are interpolated across the physics substeps, so contacts see the true speed of
 * the hand instead of a series of teleports.
 */
export class HandColliders {
  constructor(sim) {
    this.sim = sim;
    this.enabled = true;
    this.hands = {};
    for (const [side, bit] of [['left', G.HAND_L], ['right', G.HAND_R]]) {
      const make = (radius) => ({
        ...sim.physics.createHandCapsule(0.01, radius, bit),
        radius, a: new Vector3(), b: new Vector3(),
        p0: new Vector3(), p1: new Vector3(), q0: new Quaternion(), q1: new Quaternion(), half: 0.01, p: new Vector3(), q: new Quaternion(),
      });
      this.hands[side] = { bit, bones: BONES.map((b) => make(b[2])), stick: make(0.02), mode: null, live: false, speed: 0, scale: 0 };
    }
    sim.handBodies = this;
  }

  /** Called once per frame with points in arena-local space. */
  update(side, mode, segments = null, { teleport = false, dt = 1 / 72 } = {}) {
    const h = this.hands[side];
    const scale = this.sim.physics.scale;
    const parts = mode === 'hand' ? h.bones : [h.stick];
    if (h.mode !== mode) { this.#disable(h); h.mode = mode; }
    if (!mode || !this.enabled) { this.#disable(h); return; }

    // Only simulate the hand while it is near a loose ball.
    const near = (h.live ? 0.2 : 0.16) / scale;
    const ref = segments[0].a;
    let wanted = false;
    for (const b of this.sim.balls) {
      if (b.state !== 'live' && b.state !== 'parked') continue;
      if (Math.hypot(b.pos.x - ref.x, b.pos.y - ref.y, b.pos.z - ref.z) < near) { wanted = true; break; }
    }
    if (!wanted) { this.#disable(h); return; }
    const snap = teleport || !h.live || h.scale !== scale;
    for (let i = 0; i < parts.length; i++) {
      const c = parts[i], s = segments[i];
      const wasA = snap ? s.a : c.a;
      c.speed = snap ? 0 : (wasA.distanceTo(s.a) / Math.max(dt, 1e-3)) * scale;
      c.a.copy(s.a); c.b.copy(s.b);
      d.subVectors(s.b, s.a);
      const len = d.length();
      const half = Math.max(0.0005, len / 2);
      c.p0.copy(c.p1); c.q0.copy(c.q1);
      c.p1.copy(s.a).addScaledVector(d, 0.5);
      if (len > 1e-6) c.q1.setFromUnitVectors(UP, d.divideScalar(len));
      if (snap) {
        c.half = half;
        c.collider.setHalfHeight(half); c.collider.setRadius(c.radius / scale);
        c.p0.copy(c.p1); c.q0.copy(c.q1);
        c.body.setTranslation(c.p1, false); c.body.setRotation(c.q1, false);
        c.body.setEnabled(true);
      }
    }
    h.scale = scale; h.live = true;
    this.#knockParked(h, parts, scale);
  }

  #disable(h) {
    if (!h.live) return;
    for (const c of h.bones) c.body.setEnabled(false);
    h.stick.body.setEnabled(false);
    h.live = false;
  }

  /** Balls waiting on a cradle are held in place; a slap sets them free. One floating by the player only ever leaves in a hand. */
  #knockParked(h, parts, scale) {
    for (const b of this.sim.balls) {
      if (b.state !== 'parked' || b.serveT < 1 || b.slot?.bob) continue;
      for (const c of parts) {
        if (c.speed < KNOCK) continue;
        if (segDistance(b.pos, c.a, c.b) < BALL.radius + c.radius / scale + 0.002) { this.sim.wake(b); break; }
      }
    }
  }

  substep(f) {
    for (const h of Object.values(this.hands)) {
      if (!h.live) continue;
      const parts = h.mode === 'hand' ? h.bones : [h.stick];
      for (const c of parts) {
        c.p.lerpVectors(c.p0, c.p1, f);
        c.q.slerpQuaternions(c.q0, c.q1, f);
        c.body.setNextKinematicTranslation(c.p);
        c.body.setNextKinematicRotation(c.q);
      }
    }
  }

  /** Distance from a point to the nearest hand surface. */
  distance(p) {
    let m = 1;
    const scale = this.sim.physics.scale;
    for (const h of Object.values(this.hands)) {
      if (!h.live) continue;
      for (const c of h.mode === 'hand' ? h.bones : [h.stick]) m = Math.min(m, segDistance(p, c.a, c.b) - c.radius / scale);
    }
    return m;
  }
}

export function segDistance(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 1e-12 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - a.x - abx * t, p.y - a.y - aby * t, p.z - a.z - abz * t);
}
