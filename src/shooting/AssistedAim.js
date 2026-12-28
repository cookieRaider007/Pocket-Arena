import { Vector3 } from 'three';
import { BALL, HOOP } from '../core/layout.js';
import { shotVelocity } from '../physics/ballistics.js';

/**
 * Aim by pointing: turning the hand steers the shot, tilting it up or down changes the
 * distance. Tilt is measured from how the hand was held when it took the ball. For hands,
 * so is turning: a pinching hand rarely points where its owner is looking, so the grip
 * itself counts as "at the hoop". Controllers point precisely and steer absolutely.
 * `assist` (0..1) bends near misses towards the hoop; 0 gives exactly what you aimed.
 */
export class AssistedAim {
  constructor() { this.active = false; this.pitch0 = 0; this.velocity = null; this.onTarget = false; this.target = new Vector3(); }

  begin(dir, { relative = false } = {}) {
    this.active = true; this.velocity = null; this.relative = relative;
    this.pitch0 = pitchOf(dir); this.yaw0 = yawOf(dir);
  }
  end() { this.active = false; this.velocity = null; }

  update(ballPos, pointing, assist, g) {
    const h = HOOP.center;
    let dir = pointing;
    if (this.relative) {
      const yaw = yawOf({ x: h.x - ballPos.x, z: h.z - ballPos.z }) + yawOf(pointing) - this.yaw0, c = Math.hypot(pointing.x, pointing.z);
      dir = { x: Math.sin(yaw) * c, y: pointing.y, z: Math.cos(yaw) * c };
    }
    const flat = Math.hypot(dir.x, dir.z);
    const d0 = Math.hypot(h.x - ballPos.x, h.z - ballPos.z);
    const facing = flat > 1e-4 ? ((h.x - ballPos.x) * dir.x + (h.z - ballPos.z) * dir.z) / (flat * (d0 || 1)) : -1;
    if (facing < 0.35 || d0 < BALL.radius) { this.velocity = null; this.onTarget = false; return null; } // pointing away cancels the shot
    const dist = d0 * Math.min(1.8, Math.max(0.3, 1 + (pitchOf(dir) - this.pitch0) * 1.5));
    const t = this.target.set(ballPos.x + (dir.x / flat) * dist, h.y, ballPos.z + (dir.z / flat) * dist);
    const miss = Math.hypot(t.x - h.x, t.z - h.z);
    const pull = assist * Math.exp(-((miss / (0.05 + 0.13 * assist)) ** 2));
    t.x += (h.x - t.x) * pull; t.z += (h.z - t.z) * pull;
    this.onTarget = Math.hypot(t.x - h.x, t.z - h.z) < HOOP.inner - BALL.radius + 0.0035;
    this.velocity = shotVelocity(ballPos, t, g);
    return this.velocity;
  }
}
const pitchOf = (d) => Math.atan2(d.y, Math.hypot(d.x, d.z));
const yawOf = (d) => Math.atan2(d.x, d.z);
