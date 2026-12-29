import { HOOP, BALL } from '../core/layout.js';
import { HINGE } from './SpringRim.js';

/**
 * Diamond-mesh net solved with position-based dynamics.
 *
 * Rows are staggered by half a cell so each node hangs from two strands, like a real
 * laced net. Balls push nodes outwards and drag them down by friction; the net pushes
 * back with a bounded braking force that can slow a ball but never hold it.
 */
export const NET = { cols: 12, rows: 7, length: 0.066, topR: HOOP.radius - 0.0006, bottomR: 0.0152 };

const profile = (t) => NET.bottomR + (NET.topR - NET.bottomR) * (1 - t) ** 1.35;

export class NetSim {
  constructor() {
    const { cols, rows } = NET;
    const n = cols * rows;
    this.count = n;
    this.pos = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    this.rest = new Float32Array(n * 3);
    const links = [];
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      const R = profile(t);
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const a = ((c + (r % 2) * 0.5) / cols) * Math.PI * 2;
        this.rest[i * 3] = HOOP.center.x + Math.cos(a) * R;
        this.rest[i * 3 + 1] = HOOP.center.y - HOOP.tube * 0.6 - t * NET.length;
        this.rest[i * 3 + 2] = HOOP.center.z + Math.sin(a) * R;
        if (r + 1 < rows) {
          const left = r % 2 ? c : (c + cols - 1) % cols;
          const right = r % 2 ? (c + 1) % cols : c;
          links.push([i, (r + 1) * cols + left], [i, (r + 1) * cols + right]);
        }
      }
    }
    this.links = new Uint16Array(links.flat());
    this.linkCount = links.length;
    this.restLen = new Float32Array(this.linkCount);
    for (let k = 0; k < this.linkCount; k++) {
      const a = this.links[k * 2] * 3, b = this.links[k * 2 + 1] * 3;
      this.restLen[k] = Math.hypot(this.rest[a] - this.rest[b], this.rest[a + 1] - this.rest[b + 1], this.rest[a + 2] - this.rest[b + 2]);
    }
    this.reset();
  }

  reset() {
    this.pos.set(this.rest);
    this.prev.set(this.rest);
    this.energy = 0;
    this.asleep = true;
  }

  /**
   * @param {number} dt
   * @param {Array<{pos:{x,y,z}, vel:{x,y,z}, held:boolean}>} balls
   * @param {(ball, dvx:number, dvy:number, dvz:number)=>void} push velocity change applied to a ball
   * @param {number} scale arena scale
   * @param {SpringRim} [rim] carries the top row of the net
   */
  step(seconds, balls, push, scale = 1, rim = null) {
    // A net six times longer swings and brakes proportionally slower: same motion, stretched in time.
    const slow = Math.sqrt(scale), dt = seconds / slow;
    const top = HOOP.center.y + BALL.radius, bottom = HOOP.center.y - NET.length - BALL.radius * 2;
    let touching = false;
    for (const b of balls) {
      if (b.pos.y < top && b.pos.y > bottom && Math.hypot(b.pos.x - HOOP.center.x, b.pos.z - HOOP.center.z) < HOOP.radius + BALL.radius * 1.6) { touching = true; break; }
    }
    const swinging = !!rim && (rim.moving || rim.prev !== 0);
    if (touching || swinging) this.asleep = false;
    if (this.asleep) return;
    if (swinging) this.#hang(rim.angle);

    const { pos, prev, rest, links, restLen, linkCount, count } = this;
    const cols = NET.cols;
    const damp = Math.exp(-3.2 * dt);
    // Weak pull to the rest shape stands in for the stiffness of knotted cord.
    const shape = 620 * dt * dt; // (2*pi*4 Hz)^2: the net settles in about half a second
    let energy = 0;
    for (let i = cols; i < count; i++) {
      const j = i * 3;
      for (let a = 0; a < 3; a++) {
        const p = pos[j + a];
        let v = (p - prev[j + a]) * damp;
        prev[j + a] = p;
        v += (rest[j + a] - p) * shape;
        energy += v * v;
        pos[j + a] = p + v;
      }
    }

    const R = BALL.radius + 0.0009;
    if (touching) {
      for (const b of balls) {
        if (b.pos.y > top || b.pos.y < bottom) continue;
        let brake = 0, sx = 0, sz = 0, hits = 0;
        for (let i = cols; i < count; i++) {
          const j = i * 3;
          const dx = pos[j] - b.pos.x, dy = pos[j + 1] - b.pos.y, dz = pos[j + 2] - b.pos.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= R * R || d2 < 1e-12) continue;
          const d = Math.sqrt(d2), pen = R - d;
          pos[j] += (dx / d) * pen; pos[j + 1] += (dy / d) * pen; pos[j + 2] += (dz / d) * pen;
          // Cord grips the leather and is carried along with it.
          const grip = 0.35;
          pos[j] += b.vel.x * seconds * grip; pos[j + 1] += b.vel.y * seconds * grip; pos[j + 2] += b.vel.z * seconds * grip;
          brake += pen; sx -= dx / d; sz -= dz / d; hits++;
        }
        if (hits && !b.held) {
          const vy = b.vel.y;
          // Drag proportional to speed, vanishing as the ball slows, so nothing can be trapped.
          const floorSpeed = 0.28 / slow;
          const k = Math.min(0.9, hits * 1.15 * dt);
          const dvy = vy < -floorSpeed ? (-floorSpeed - vy) * k : 0;
          const lateral = Math.min(1, hits * 1.6 * dt);
          push(b, -b.vel.x * lateral + (sx / hits) * 0.6 * dt / slow, dvy, -b.vel.z * lateral + (sz / hits) * 0.6 * dt / slow);
        }
      }
    }

    for (let it = 0; it < 3; it++) {
      for (let k = 0; k < linkCount; k++) {
        const ia = links[k * 2], a = ia * 3, b = links[k * 2 + 1] * 3;
        const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-9;
        const L = restLen[k];
        // Cord resists stretch firmly and compression barely.
        const max = L * 1.06, min = L * 0.55;
        let e = 0;
        if (d > max) e = (d - max) / d; else if (d < min) e = ((d - min) / d) * 0.4;
        if (!e) continue;
        if (ia < cols) { pos[b] -= dx * e; pos[b + 1] -= dy * e; pos[b + 2] -= dz * e; } else {
          const h = e * 0.5;
          pos[a] += dx * h; pos[a + 1] += dy * h; pos[a + 2] += dz * h;
          pos[b] -= dx * h; pos[b + 1] -= dy * h; pos[b + 2] -= dz * h;
        }
      }
    }
    this.energy = energy;
    if (!touching && !swinging && energy < 1e-11) {
      let off = 0;
      for (let i = cols * 3; i < count * 3; i++) off = Math.max(off, Math.abs(pos[i] - rest[i]));
      if (off < 2e-4) this.asleep = true;
    }
  }

  /** Tip the top row with the ring. */
  #hang(angle) {
    const { pos, prev, rest } = this, s = Math.sin(angle), c = Math.cos(angle);
    for (let j = 0; j < NET.cols * 3; j += 3) {
      const y = rest[j + 1] - HINGE.y, z = rest[j + 2] - HINGE.z;
      prev[j + 1] = pos[j + 1] = HINGE.y + y * c - z * s; prev[j + 2] = pos[j + 2] = HINGE.z + y * s + z * c;
    }
  }

  /** Longest strand relative to its rest length, for tests and diagnostics. */
  maxStretch() {
    let m = 0;
    for (let k = 0; k < this.linkCount; k++) {
      const a = this.links[k * 2] * 3, b = this.links[k * 2 + 1] * 3;
      m = Math.max(m, Math.hypot(this.pos[a] - this.pos[b], this.pos[a + 1] - this.pos[b + 1], this.pos[a + 2] - this.pos[b + 2]) / this.restLen[k]);
    }
    return m;
  }

  /** Largest displacement of any node from rest, in metres. */
  maxDisplacement() {
    let m = 0;
    for (let i = 0; i < this.count; i++) {
      const j = i * 3;
      m = Math.max(m, Math.hypot(this.pos[j] - this.rest[j], this.pos[j + 1] - this.rest[j + 1], this.pos[j + 2] - this.rest[j + 2]));
    }
    return m;
  }
}
