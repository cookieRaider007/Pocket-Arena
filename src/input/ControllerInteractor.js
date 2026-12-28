import { Matrix4, Quaternion, Vector3 } from 'three';
import { BALL } from '../core/layout.js';
import { G } from '../physics/PhysicsWorld.js';
import { AssistedAim } from '../shooting/AssistedAim.js';
import { backspin } from './HandInteractor.js';
import { ReleaseEstimator } from './ReleaseEstimator.js';

const v = new Vector3(), m = new Matrix4(), s = new Vector3(), bq = new Quaternion();

/** Ball handling for one Touch Plus controller (or any xr-standard gamepad). */
export class ControllerInteractor {
  constructor(side, sim, colliders) {
    this.side = side; this.sim = sim; this.colliders = colliders;
    this.bit = side === 'left' ? G.HAND_L : G.HAND_R;
    this.tracked = false;
    this.origin = new Vector3(); this.dir = new Vector3(0, 0, -1); this.quat = new Quaternion(); // world
    this.hold = new Vector3(); this.local = new Vector3(); this.localTail = new Vector3();
    this.lq = new Quaternion(); this.rel = new Quaternion(); this.ballQuat = new Quaternion(); this.pos = new Vector3();
    this.buttons = []; this.prev = []; this.axes = [0, 0];
    this.ball = null; this.aiming = false; this.blend = 1; this.offset = new Vector3(); this.lost = 0;
    this.est = new ReleaseEstimator(); this.aim = new AssistedAim();
    this.onEvent = () => {};
  }

  get holding() { return !!this.ball; }
  down(i) { return !!this.buttons[i]; }
  pressed(i) { return !!this.buttons[i] && !this.prev[i]; }
  released(i) { return !this.buttons[i] && !!this.prev[i]; }

  read(frame, source, ref, dt) {
    this.source = source ?? null;
    let ok = false;
    this.prev = this.buttons;
    if (source?.gamepad && frame) {
      const pose = frame.getPose(source.targetRaySpace, ref);
      if (pose) {
        m.fromArray(pose.transform.matrix).decompose(this.origin, this.quat, s);
        this.dir.set(0, 0, -1).applyQuaternion(this.quat);
        ok = true;
      }
      const b = source.gamepad.buttons;
      this.buttons = [0, 1, 2, 3, 4, 5].map((i) => (b[i] ? b[i].value > (this.prev[i] ? 0.35 : 0.55) || (i > 1 && b[i].pressed) : false));
      const ax = source.gamepad.axes;
      this.axes[0] = dz(ax[2] ?? ax[0] ?? 0); this.axes[1] = dz(ax[3] ?? ax[1] ?? 0);
    } else { this.buttons = []; this.axes[0] = this.axes[1] = 0; }
    this.tracked = ok; this.lost = ok ? 0 : this.lost + dt;
    return ok;
  }

  pulse(strength, ms) {
    const g = this.source?.gamepad;
    try {
      const h = g?.hapticActuators?.[0];
      if (h?.pulse) h.pulse(strength, ms); else g?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength });
    } catch { /* haptics are optional */ }
  }

  update(t, dt, inverse, arenaQuatInv, o) {
    const { sim } = this, scale = sim.physics.scale, u = 1 / scale;
    if (this.ball && this.ball.holder !== this) this.#forget();
    if (!this.tracked) {
      this.colliders.update(this.side, null);
      if (this.ball) { sim.moveHeld(this.ball, this.pos, this.ballQuat); if (this.lost > 0.45) this.#let({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 'drop'); }
      return;
    }
    this.hold.copy(this.origin).addScaledVector(this.dir, BALL.radius * scale + 0.012);
    this.local.copy(this.origin).applyMatrix4(inverse);
    this.localTail.copy(this.origin).addScaledVector(this.dir, -0.05).applyMatrix4(inverse);
    this.lq.copy(arenaQuatInv).multiply(this.quat);
    this.colliders.update(this.side, 'controller', [{ a: this.local, b: this.localTail }], { teleport: false, dt });
    v.copy(this.hold).applyMatrix4(inverse);

    if (!this.ball) {
      if (o.suppressed) return;
      if (this.pressed(1) || (o.unaided && this.pressed(0))) { const b = this.#nearest(v, BALL.radius + 0.06 * u); if (b) this.#take(b, v); } else if (this.pressed(0)) {
        const b = this.#nearest(v, BALL.radius + 0.06 * u) ?? sim.slots.find((k) => k.ball && k.ball.serveT >= 1)?.ball;
        if (b) { this.#take(b, v); this.#beginAim(arenaQuatInv); }
      }
      return;
    }

    this.blend = Math.min(1, this.blend + dt / 0.09);
    const e = 1 - this.blend * this.blend * (3 - 2 * this.blend);
    this.pos.copy(v).addScaledVector(this.offset, e);
    this.ballQuat.copy(this.lq).multiply(this.rel);
    this.est.push(t, v, this.lq, true);
    sim.moveHeld(this.ball, this.pos, this.ballQuat);

    if (this.aiming) {
      const d = this.dir.clone().applyQuaternion(arenaQuatInv);
      this.aim.update(this.pos, d, o.assist, sim.physics.g);
      if (this.pressed(1)) { this.aiming = false; this.aim.end(); return; } // squeeze: back out of the shot, keep the ball
      if (this.released(0)) {
        const vel = this.aim.velocity;
        this.aiming = false;
        if (vel) { this.pulse(0.6, 45); this.#let({ ...vel }, backspin(vel, 26), 'assisted'); } else this.#let({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 'drop');
      }
      return;
    }
    if (!o.unaided && this.pressed(0)) { this.#beginAim(arenaQuatInv); return; }
    if (!this.down(1) && !(o.unaided && this.down(0))) {
      const r = this.est.estimate({ spike: 12 * u, deadzone: 0.14 * u });
      r.vel.multiplyScalar(o.sensitivity);
      if (r.vel.length() > o.limit * u) r.vel.setLength(o.limit * u);
      if (r.ang.length() > 45) r.ang.setLength(45);
      const x = backspin(r.vel, r.speed ? 8 : 0); r.ang.x += x.x; r.ang.z += x.z;
      this.#let(r.vel, r.ang, 'natural');
    }
  }

  #nearest(p, reach) {
    let best = null, d = reach;
    for (const b of this.sim.balls) {
      if (b.state === 'pool' || (b.state === 'parked' && b.serveT < 0.6)) continue;
      const k = Math.hypot(b.pos.x - p.x, b.pos.y - p.y, b.pos.z - p.z);
      if (k < d) { d = k; best = b; }
    }
    return best;
  }
  #take(b, at) {
    if (!this.sim.grab(b, this, this.bit)) return;
    this.ball = b; this.blend = 0; this.est.reset(); this.aiming = false;
    this.offset.copy(b.pos).sub(at); this.rel.copy(this.lq).invert().multiply(bq.copy(b.quat));
    this.pos.copy(b.pos); this.ballQuat.copy(b.quat);
    this.pulse(0.35, 22); this.onEvent('grab', { ball: b, side: this.side });
  }
  #beginAim(arenaQuatInv) { this.aiming = true; this.aim.begin(this.dir.clone().applyQuaternion(arenaQuatInv)); }
  #let(vel, ang, kind) { const b = this.ball; this.sim.release(b, vel, ang, kind); this.#forget(); if (kind === 'natural') this.pulse(0.25, 18); this.onEvent('release', { ball: b, side: this.side }); }
  #forget() { this.ball = null; this.aiming = false; this.aim.end(); this.est.reset(); }
  cancel() { if (this.ball) this.#let({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 'drop'); }
}
const dz = (x) => (Math.abs(x) < 0.15 ? 0 : x);
