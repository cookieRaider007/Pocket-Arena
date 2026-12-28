import { Vector3 } from 'three';
import { HOOP } from '../core/layout.js';
import { shotVelocity } from '../physics/ballistics.js';

const d = new Vector3();

/**
 * Decides when a ball resting on an open palm is shot.
 *
 * A real ball is not let go: it leaves when the hand that was pushing it slows down. So this
 * follows the speed of the hand, waits for a push towards the hoop to peak, and reports the
 * moment the hand starts to brake. Lifting, carrying and turning the ball do not qualify.
 */
export class PalmShot {
  constructor() { this.v = new Vector3(); this.prev = new Vector3(); this.peakV = new Vector3(); this.reset(); }

  reset() { this.n = 0; this.peak = 0; this.peakT = 0; this.v.set(0, 0, 0); }

  /**
   * @param {number} t seconds
   * @param {Vector3} pos ball centre, arena-local
   * @param {Vector3} palm unit vector out of the palm, arena-local
   * @param {{g:number, scale:number, sensitivity:number}} o
   * @returns {{lag:number}|null} set on the frame the ball should leave
   */
  update(t, dt, pos, palm, o) {
    if (this.n++) { d.subVectors(pos, this.prev).divideScalar(Math.max(dt, 1e-3)); this.v.lerp(d, 0.6); }
    this.prev.copy(pos);
    if (this.n < 4) return null;
    const speed = this.v.length();
    if (speed > this.peak) { this.peak = speed; this.peakT = t; this.peakV.copy(this.v); }
    if (t - this.peakT > 0.2) { this.peak = speed; this.peakT = t; this.peakV.copy(this.v); return null; }
    if (speed > this.peak * 0.82) return null;
    const ok = this.#isShot(pos, palm, o), lag = t - this.peakT;
    this.peak = speed; this.peakT = t; this.peakV.copy(this.v);
    return ok ? { lag: lag + 0.022 } : null; // the smoothed speed peaks a little after the hand does
  }

  #isShot(pos, palm, { g, scale, sensitivity }) {
    const p = this.peakV, s = this.peak, h = HOOP.center;
    if (s * scale < 0.6) return false;
    const need = shotVelocity(pos, h, g);
    if (need && s * sensitivity < 0.55 * Math.hypot(need.x, need.y, need.z)) return false; // a lift, not a shot
    if (p.dot(palm) < 0.15 * s) return false; // a palm can only push away from itself
    const x = h.x - pos.x, z = h.z - pos.z, away = Math.hypot(x, z) || 1, across = Math.hypot(p.x, p.z);
    if (across < 0.12 * s) return false; // straight up or down
    return p.x * x + p.z * z > 0.5 * away * across && p.y > -0.35 * s;
  }
}

/** Bend a real throw towards the perfect one. 0 leaves it alone, 1 always finds the hoop. */
export function helpShot(vel, from, assist, g) {
  const best = shotVelocity(from, HOOP.center, g);
  if (!best || !assist) return vel;
  const off = Math.hypot(vel.x - best.x, vel.y - best.y, vel.z - best.z) / Math.hypot(best.x, best.y, best.z);
  const k = assist >= 1 ? 1 : assist * Math.exp(-((off / (0.35 + 0.6 * assist)) ** 2));
  return vel.set(vel.x + (best.x - vel.x) * k, vel.y + (best.y - vel.y) * k, vel.z + (best.z - vel.z) * k);
}
