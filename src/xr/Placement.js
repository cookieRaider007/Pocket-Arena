import { Quaternion, Vector3 } from 'three';
import { ARENA, HOOP, realness } from '../core/layout.js';

const UP = new Vector3(0, 1, 0), a = new Vector3(), b = new Vector3();
const FAR = 3; // metres from the player
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

/**
 * Where the arena sits in the room. One hand moves and turns it, two hands also resize it.
 * It only responds while placement mode is on, so it cannot be knocked out of place in play.
 */
export class Placement {
  /** True when only the hoop is there: by choice, or because the court would not fit the room. */
  get loose() { return this.hoopOnly || this.target.scale > ARENA.courtScale + 1e-6; }

  /** Centre of the ring in the room. */
  ring(out = new Vector3()) { return out.set(0, HOOP.center.y, HOOP.center.z).multiplyScalar(this.target.scale).applyAxisAngle(UP, this.target.yaw).add(this.target.position); }
  #ringTo(p) { this.target.position.add(b.copy(p).sub(this.ring(a))); }

  constructor(root, saved) {
    this.root = root; this.saved = saved;
    this.position = new Vector3(0, 0, 0); this.yaw = 0; this.scale = clamp(saved.scale || 1, ARENA.minScale, ARENA.maxScale);
    this.target = { position: new Vector3(), yaw: 0, scale: this.scale };
    this.grabs = new Map(); this.active = false; this.snapped = false; this.touch = null;
    this.hoopOnly = false; // then nothing rests on a table, and the ring is what stays put when resizing
    this.planes = []; // world heights of detected horizontal surfaces: { y, minX, maxX, minZ, maxZ }
    this.apply(true);
  }

  /** Put the arena in front of the player at a seated, reachable distance. */
  recenter(head, forward, { useSaved = true } = {}) {
    const f = new Vector3().copy(forward).setY(0);
    if (f.lengthSq() < 1e-4) f.set(0, 0, -1);
    f.normalize();
    const { ringDistance, ringHeight } = this.saved, real = realness(this.target.scale);
    const d = clamp(useSaved ? this.saved.distance : 0.68 + 0.225 * Math.max(0, this.target.scale - 1), 0.35, FAR);
    const t = this.target;
    t.yaw = Math.atan2(-f.x, -f.z) + (useSaved ? this.saved.yaw : 0);
    if (this.loose) {
      // Seated: a mini hoop just below eye level, a real one a little above it and further away.
      const p = new Vector3().copy(head).addScaledVector(f, useSaved && ringDistance !== null ? ringDistance : 0.78 + 0.75 * real);
      p.y = useSaved && ringHeight !== null ? ringHeight : head.y - 0.19 + 0.44 * real;
      this.#ringTo(p); this.apply(true);
      return;
    }
    t.position.copy(head).addScaledVector(f, d);
    t.position.y = useSaved && this.saved.height !== null ? this.saved.height : clamp(head.y - 0.46, 0.2, 1.3);
    const plane = this.surfaceBelow(t.position, 0.3);
    if (plane) t.position.y = plane.y;
    this.apply(true);
  }

  begin() { this.active = true; this.grabs.clear(); }
  end(head, forward) {
    this.active = false; this.grabs.clear(); this.touch = null;
    this.apply(true); this.remember(head, forward);
  }

  /** Save the pose relative to the player, because floor coordinates change between sessions. */
  remember(head, forward) {
    if (this.loose) {
      const r = this.ring(new Vector3());
      this.saved.ringHeight = r.y; this.saved.ringDistance = clamp(r.sub(head).setY(0).length(), 0.35, FAR);
    } else this.saved.distance = clamp(a.subVectors(this.position, head).setY(0).length(), 0.35, FAR);
    const facing = Math.atan2(-forward.x, -forward.z);
    this.saved.yaw = clamp(wrap(this.yaw - facing), -0.7, 0.7);
    if (!this.loose) this.saved.height = this.position.y;
    this.saved.scale = this.scale;
  }

  grab(id, pos, yaw) { this.grabs.set(id, { pos: pos.clone(), yaw, yaw0: yaw }); this.#rebase(); }
  drop(id) { if (this.grabs.delete(id)) this.#rebase(); }
  move(id, pos, yaw) { const g = this.grabs.get(id); if (g) { g.pos.copy(pos); g.yaw = yaw; } }

  #rebase() {
    const t = this.target, g = [...this.grabs.values()];
    this.base = { position: t.position.clone(), yaw: t.yaw, scale: t.scale };
    for (const k of g) { k.start = k.pos.clone(); k.yaw0 = k.yaw; }
  }

  nudge({ height = 0, distance = 0, side = 0, yaw = 0, scale = 0 }, head) {
    const t = this.target, ring = this.ring();
    t.position.y += height;
    if (head && (distance || side)) {
      a.subVectors(this.loose ? ring : t.position, head).setY(0).normalize();
      t.position.addScaledVector(a, distance).addScaledVector(b.crossVectors(a, UP), side);
    }
    const loose = this.loose, fixed = this.ring();
    t.yaw += yaw; t.scale = clamp(t.scale + scale, ARENA.minScale, ARENA.maxScale);
    if (loose || this.loose) { // turn and grow around the ring
      fixed.y = clamp(fixed.y, 0.2, 3);
      this.#ringTo(fixed);
    } else t.position.y = clamp(t.position.y, -0.2, 2);
    if (this.grabs.size) this.#rebase();
  }

  /**
   * Change the size without going into the menu for moving things. A growing court keeps its front
   * edge where it was and stays on its table; a growing hoop backs away and rises a little.
   */
  resize(scale, head) {
    const t = this.target, cap = ARENA.courtScale, to = clamp(scale, ARENA.minScale, ARENA.maxScale);
    const step = (k) => {
      const by = k - t.scale;
      if (!by) return;
      if (this.hoopOnly || Math.max(t.scale, k) > cap + 1e-6) {
        const p = this.ring(), more = realness(k) - realness(t.scale);
        a.subVectors(p, head).setY(0).normalize();
        p.addScaledVector(a, 0.75 * more); p.y += (this.hoopOnly ? 0.44 : 0.15) * more;
        t.scale = k; this.#ringTo(p);
      } else {
        t.position.addScaledVector(a.subVectors(t.position, head).setY(0).normalize(), 0.225 * by);
        t.scale = k;
      }
    };
    if ((t.scale - cap) * (to - cap) < 0) step(cap);
    step(to);
    if (this.grabs.size) this.#rebase();
    this.apply(true);
  }

  surfaceBelow(p, reach) {
    let best = null;
    if (this.loose) return best;
    for (const s of this.planes) {
      if (p.x < s.minX - 0.1 || p.x > s.maxX + 0.1 || p.z < s.minZ - 0.1 || p.z > s.maxZ + 0.1) continue;
      const d = Math.abs(p.y - s.y);
      if (d < reach && (!best || d < Math.abs(p.y - best.y))) best = s;
    }
    return best;
  }

  /** Height of the highest detected table under a ball of radius `r` at `p`, or null. The floor does not count. */
  tableUnder(p, r, headY) {
    let top = null;
    for (const s of this.planes) {
      if (s.y < 0.35 || s.y > headY - 0.1 || p.x < s.minX - r || p.x > s.maxX + r || p.z < s.minZ - r || p.z > s.maxZ + r) continue;
      if (top === null || s.y > top) top = s.y;
    }
    return top;
  }

  /** Real-world height calibration: rest a fingertip on the table and hold still. */
  startTouch() { this.touch = { still: 0, last: new Vector3(), wait: 0.8 }; }
  updateTouch(tip, dt) {
    const c = this.touch;
    if (!c) return false;
    c.wait -= dt;
    if (!tip) { c.still = 0; return false; }
    if (tip.distanceTo(c.last) > 0.006) { c.still = 0; c.last.copy(tip); } else c.still += dt;
    if (c.wait > 0 || c.still < 0.9) return false;
    this.target.position.set(tip.x, tip.y - 0.008, tip.z);
    this.touch = null;
    if (this.grabs.size) this.#rebase();
    return true;
  }

  update(dt) {
    if (!this.active) return;
    const t = this.target, g = [...this.grabs.values()], B = this.base;
    this.snapped = false;
    if (g.length === 1) {
      const k = g[0];
      let turn = wrap(k.yaw - k.yaw0);
      turn = Math.sign(turn) * Math.max(0, Math.abs(turn) - 0.1); // a little slack so moving does not also twist
      t.yaw = B.yaw + turn;
      a.subVectors(B.position, k.start).applyAxisAngle(UP, turn);
      t.position.copy(k.pos).add(a);
    } else if (g.length >= 2) {
      const [p, q] = g;
      a.subVectors(q.start, p.start); b.subVectors(q.pos, p.pos);
      const l0 = Math.max(0.04, a.length()), ratio = Math.max(0.04, b.length()) / l0;
      t.scale = clamp(B.scale * ratio, ARENA.minScale, ARENA.maxScale);
      const turn = wrap(Math.atan2(-b.z, b.x) - Math.atan2(-a.z, a.x));
      t.yaw = B.yaw + turn;
      const m0 = p.start.clone().add(q.start).multiplyScalar(0.5), m1 = p.pos.clone().add(q.pos).multiplyScalar(0.5);
      a.subVectors(B.position, m0).applyAxisAngle(UP, turn).multiplyScalar(t.scale / B.scale);
      t.position.copy(m1).add(a);
    }
    if (g.length) {
      const s = this.surfaceBelow(t.position, 0.035);
      if (s) { t.position.y = s.y; this.snapped = true; }
    }
    this.apply(false, dt);
  }

  apply(now, dt = 0) {
    const k = now ? 1 : 1 - Math.exp(-dt * 22), t = this.target;
    this.position.lerp(t.position, k);
    this.yaw += wrap(t.yaw - this.yaw) * k;
    this.scale += (t.scale - this.scale) * k;
    this.root.position.copy(this.position);
    this.root.quaternion.setFromAxisAngle(UP, this.yaw);
    this.root.scale.setScalar(this.scale);
    this.root.updateMatrixWorld(true);
  }

  /** Follow a spatial anchor, which corrects for tracking drift. */
  follow(position, quaternion) {
    if (this.active) return;
    this.target.position.copy(position); this.target.yaw = yawOf(quaternion);
    if (this.position.distanceToSquared(position) > 1e-8 || Math.abs(wrap(this.yaw - this.target.yaw)) > 1e-3) this.apply(true);
  }
}

const e = new Vector3();
export function yawOf(q) { e.set(0, 0, 1).applyQuaternion(q instanceof Quaternion ? q : new Quaternion(q.x, q.y, q.z, q.w)); return Math.atan2(e.x, e.z); }
