import { Quaternion, Vector3 } from 'three';
import { BALL, realness } from '../core/layout.js';
import { G } from '../physics/PhysicsWorld.js';
import { BALL_FILTER } from '../physics/PhysicsWorld.js';
import { segDistance } from '../physics/HandColliders.js';
import { AssistedAim } from '../shooting/AssistedAim.js';
import { flickLaunch } from '../shooting/FingerFlick.js';
import { PalmShot, helpShot } from '../shooting/PalmShot.js';
import { ReleaseEstimator } from './ReleaseEstimator.js';
import { BONES, J } from './HandModel.js';

const v = new Vector3(), w = new Vector3(), c = new Vector3();
const n = new Vector3();
const q = new Quaternion(), w4 = new Quaternion();
const PALM = { gap: 0.014, forward: 0.018, touch: 0.045 }; // metres from the bones to the skin, from mid-palm towards the fingers, and how near counts as touching

/** Ball handling for one tracked hand. Distances in this file are real metres divided by `u`. */
export class HandInteractor {
  constructor(hand, sim, colliders) {
    this.hand = hand; this.sim = sim; this.colliders = colliders;
    this.bit = hand.side === 'left' ? G.HAND_L : G.HAND_R;
    this.ball = null;
    this.est = new ReleaseEstimator();
    this.aim = new AssistedAim();
    this.minAperture = 1; this.prevAperture = 1; this.openRate = 0;
    this.heldFor = 0; this.cool = 0; this.wasPinched = false;
    this.pos = new Vector3(); this.quat = new Quaternion(); this.rel = new Quaternion();
    this.blend = 1; this.offset = new Vector3(); this.grip = new Vector3(); this.aimAt = null;
    this.tipPrev = new Vector3(); this.tipVel = new Vector3(); this.tipOk = false;
    this.segments = BONES.map(() => ({ a: null, b: null }));
    this.palmed = false; this.palmShot = new PalmShot(); this.upFor = 0; this.downFor = 0; this.takeTime = 0.09;
    this.onEvent = () => {};
  }

  get holding() { return !!this.ball; }

  /**
   * @param {{mode, assist, flickAssist, sensitivity, limit, gripEase, hold, summon, suppressed}} o
   */
  update(t, dt, arenaQuatInv, o) {
    const { hand, sim } = this;
    const scale = sim.physics.scale, u = 1 / scale;
    this.cool = Math.max(0, this.cool - dt);
    if (this.ball && this.ball.holder !== this) this.#forget(); // taken by the other hand or recycled

    if (!hand.tracked) {
      this.colliders.update(hand.side, null);
      this.tipOk = false; this.wasPinched = false;
      if (this.ball) {
        // Hold still through a short dropout, then set the ball down rather than throw it.
        sim.moveHeld(this.ball, this.pos, this.quat);
        if (hand.lost > (this.palmed ? 1.2 : 0.45)) this.#drop(); // a big ball often hides the hand from the cameras
      }
      return;
    }
    const L = hand.local;
    for (let i = 0; i < BONES.length; i++) { this.segments[i].a = L[BONES[i][0]]; this.segments[i].b = L[BONES[i][1]]; }
    this.colliders.update(hand.side, 'hand', this.segments, { teleport: hand.jumped || hand.stable < 0.05, dt });

    this.openRate += ((hand.aperture - this.prevAperture) / Math.max(dt, 1e-3) - this.openRate) * 0.5;
    this.prevAperture = hand.aperture;
    const pinched = this.wasPinched ? hand.aperture < 0.032 : hand.aperture < 0.022;
    const pinchStart = pinched && !this.wasPinched;
    this.wasPinched = pinched;
    this.#trackTip(dt);

    if (this.ball) {
      if (this.palmed) this.#holdPalm(t, dt, u, arenaQuatInv, o); else this.#hold(t, dt, u, arenaQuatInv, o);
    } else if (this.cool <= 0 && hand.stable > 0.06 && !o.suppressed) {
      if (o.mode === 'flick' && this.#flick(dt, u, o)) return;
      if (o.hold === 'palm' && this.#summon(t, dt, u, arenaQuatInv, o)) return;
      this.#tryGrab(t, u, pinchStart, arenaQuatInv, o);
    } else this.upFor = 0;
  }

  /** Palm hold: turn an open, empty palm upwards and a ready ball comes to it. */
  #summon(t, dt, u, arenaQuatInv, o) {
    const { hand } = this;
    const speed = hand.world[J.middleMCP].distanceTo(hand.prevWorld[J.middleMCP]) / Math.max(dt, 1e-3);
    this.upFor = o.summon && hand.palmNormal.y > 0.75 && this.#openness() > 1.1 && speed < 0.4 ? this.upFor + dt : 0;
    if (this.upFor < 0.3) return false;
    const b = this.sim.slots.find((s) => s.ball && s.ball.serveT >= 1)?.ball;
    if (!b) return false;
    this.upFor = 0;
    this.#take(b, t, u, arenaQuatInv, o, 0.24);
    return true;
  }

  /** Middle fingertip to mid-palm, in palm lengths: about 1.4 for a flat hand, under 1 for a fist. */
  #openness() {
    const { world, palm } = this.hand;
    return world[J.middleTip].distanceTo(palm) / Math.max(0.05, world[J.middleMCP].distanceTo(world[J.wrist]));
  }

  #trackTip(dt) {
    const tip = this.hand.local[J.indexTip];
    if (this.tipOk && !this.hand.jumped) {
      v.subVectors(tip, this.tipPrev).divideScalar(Math.max(dt, 1e-3));
      this.tipVel.lerp(v, 0.65);
      this.tipFrom = (this.tipFrom ?? new Vector3()).copy(this.tipPrev);
    } else { this.tipVel.set(0, 0, 0); this.tipFrom = null; }
    this.tipPrev.copy(tip); this.tipOk = true;
  }

  // ------------------------------------------------------------- grabbing

  #tryGrab(t, u, pinchStart, arenaQuatInv, o) {
    const { hand, sim } = this;
    const thumb = hand.local[J.thumbTip];
    let best = null, bestD = Infinity, touched = false;
    const palm = o.hold === 'palm';
    if (palm) { this.#handQuat(arenaQuatInv, q); this.#palmTarget(u, q, c); }
    for (const b of sim.balls) {
      if (b.state === 'pool' || (b.held && b.holder === this) || (b.state === 'parked' && b.serveT < 0.6)) continue;
      if (b.blockedHands & this.bit && b.blockTimer > 0) continue;
      if (palm) {
        // The ball is already where it would sit: scooped from below, or held by closing fingers.
        // The other hand may steady a ball without stealing it, so taking it over needs a pinch.
        if (b.held && !pinchStart) continue;
        const gap = c.distanceTo(b.pos);
        if (gap < 0.03 * u + 0.3 * BALL.radius * realness(sim.physics.scale) && (hand.palmNormal.y > 0.3 - 0.6 * realness(sim.physics.scale) || this.#openness() < 1.1) && gap < bestD) { best = b; bestD = gap; }
        // A waiting ball goes nowhere until a hand has it, so any real touch picks it up, from any side.
        if (b.state === 'parked' && gap < bestD && this.#touches(b, u)) { best = b; bestD = gap; touched = true; }
      }
      const pinchD = hand.pinchLocal.distanceTo(b.pos);
      if (pinchD > BALL.radius + 0.05 * u) continue;
      let take = pinchStart && pinchD < BALL.radius + 0.022 * u;
      for (const f of [J.indexTip, J.middleTip]) {
        const finger = hand.local[f];
        const dt_ = thumb.distanceTo(b.pos) - BALL.radius, df = finger.distanceTo(b.pos) - BALL.radius;
        v.subVectors(thumb, b.pos).normalize(); w.subVectors(finger, b.pos).normalize();
        const opposed = v.dot(w);
        // Fingers closing around the ball from both sides must not bat it away first.
        if (dt_ < 0.026 * u && df < 0.026 * u && opposed < -0.1 && b.state === 'live') {
          sim.physics.setBallFilter(b.collider, BALL_FILTER & ~this.bit);
          b.blockedHands = this.bit; b.blockTimer = Math.min(b.blockTimer > 0 ? b.blockTimer : 0.08, 0.08);
        }
        if (dt_ < 0.010 * u && df < 0.010 * u && opposed < -0.3 && this.openRate < 0.12) take = true;
      }
      if (take && pinchD < bestD) { best = b; bestD = pinchD; }
    }
    if (!best && pinchStart && o.mode === 'assisted' && !o.noSummon) {
      // Assisted mode can call a ready ball straight to the fingers.
      best = sim.slots.find((s) => s.ball && s.ball.serveT >= 1)?.ball ?? null;
    }
    if (best) this.#take(best, t, u, arenaQuatInv, o, touched ? 0.16 : 0.09);
  }

  /** Palm against the ball, or at least two fingertips on it. A single pointing finger does not count. */
  #touches(b, u) {
    const L = this.hand.local;
    let tips = 0;
    for (const j of [J.thumbTip, J.indexTip, J.middleTip, J.ringTip, J.pinkyTip]) if (L[j].distanceTo(b.pos) < BALL.radius + 0.01 * u) tips++;
    if (tips > 1) return true;
    v.copy(L[J.wrist]).add(L[J.middleMCP]).multiplyScalar(0.5);
    return v.distanceTo(b.pos) < BALL.radius + PALM.touch * u;
  }

  #take(b, t, u, arenaQuatInv, o, takeTime = 0.09) {
    const transfer = b.held;
    if (!this.sim.grab(b, this, this.bit)) return;
    this.ball = b;
    this.heldFor = 0;
    this.minAperture = this.hand.aperture;
    this.est.reset();
    this.takeTime = takeTime;
    this.palmed = o.hold === 'palm'; this.palmShot.reset(); this.downFor = 0; this.turned = this.settled = false;
    this.#handQuat(arenaQuatInv, q);
    if (this.palmed) this.#palmTarget(u, q, c); else this.#target(u, c);
    this.offset.copy(b.pos).sub(c);
    this.blend = 0;
    this.rel.copy(q).invert().multiply(w4.copy(b.quat));
    this.pos.copy(b.pos); this.quat.copy(b.quat);
    if (o.mode === 'assisted' && !this.palmed) this.aim.begin(this.#aimDir(arenaQuatInv), { relative: true });
    this.onEvent('grab', { ball: b, side: this.hand.side, transfer });
  }

  /** Where a held ball sits: resting on the fingertips, just beyond the pinch. */
  #target(u, out) {
    const { hand } = this;
    const half = (hand.aperture / 2) * u;
    const reach = Math.sqrt(Math.max(0, (BALL.radius + 0.004 * u) ** 2 - half * half));
    v.subVectors(hand.pinchLocal, hand.local[J.indexMCP]).normalize();
    return out.copy(hand.pinchLocal).addScaledVector(v, reach * 0.8);
  }

  /** Where a ball rests on the open hand: on the upper palm, against the base of the fingers. */
  #palmTarget(u, basis, out) {
    const L = this.hand.local;
    v.set(0, -(BALL.radius + PALM.gap * u), -PALM.forward * u).applyQuaternion(basis);
    return out.copy(L[J.wrist]).add(L[J.middleMCP]).multiplyScalar(0.5).add(v);
  }

  #handQuat(arenaQuatInv, out) { return out.copy(arenaQuatInv).multiply(this.hand.basis); }

  #aimDir(arenaQuatInv) {
    // The back of the hand is steadier than the fingers while they hold and let go of a ball.
    return v.set(0, 0, -1).applyQuaternion(this.hand.basis).applyQuaternion(arenaQuatInv);
  }

  // ------------------------------------------------------------- holding and releasing

  #hold(t, dt, u, arenaQuatInv, o) {
    const { hand, sim, ball } = this;
    this.heldFor += dt;
    this.blend = Math.min(1, this.blend + dt / 0.09);
    // Fingers that squeezed too far relax again without letting go; only a definite opening does that.
    const relax = this.openRate < 0.08 && hand.aperture < 0.055 ? 0.05 * dt : 0;
    this.minAperture = Math.min(this.minAperture + relax, hand.aperture);
    const opened = hand.aperture - this.minAperture;
    this.#handQuat(arenaQuatInv, q);
    // Once the fingers start to part, carry the ball with the hand as a whole. Otherwise the
    // widening gap itself would shift the ball and add false speed to the throw.
    if (opened < 0.004 || this.heldFor < 0.05) {
      this.#target(u, c);
      this.grip.subVectors(c, hand.local[J.indexMCP]).applyQuaternion(w4.copy(q).invert());
    } else c.copy(this.grip).applyQuaternion(q).add(hand.local[J.indexMCP]);
    const e = 1 - this.blend * this.blend * (3 - 2 * this.blend);
    this.pos.copy(c).addScaledVector(this.offset, e);
    this.quat.copy(q).multiply(this.rel);
    if (hand.jumped) this.est.reset();
    else if (this.blend >= 1 || o.mode !== 'assisted') this.est.push(t, c, q, hand.stable > 0.03);
    sim.moveHeld(ball, this.pos, this.quat);

    if (o.mode === 'assisted') {
      if (!this.aim.active) this.aim.begin(this.#aimDir(arenaQuatInv), { relative: true });
      // Letting go nudges the hand, so the aim is taken from just before the fingers part.
      if (opened < 0.004 || !this.aimAt) this.aimAt = (this.aimAt ?? new Vector3()).copy(this.#aimDir(arenaQuatInv));
      this.aim.update(this.pos, this.aimAt, o.assist, sim.physics.g);
    }

    const margin = 0.016 * o.gripEase;
    // A fast opening is a throw in progress: react early instead of waiting for the full gap.
    const letGo = opened > margin || (this.openRate > 0.4 && opened > margin * 0.5);
    if (!letGo || this.heldFor < 0.07) return;
    if (hand.jumped || hand.stable < 0.05) return; // never decide a release on a bad frame

    if (o.mode === 'assisted' && !o.suppressed) {
      const vel = this.aim.velocity;
      if (vel) this.#release({ ...vel }, backspin(vel, 26), 'assisted'); else this.#drop();
      return;
    }
    const r = this.est.estimate({ spike: 9 * u, deadzone: 0.14 * u });
    r.vel.multiplyScalar(o.sensitivity);
    const cap = o.limit * u;
    if (r.vel.length() > cap) r.vel.setLength(cap);
    // Fingers rolling off the ball add spin beyond the wrist's own rotation.
    const roll = Math.min(1, r.speed * sim.physics.scale / 2) * 14;
    const extra = r.speed > 0 ? backspin(r.vel, roll) : { x: 0, y: 0, z: 0 };
    if (r.ang.length() > 45) r.ang.setLength(45);
    r.ang.x += extra.x; r.ang.y += extra.y; r.ang.z += extra.z;
    this.#release(r.vel, r.ang, 'natural');
  }

  /**
   * The ball sits on the hand and moves rigidly with it, so the wrist snap adds its speed too.
   * It leaves when a push towards the hoop starts to slow, or falls when the hand is tipped over.
   */
  #holdPalm(t, dt, u, arenaQuatInv, o) {
    const { hand, sim, ball } = this;
    this.heldFor += dt;
    this.blend = Math.min(1, this.blend + dt / this.takeTime);
    this.#handQuat(arenaQuatInv, q);
    this.#palmTarget(u, q, c);
    const e = 1 - this.blend * this.blend * (3 - 2 * this.blend);
    this.pos.copy(c).addScaledVector(this.offset, e);
    this.quat.copy(q).multiply(this.rel);
    sim.moveHeld(ball, this.pos, this.quat);
    if (hand.jumped) { this.est.reset(); this.palmShot.reset(); return; }
    this.est.push(t, c, q, hand.stable > 0.03);
    n.set(0, -1, 0).applyQuaternion(q);
    const scale = sim.physics.scale;
    const shot = this.palmShot.update(t, dt, c, n, { g: sim.physics.g, scale, sensitivity: o.sensitivity * o.palmGain });
    // The reach that picked the ball up is not a shot, however fast it was: the hand has to slow down first.
    if (this.heldFor > this.takeTime && this.palmShot.v.length() * scale < 0.4) this.settled = true;
    // A ball taken from above hangs on the hand. Only turning a hand that was up lets it fall.
    if (n.y > -0.1) this.turned = true;
    if (o.suppressed || hand.stable < 0.05 || this.heldFor < this.takeTime + 0.1) return;

    if (shot && this.settled) {
      const r = this.est.estimate({ spike: 9 * u, deadzone: 0.14 * u, lag: shot.lag, width: 0.02 });
      if (!r.used) return;
      r.vel.multiplyScalar(o.sensitivity * o.palmGain);
      if (o.mode === 'assisted') helpShot(r.vel, this.pos, o.assist, sim.physics.g);
      if (r.vel.length() > o.limit * u) r.vel.setLength(o.limit * u);
      this.#release(r.vel, backspin(r.vel, 8 + Math.min(1, (r.speed * scale) / 2) * 14), 'palm', G.HAND_L | G.HAND_R);
      return;
    }
    const tipped = this.turned && n.y < -0.5 && this.#openness() > 1.15 && this.palmShot.v.length() * scale < 0.6;
    this.downFor = tipped ? this.downFor + dt : 0;
    if (this.downFor > 0.2) this.#drop();
  }

  #release(vel, ang, kind, clear = this.bit) {
    const b = this.ball;
    b.blockedHands = clear; // a hand steadying the ball must not deflect the shot either
    this.sim.release(b, vel, ang, kind);
    this.#forget();
    this.cool = 0.2; this.upFor = 0;
    this.onEvent('release', { ball: b, side: this.hand.side });
  }

  #drop() { this.#release({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 'drop'); }
  #forget() { this.ball = null; this.palmed = false; this.aimAt = null; this.aim.end(); this.est.reset(); }

  cancel() { if (this.ball) this.#drop(); }

  // ------------------------------------------------------------- flicking

  #flick(dt, u, o) {
    const { hand, sim } = this;
    const speed = this.tipVel.length() * sim.physics.scale;
    if (!this.tipFrom || speed < 0.35 || speed > 8) return false;
    const tip = hand.local[J.indexTip];
    for (const b of sim.balls) {
      const ready = (b.state === 'parked' && b.serveT >= 1) || (b.state === 'live' && Math.hypot(b.vel.x, b.vel.y, b.vel.z) < 0.4 && !b.blockTimer);
      if (!ready) continue;
      const reach = BALL.radius + 0.009 * u;
      if (segDistance(b.pos, this.tipFrom, tip) > reach) continue;
      v.subVectors(b.pos, this.tipFrom);
      if (v.dot(this.tipVel) <= 0) continue; // moving away
      // Contact point: where the swept tip first touched the ball.
      const travel = c.subVectors(tip, this.tipFrom);
      const a = travel.lengthSq() || 1e-9, bb = -v.dot(travel), cc = v.lengthSq() - reach * reach;
      const disc = Math.max(0, bb * bb - a * cc);
      const s = Math.min(1, Math.max(0, (-bb - Math.sqrt(disc)) / a));
      w.copy(this.tipFrom).addScaledVector(travel, s);
      const shot = flickLaunch(b.pos, w, this.tipVel, { g: sim.physics.g, scale: sim.physics.scale, assist: o.flickAssist, sensitivity: o.sensitivity });
      if (!shot) continue;
      b.blockedHands = this.bit;
      if (b.state === 'live') sim.grab(b, this, this.bit);
      b.blockedHands = this.bit;
      sim.release(b, shot.vel, shot.ang, 'flick');
      this.cool = 0.25;
      this.onEvent('flick', { ball: b, side: hand.side, speed: shot.speed });
      return true;
    }
    return false;
  }
}

/** Spin axis for backspin about the direction of travel. */
export function backspin(vel, amount) {
  const h = Math.hypot(vel.x, vel.z);
  if (h < 1e-4) return { x: 0, y: 0, z: 0 };
  return { x: (-vel.z / h) * amount, y: 0, z: (vel.x / h) * amount };
}
