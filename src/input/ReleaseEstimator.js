import { Quaternion, Vector3 } from 'three';

/**
 * Turns a short history of tracked poses into a release velocity.
 *
 * Fingers open slightly after the hand has started to slow down, so the last frame
 * always under-reads the throw and is also the noisiest. The estimate is a weighted
 * mean of recent per-frame velocities centred ~30 ms before release, with spikes
 * rejected against the median, and part of the genuine peak speed restored.
 */
const CAP = 24;
const WINDOW = 0.12;

export class ReleaseEstimator {
  constructor() {
    this.s = Array.from({ length: CAP }, () => ({ t: 0, p: new Vector3(), q: new Quaternion(), ok: false }));
    this.n = 0;
  }

  reset() { this.n = 0; }

  push(t, pos, quat, ok = true) {
    const last = this.n ? this.s[(this.n - 1) % CAP] : null;
    if (last && t - last.t < 1e-4) return;
    if (last && t - last.t > 0.1) this.n = 0; // a gap in tracking starts a new history
    const e = this.s[this.n % CAP];
    e.t = t; e.p.copy(pos); e.q.copy(quat); e.ok = ok;
    this.n++;
  }

  /**
   * @param {{spike:number, deadzone:number, lag?:number, width?:number}} opt limits in the same units as the samples
   * @returns {{vel:Vector3, ang:Vector3, speed:number, used:number}}
   */
  estimate(opt) {
    const lag = opt.lag ?? 0.03; // how long before now the ball really left the hand
    const vel = new Vector3(), ang = new Vector3();
    const out = { vel, ang, speed: 0, used: 0 };
    const count = Math.min(this.n, CAP);
    if (count < 3) return out;
    const at = (i) => this.s[(this.n - 1 - i) % CAP];
    const now = at(0).t;
    const segs = [];
    for (let i = 0; i < count - 1; i++) {
      const b = at(i), a = at(i + 1);
      if (now - a.t > WINDOW + lag - 0.03) break;
      if (!a.ok || !b.ok) continue;
      const dt = b.t - a.t;
      if (dt < 1e-3) continue;
      const v = b.p.clone().sub(a.p).divideScalar(dt);
      const speed = v.length();
      if (speed > opt.spike) continue;
      const dq = b.q.clone().multiply(a.q.clone().invert());
      if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
      const half = Math.acos(Math.min(1, dq.w));
      const sin = Math.sin(half);
      const w = sin > 1e-4 ? new Vector3(dq.x, dq.y, dq.z).multiplyScalar((2 * half) / sin / dt) : new Vector3();
      segs.push({ v, w, speed, age: now - (a.t + b.t) / 2 });
    }
    if (segs.length < 2) return out;

    const sorted = segs.map((s) => s.speed).sort((x, y) => x - y);
    const median = sorted[Math.floor(sorted.length / 2)];
    const good = segs.filter((s) => s.speed <= median * 2.4 + opt.deadzone * 4);
    let sum = 0;
    for (const s of good) {
      const x = (s.age - lag) / (opt.width ?? 0.034);
      const k = Math.exp(-x * x) + 1e-4;
      vel.addScaledVector(s.v, k); ang.addScaledVector(s.w, k); sum += k;
    }
    vel.divideScalar(sum); ang.divideScalar(sum);

    let speed = vel.length();
    if (speed < opt.deadzone) { vel.set(0, 0, 0); ang.multiplyScalar(0.2); return out; }
    // Recover the peak that averaging flattened, using neighbouring pairs so one bad frame cannot set it.
    let peak = 0;
    for (let i = 0; i + 1 < good.length; i++) {
      const m = good[i].v.clone().add(good[i + 1].v).multiplyScalar(0.5);
      if (m.dot(vel) > 0.75 * m.length() * speed) peak = Math.max(peak, m.length());
    }
    if (peak > speed) { const k = 1 + 0.5 * (Math.min(peak, speed * 1.5) / speed - 1); vel.multiplyScalar(k); speed *= k; }
    out.speed = speed; out.used = good.length;
    return out;
  }
}
