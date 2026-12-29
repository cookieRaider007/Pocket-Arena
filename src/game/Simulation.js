import { Emitter } from '../core/Emitter.js';
import { ARENA, BALL, HOOP, BOARD, COURT, DISPENSER, FLICK_TEE, FLOAT_SPAWN, STANDS, seat } from '../core/layout.js';
import { STEP, G, BALL_FILTER } from '../physics/PhysicsWorld.js';
import { SpringRim } from '../physics/SpringRim.js';
import { NetSim } from '../physics/NetSim.js';
import { ScoreState, updateScore } from '../physics/ScoreDetector.js';

/**
 * Everything that happens on the court, with no rendering or input dependencies.
 * The whole class runs headless under Node, which is how the physics is tested.
 *
 * Events: impact, spring, score, miss, shot, serve, net
 */
export const POOL_SIZE = 12;
const MAX_SUBSTEPS = 12;
const MAGNUS = 0.004;
/** Seconds after landing on the real floor at which a ball starts to shrink away, and is gone. */
export const FADE = { start: 2.4, end: 2.8 };

const v3 = () => ({ x: 0, y: 0, z: 0 });
const q4 = () => ({ x: 0, y: 0, z: 0, w: 1 });
const copy = (a, b) => { a.x = b.x; a.y = b.y; a.z = b.z; return a; };
const copyQ = (a, b) => { a.x = b.x; a.y = b.y; a.z = b.z; a.w = b.w; return a; };

export class Ball {
  constructor(id, body, collider) {
    this.id = id; this.body = body; this.collider = collider;
    this.state = 'pool'; // pool | parked | held | live
    this.slot = null;
    this.pos = v3(); this.prev = v3(); this.vel = v3(); this.ang = v3();
    this.quat = q4(); this.prevQuat = q4();
    this.renderPos = v3(); this.renderQuat = q4();
    this.score = new ScoreState();
    this.shot = null;
    this.blockedHands = 0; this.blockTimer = 0;
    this.restTime = 0; this.age = 0; this.rolling = 0; this.holder = null;
    this.serveFrom = null; this.serveT = 1;
    this.sink = -0.6; this.reach = 1.15; // below and beyond these the ball is gone
    this.landed = -1; // seconds since it hit the room's floor
  }
  get held() { return this.state === 'held'; }
}

export class Simulation extends Emitter {
  constructor(physics) {
    super();
    this.physics = physics;
    this.net = new NetSim();
    this.time = 0;
    this.acc = 0;
    this.alpha = 1;
    this.balls = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      const { body, collider } = physics.createBallBody();
      this.balls.push(new Ball(i, body, collider));
    }
    this.options = { side: 1, spawn: 'cradle', respawnDelay: 0.45, maxSpeed: 6 };
    this.slots = [];
    this.serving = true;
    this.active = [];
    this.handBodies = null; // set by HandColliders
    this.#push = (b, x, y, z) => {
      b.vel.x += x; b.vel.y += y; b.vel.z += z;
      b.body.setLinvel(b.vel, true);
    };
    this.configure({});
  }

  #push;
  #tmp = v3();

  configure(opts) {
    Object.assign(this.options, opts);
    const { side, spawn } = this.options;
    this.physics.setDispenserSide(side);
    const slots = [];
    const float = () => slots.push({ x: FLOAT_SPAWN.x * side, y: FLOAT_SPAWN.y, z: FLOAT_SPAWN.z, ...this.options.spawnAt, bob: true });
    if (this.hoopOnly) float(); // nothing to stand a ball on
    else if (spawn === 'tee') slots.push({ x: FLICK_TEE.x, y: FLICK_TEE.ringY + seat(FLICK_TEE.ringR), z: FLICK_TEE.z });
    else if (spawn === 'float') float();
    if (!this.hoopOnly && spawn !== 'float') {
      for (const dx of DISPENSER.cradles) slots.push({ x: (DISPENSER.x + dx) * side, y: DISPENSER.ringY + seat(DISPENSER.ringR), z: DISPENSER.cradleZ });
    }
    const same = slots.length === this.slots.length && slots.every((s, i) => s.x === this.slots[i].x && s.y === this.slots[i].y && s.z === this.slots[i].z);
    if (same) return;
    if (slots.length === 1 && this.slots.length === 1 && slots[0].bob && this.slots[0].bob) { Object.assign(this.slots[0], slots[0]); return; }
    for (const b of this.balls) if (b.state === 'parked') this.#pool(b);
    this.slots = slots.map((s) => ({ ...s, ball: null, timer: 0 }));
  }

  get hoopOnly() { return this.physics.hoopOnly; }

  /** Bigger arenas move faster in real terms, so what counts as a touch grows with them. */
  get loud() { return Math.max(1, Math.sqrt(this.physics.scale)); }

  /** Play with the board and ring alone. Missed balls fall away and a new one floats up. */
  setHoopOnly(on, scoreboard) {
    const changed = on !== this.hoopOnly;
    this.physics.setHoopOnly(on, scoreboard);
    if (changed) { this.clearBalls(); this.configure({}); }
  }

  // ---------------------------------------------------------------- lifecycle

  #pool(b) {
    if (b.slot) { b.slot.ball = null; b.slot = null; }
    b.state = 'pool'; b.shot = null; b.holder = null; b.rolling = 0;
    b.body.setEnabled(false);
  }

  #park(b, slot) {
    const R = this.physics.R;
    if (b.slot) b.slot.ball = null;
    b.state = 'parked'; b.slot = slot; slot.ball = b;
    b.shot = null; b.age = 0; b.restTime = 0; b.score.reset(); b.rolling = 0; b.blockTimer = 0; b.blockedHands = 0;
    b.landed = -1; // it may have faded away on the floor in its last life
    b.serveFrom = slot.y > ARENA.floorY + 0.06
      ? { x: slot.x, y: slot.y - 0.03, z: slot.z }
      : { x: slot.x, y: ARENA.floorY + 0.045, z: DISPENSER.z };
    b.serveT = 0;
    b.body.setEnabled(true);
    b.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true);
    b.body.setTranslation(b.serveFrom, true);
    // Show the seams at a natural three-quarter angle.
    const q = { x: -0.22, y: 0.1 + (b.id % 3) * 0.09, z: 0.12, w: 0.95 };
    const l = Math.hypot(q.x, q.y, q.z, q.w);
    q.x /= l; q.y /= l; q.z /= l; q.w /= l;
    b.body.setRotation(q, true);
    this.#sync(b); copy(b.prev, b.pos); copyQ(b.prevQuat, b.quat);
    copy(b.vel, { x: 0, y: 0, z: 0 });
    this.physics.setBallFilter(b.collider, BALL_FILTER);
    this.emit('serve', { ball: b, pos: b.pos });
  }

  #sync(b) {
    b.body.translation(b.pos); b.body.rotation(b.quat);
    b.body.linvel(b.vel); b.body.angvel(b.ang);
  }

  /** Oldest ball that nobody is using. */
  #takeFree() {
    let best = null;
    for (const b of this.balls) if (b.state === 'pool') return b;
    for (const b of this.balls) {
      if (b.state !== 'live' || (b.shot && !b.shot.resolved && b.age < 3)) continue;
      if (!best || b.age > best.age) best = b;
    }
    if (best) this.#pool(best);
    return best;
  }

  clearBalls() {
    for (const b of this.balls) if (b.state === 'live') this.#pool(b);
  }

  resetAll() {
    for (const b of this.balls) this.#pool(b);
    for (const s of this.slots) s.timer = 0;
    this.net.reset(); this.physics.resetRim();
  }

  /** With no floor a ball vanishes below the hoop's base, or below the hand that threw it if that is lower. */
  #bounds(b) {
    const { roomFloor } = this.physics;
    b.sink = !this.hoopOnly ? -0.6 : roomFloor !== null ? roomFloor - 0.1 : Math.min(0, b.pos.y - 0.3);
    b.landed = -1;
    b.reach = this.hoopOnly ? Math.max(1.15, Math.hypot(b.pos.x, b.pos.z) + 0.8) : 1.15;
  }

  /** Turn a parked ball into a free one, e.g. when a palm knocks it off its cradle. */
  wake(b) {
    if (b.state !== 'parked') return;
    if (b.slot) { b.slot.ball = null; b.slot.timer = this.options.respawnDelay; b.slot = null; }
    b.state = 'live'; b.age = 0; b.restTime = 0; this.#bounds(b);
    b.body.setBodyType(this.physics.R.RigidBodyType.Dynamic, true);
    b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  grab(b, holder, handBit = 0) {
    if (b.state === 'pool') return false;
    if (b.slot) { b.slot.ball = null; b.slot.timer = this.options.respawnDelay; b.slot = null; }
    b.state = 'held'; b.holder = holder; b.shot = null; b.age = 0; b.rolling = 0;
    b.blockedHands = handBit; b.target = null;
    b.score.reset();
    b.body.setBodyType(this.physics.R.RigidBodyType.KinematicPositionBased, true);
    this.physics.setBallFilter(b.collider, BALL_FILTER & ~(G.HAND_L | G.HAND_R));
    return true;
  }

  /** Move a held ball. Call once per frame; substeps interpolate towards it. */
  moveHeld(b, pos, quat) {
    b.target ??= v3(); b.targetQuat ??= q4();
    copy(b.target, pos); if (quat) copyQ(b.targetQuat, quat);
  }

  /**
   * Let go of a ball.
   * @param {{x,y,z}} vel arena-local velocity
   * @param {{x,y,z}} ang radians per second
   */
  release(b, vel, ang, kind = 'throw') {
    if (b.state !== 'held' && b.state !== 'parked') return;
    if (b.state === 'parked') this.wake(b);
    if (b.target) {
      // Start from where the hand is now, not where the last physics step left the ball.
      copy(b.pos, b.target); copy(b.prev, b.target);
      b.body.setTranslation(b.target, true);
    }
    b.state = 'live'; b.age = 0; b.restTime = 0; b.holder = null; b.target = null; this.#bounds(b);
    const max = this.options.maxSpeed / this.physics.scale;
    const s = Math.hypot(vel.x, vel.y, vel.z);
    const k = s > max ? max / s : 1;
    copy(b.vel, { x: vel.x * k, y: vel.y * k, z: vel.z * k });
    copy(b.ang, ang);
    b.body.setBodyType(this.physics.R.RigidBodyType.Dynamic, true);
    b.body.setLinvel(b.vel, true);
    b.body.setAngvel(b.ang, true);
    // The hand that let go may not touch the ball again until it has left the fingers.
    b.blockTimer = 0.28;
    this.physics.setBallFilter(b.collider, BALL_FILTER & ~b.blockedHands);
    this.beginShot(b, kind);
  }

  beginShot(b, kind) {
    const p = b.pos;
    const dist = Math.hypot(p.x - HOOP.center.x, p.z - HOOP.center.z);
    const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z) * this.physics.scale;
    const toHoop = -(b.vel.x * (p.x - HOOP.center.x) + b.vel.z * (p.z - HOOP.center.z)) / (dist || 1);
    const dunk = p.y > HOOP.center.y - BALL.radius && dist < HOOP.radius + BALL.radius;
    const isAttempt = dunk || (speed > 0.6 && toHoop > 0.15 && b.vel.y > -0.2);
    b.shot = {
      kind: dunk ? 'dunk' : kind, dist, from: { ...p }, vel: { ...b.vel }, three: isBeyondArc(p), attempt: isAttempt,
      rim: 0, board: 0, floor: 0, resolved: false, t: this.time,
    };
    if (isAttempt) this.emit('shot', { ball: b, shot: b.shot });
  }

  // ---------------------------------------------------------------- stepping

  update(dt) {
    this.#replenish(dt);
    this.acc += Math.min(dt, 0.1);
    let n = Math.floor(this.acc / STEP);
    if (n > MAX_SUBSTEPS) { n = MAX_SUBSTEPS; this.acc = 0; } else this.acc -= n * STEP;
    this.active.length = 0;
    for (const b of this.balls) if (b.state === 'held' || b.state === 'live') this.active.push(b);
    for (const b of this.active) {
      if (b.held && b.target) { b.moveFrom = copy(b.moveFrom ?? v3(), b.pos); }
    }
    for (let i = 0; i < n; i++) this.#substep((i + 1) / n);
    this.alpha = this.acc / STEP;
    this.#interpolate();
    this.#cleanup(dt);
    return n;
  }

  #substep(f) {
    const { physics, active } = this;
    const g = physics.g;
    this.time += STEP;
    this.handBodies?.substep(f);

    for (const b of this.balls) {
      if (b.state === 'parked') this.#moveParked(b);
    }
    for (const b of active) {
      copy(b.prev, b.pos); copyQ(b.prevQuat, b.quat);
      if (b.held) {
        if (b.target) {
          const t = this.#tmp;
          t.x = b.moveFrom.x + (b.target.x - b.moveFrom.x) * f;
          t.y = b.moveFrom.y + (b.target.y - b.moveFrom.y) * f;
          t.z = b.moveFrom.z + (b.target.z - b.moveFrom.z) * f;
          b.body.setNextKinematicTranslation(t);
          b.body.setNextKinematicRotation(b.targetQuat);
        }
        continue;
      }
      // Magnus lift: backspin holds the ball up a touch, sidespin bends it.
      const { vel: v, ang: w } = b;
      if (w.x || w.y || w.z) {
        const k = MAGNUS * STEP;
        v.x += (w.y * v.z - w.z * v.y) * k;
        v.y += (w.z * v.x - w.x * v.z) * k;
        v.z += (w.x * v.y - w.y * v.x) * k;
        b.body.setLinvel(v, false);
      }
      b.vx = v.x; b.vy = v.y; b.vz = v.z;
    }

    physics.step();

    for (const b of active) {
      this.#sync(b);
      if (b.held) {
        if (updateScore(b.score, b.prev, b.pos, true)) { /* gates only arm while held */ }
        continue;
      }
      const dvx = b.vel.x - b.vx, dvy = b.vel.y - b.vy + g * STEP, dvz = b.vel.z - b.vz;
      const hit = Math.hypot(dvx, dvy, dvz) * physics.scale;
      b.rolling *= 0.94;
      if (hit > 0.012 * this.loud) this.#impact(b, hit, dvy);
      this.#limit(b);
      if (updateScore(b.score, b.prev, b.pos, false)) this.#scored(b);
    }

    this.net.step(STEP, active, this.#push, physics.scale, physics.rim);
  }

  #moveParked(b) {
    const s = b.slot;
    copy(b.prev, b.pos); copyQ(b.prevQuat, b.quat);
    if (b.serveT < 1) {
      b.serveT = Math.min(1, b.serveT + STEP / 0.32);
      const t = b.serveT, e = t * t * (3 - 2 * t);
      const f = b.serveFrom;
      const hop = f.z !== s.z ? Math.sin(t * Math.PI) * 0.012 : 0;
      b.pos.x = f.x + (s.x - f.x) * e; b.pos.y = f.y + (s.y - f.y) * e + hop; b.pos.z = f.z + (s.z - f.z) * e;
    } else {
      b.pos.x = s.x; b.pos.z = s.z;
      b.pos.y = s.y + (s.bob ? (Math.sin(this.time * 1.7) * 0.004) / Math.max(1, this.physics.scale) : 0);
    }
    b.body.setNextKinematicTranslation(b.pos);
  }

  #limit(b) {
    const max = (this.options.maxSpeed * 1.25) / this.physics.scale;
    const s = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    if (s > max) {
      const k = max / s;
      b.vel.x *= k; b.vel.y *= k; b.vel.z *= k;
      b.body.setLinvel(b.vel, true);
    }
  }

  /** Name the surface a ball just touched from exact distances to the arena shapes. */
  surfaceAt(b) {
    const p = b.pos, q = b.prev, r = BALL.radius;
    let best = 0.008, name = 'padding';
    const test = (d, id) => { if (d < best) { best = d; name = id; } };
    for (const s of [p, q]) {
      const ring = Math.hypot(Math.hypot(s.x - HOOP.center.x, s.z - HOOP.center.z) - HOOP.radius, s.y - HOOP.center.y + this.physics.rim.drop(s.z));
      test(ring - HOOP.tube - r, 'rim');
      const bx = Math.max(Math.abs(s.x) - BOARD.width / 2, 0), by = Math.max(Math.abs(s.y - BOARD.centerY) - BOARD.height / 2, 0);
      const bz = Math.max(Math.abs(s.z - BOARD.centerZ) - BOARD.thickness / 2, 0);
      test(Math.hypot(bx, by, bz) - r, 'board');
      if (!this.hoopOnly && Math.abs(s.x) < ARENA.width / 2 + r && Math.abs(s.z) < ARENA.depth / 2 + r && s.y > ARENA.floorY) {
        const inStand = Math.abs(s.x) > STANDS.x0 && s.z < STANDS.z1;
        test(s.y - ARENA.floorY - r, inStand ? 'stand' : 'floor');
      }
      if (this.physics.roomFloor !== null) test(s.y - r - this.physics.roomFloor, 'floor'); else if (!this.hoopOnly) test(s.y - r, 'desk');
      for (const o of this.active) if (o !== b) test(Math.hypot(o.pos.x - s.x, o.pos.y - s.y, o.pos.z - s.z) - 2 * r, 'ball');
      if (this.handBodies) test(this.handBodies.distance(s) - r, 'hand');
    }
    return name;
  }

  #impact(b, strength, dvy) {
    const surface = this.surfaceAt(b);
    if (surface === 'rim') {
      const turn = this.physics.rim.hit(dvy, b.pos.z, this.physics.scale);
      if (turn > 1.5) this.emit('spring', { strength: Math.min(1, turn / 8), pos: b.pos });
    }
    const shot = b.shot;
    if (surface === 'floor' || surface === 'desk') {
      if (this.hoopOnly && b.landed < 0) b.landed = 0;
      b.rolling = Math.min(1, Math.hypot(b.vel.x, b.vel.z) * this.physics.scale);
      // Rolling resistance, only while in contact.
      const k = Math.exp(-0.9 * STEP);
      b.ang.x *= k; b.ang.y *= Math.exp(-3 * STEP); b.ang.z *= k;
      b.body.setAngvel(b.ang, false);
    }
    if (shot && strength > 0.03 * this.loud) {
      if (surface === 'rim') shot.rim++;
      else if (surface === 'board') shot.board++;
      else if (surface === 'floor' || surface === 'desk' || surface === 'stand') {
        shot.floor++;
        if (!shot.resolved && !b.score.armed) this.#missed(b);
      } else if (surface === 'hand' && !shot.resolved && b.age > 0.3) { b.shot = null; }
    }
    if (surface === 'hand' && !b.shot && strength > 0.25) this.#handShot(b);
    if (strength > 0.05 * this.loud) this.emit('impact', { ball: b, surface, strength, pos: b.pos });
  }

  /** A slap or flick of a loose ball counts as a shot of its own. */
  #handShot(b) { this.beginShot(b, 'tap'); if (!b.shot.attempt) b.shot = null; }

  #scored(b) {
    const s = b.shot ?? { kind: 'loose', dist: 0, three: false, rim: 1, board: 0, floor: 0, attempt: false, resolved: true };
    const dunk = s.kind === 'dunk';
    const info = {
      ball: b, shot: s, points: dunk || !s.three ? 2 : 3,
      swish: !s.rim && !s.board && !s.floor && !dunk, bank: s.board > 0, dunk,
      late: s.resolved, attempt: s.attempt, distance: s.dist * this.physics.scale,
    };
    s.resolved = true;
    if (dunk) { this.physics.rim.speed += 7 / SpringRim.slow(this.physics.scale); this.emit('spring', { strength: 1, pos: b.pos }); }
    this.emit('score', info);
  }

  #missed(b) {
    const s = b.shot;
    if (!s || s.resolved) return;
    s.resolved = true;
    if (s.attempt) this.emit('miss', { ball: b, shot: s });
  }

  #replenish(dt) {
    for (const s of this.slots) {
      if (s.ball || !this.serving) continue;
      s.timer -= dt;
      if (s.timer > 0) continue;
      const b = this.#takeFree();
      if (b) this.#park(b, s);
    }
  }

  #cleanup(dt) {
    for (const b of this.active) {
      if (b.state !== 'live') continue;
      b.age += dt;
      if (b.blockTimer > 0) {
        b.blockTimer -= dt;
        if (b.blockTimer <= 0) { b.blockedHands = 0; this.physics.setBallFilter(b.collider, BALL_FILTER); }
      }
      const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z) * this.physics.scale;
      b.restTime = speed < 0.03 ? b.restTime + dt : 0;
      const p = b.pos;
      if (b.landed >= 0) b.landed += dt;
      const lost = !Number.isFinite(p.x + p.y + p.z) || (p.y < b.sink && b.vel.y <= 0) || Math.hypot(p.x, p.z) > b.reach;
      const offCourt = !this.hoopOnly && p.y < ARENA.floorY;
      const inStands = !this.hoopOnly && Math.abs(p.x) > COURT.floorHalfWidth;
      const stale = b.landed > FADE.end || b.age > 14 || (b.restTime > 1.2 && (offCourt || inStands)) || b.restTime > 6 || (offCourt && b.age > 5);
      if (lost || stale) { this.#missed(b); this.#pool(b); }
    }
  }

  #interpolate() {
    const a = this.alpha;
    for (const b of this.balls) {
      if (b.state === 'pool') continue;
      if (b.held && b.target) { copy(b.renderPos, b.target); copyQ(b.renderQuat, b.targetQuat); continue; }
      const { prev: p, pos: c, prevQuat: pq, quat: q } = b;
      b.renderPos.x = p.x + (c.x - p.x) * a; b.renderPos.y = p.y + (c.y - p.y) * a; b.renderPos.z = p.z + (c.z - p.z) * a;
      const s = pq.x * q.x + pq.y * q.y + pq.z * q.z + pq.w * q.w < 0 ? -1 : 1;
      const r = b.renderQuat;
      r.x = pq.x + (q.x * s - pq.x) * a; r.y = pq.y + (q.y * s - pq.y) * a; r.z = pq.z + (q.z * s - pq.z) * a; r.w = pq.w + (q.w * s - pq.w) * a;
      const l = Math.hypot(r.x, r.y, r.z, r.w) || 1;
      r.x /= l; r.y /= l; r.z /= l; r.w /= l;
    }
  }
}

export function isBeyondArc(p) {
  const x = Math.abs(p.x), dz = p.z - HOOP.center.z;
  const cornerZ = Math.sqrt(COURT.threeR ** 2 - COURT.threeCornerX ** 2);
  return dz < cornerZ ? x > COURT.threeCornerX : Math.hypot(p.x, dz) > COURT.threeR;
}
