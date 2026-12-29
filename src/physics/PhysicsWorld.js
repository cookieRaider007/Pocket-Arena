import RAPIER from '@dimforge/rapier3d-compat';
import { STEP, DRAG, ARENA, BALL, HOOP, BOARD, SCOREBOARD, SUPPORT, LED, STANDS, DISPENSER } from '../core/layout.js';
import { HINGE, SpringRim } from './SpringRim.js';

/**
 * Rapier world expressed in arena-local space.
 *
 * Because the simulation never leaves arena space, moving, rotating or resizing the
 * arena needs no collider rebuild. Resizing instead divides gravity by the scale, so
 * a ball still falls at the correct real-world rate at any size.
 */
export { STEP };

export const G = { STATIC: 0x0001, BALL: 0x0002, HAND_L: 0x0004, HAND_R: 0x0008 };
const groups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);
export const BALL_FILTER = G.STATIC | G.BALL | G.HAND_L | G.HAND_R;

// Coefficients multiply: surface * ball.
export const BALL_MATERIAL = { restitution: 0.88, friction: 1.0 };
const SURFACES = {
  floor: { restitution: 0.88, friction: 0.62 },
  desk: { restitution: 0.72, friction: 0.55 },
  rim: { restitution: 0.72, friction: 0.42 },
  board: { restitution: 0.84, friction: 0.36 },
  padding: { restitution: 0.45, friction: 0.7 },
  stand: { restitution: 0.55, friction: 0.7 },
  hand: { restitution: 0.4, friction: 0.75 },
};

function shell() {
  const I = (2 / 3) * BALL.mass * BALL.radius ** 2;
  return [BALL.mass, { x: 0, y: 0, z: 0 }, { x: I, y: I, z: I }, { x: 0, y: 0, z: 0, w: 1 }];
}

export class PhysicsWorld {
  static async create() {
    await RAPIER.init();
    return new PhysicsWorld();
  }

  constructor() {
    this.R = RAPIER;
    this.gravity = 9.81;
    this.scale = 1;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = STEP;
    this.world.lengthUnit = 0.05; // typical object size, tunes Rapier's tolerances for miniatures
    this.world.numSolverIterations = 6;
    this.world.maxCcdSubsteps = 2;
    this.fixed = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.surfaceOf = new Map();
    this.dispenserColliders = [];
    this.stage = []; // everything except the hoop: switched off for "board and ring only"
    this.hoopOnly = false; this.roomFloor = null; this.side = 1; this.deskWanted = true;
    this.#buildStatics();
  }

  setGravity(metresPerSecond2, scale) {
    this.gravity = metresPerSecond2;
    this.scale = scale;
    this.world.gravity = { x: 0, y: -metresPerSecond2 / scale, z: 0 };
  }

  resetRim() { this.rim.reset(); this.rimBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); }

  /** Gravity in arena-local units. */
  get g() { return this.gravity / this.scale; }

  #add(desc, surface, body = this.fixed) {
    const m = SURFACES[surface];
    desc.setRestitution(m.restitution).setFriction(m.friction)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
      .setCollisionGroups(groups(G.STATIC, G.BALL));
    const c = this.world.createCollider(desc, body);
    this.surfaceOf.set(c.handle, surface);
    return c;
  }

  #box(cx, cy, cz, w, h, d, surface) {
    return this.#add(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(cx, cy, cz), surface);
  }

  #buildStatics() {
    const f = ARENA.floorY;
    const keep = this.stage;
    const stage = (...a) => keep.push(this.#box(...a));
    stage(0, f / 2 - 0.02, 0, ARENA.width, f + 0.04, ARENA.depth, 'floor');
    this.desk = this.#box(0, -0.05, 0, 2.4, 0.1, 2.0, 'desk');

    // The ring hangs on its own body, hinged at the backboard.
    this.rim = new SpringRim();
    this.rimBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, HINGE.y, HINGE.z));
    // Hollow rim: a closed chain of capsules following the tube. Nothing spans the opening.
    const n = HOOP.segments;
    const half = HOOP.radius * Math.sin(Math.PI / n);
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      const r = HOOP.radius * Math.cos(Math.PI / n);
      // Rotate the capsule's Y axis onto the tangent (-sin a, 0, cos a): 90 degrees about (cos a, 0, sin a).
      const s = Math.SQRT1_2;
      this.#add(RAPIER.ColliderDesc.capsule(half, HOOP.tube)
        .setTranslation(HOOP.center.x + Math.cos(a) * r, HOOP.center.y - HINGE.y, HOOP.center.z + Math.sin(a) * r - HINGE.z)
        .setRotation({ x: Math.cos(a) * s, y: 0, z: Math.sin(a) * s, w: s }), 'rim', this.rimBody);
    }
    const backOfRim = HOOP.center.z - HOOP.radius;
    this.#box(0, HOOP.center.y - 0.0025, (backOfRim + BOARD.faceZ) / 2, 0.022, 0.004, backOfRim - BOARD.faceZ, 'rim');
    this.#box(0, BOARD.centerY, BOARD.centerZ, BOARD.width, BOARD.height, BOARD.thickness, 'board');
    this.scoreboard = this.#box(0, SCOREBOARD.y, SCOREBOARD.z, SCOREBOARD.width, SCOREBOARD.height, SCOREBOARD.depth, 'padding');

    const p = SUPPORT.pole;
    stage(p.x, (f + p.top) / 2, p.z, p.w, p.top - f, p.d, 'padding');
    stage(0, BOARD.centerY, (p.z + BOARD.centerZ) / 2, 0.02, 0.02, BOARD.centerZ - p.z, 'padding');
    stage(0, f + SUPPORT.base.h / 2, SUPPORT.base.z, SUPPORT.base.w, SUPPORT.base.h, SUPPORT.base.d, 'padding');

    const len = LED.z1 - LED.z0;
    const zc = (LED.z1 + LED.z0) / 2;
    const rowW = (STANDS.x1 - STANDS.x0) / STANDS.rows;
    for (const side of [-1, 1]) {
      stage(side * LED.x, f + LED.h / 2, zc, LED.t, LED.h, len, 'padding');
      for (let r = 0; r < STANDS.rows; r++) {
        const h = STANDS.rowH * (r + 1);
        // Seat backs fill each tread, so the collider follows the seat tops.
        stage(side * (STANDS.x0 + rowW * (r + 0.5)), f + (h + 0.01) / 2, zc, rowW, h + 0.01, len, 'stand');
      }
      // Low boards behind the baseline.
      stage(side * 0.135, f + LED.h / 2, -0.212, 0.165, LED.h, LED.t, 'padding');
    }
    for (const side of [-1, 1]) {
      const c = this.#box(side * DISPENSER.x, f + DISPENSER.h / 2, DISPENSER.z, DISPENSER.w, DISPENSER.h, DISPENSER.d, 'padding');
      this.dispenserColliders.push({ side, c });
    }
  }

  setDispenserSide(side) {
    this.side = side;
    for (const d of this.dispenserColliders) d.c.setEnabled(d.side === side && !this.hoopOnly);
  }

  setDeskEnabled(on) { this.deskWanted = on; this.#floor(); }

  /** With a big hoop, let balls bounce off the real floor. @param {number|null} y arena-local height */
  setRoomFloor(y) { this.roomFloor = y; this.#floor(); }

  #floor() {
    const y = this.roomFloor;
    this.desk.setRestitution(y === null ? SURFACES.desk.restitution : 0.93);
    this.desk.setTranslationWrtParent({ x: 0, y: (y ?? 0) - 0.05, z: 0 });
    this.desk.setEnabled(y !== null || (this.deskWanted && !this.hoopOnly));
  }

  /** Board and ring only: nothing else is left for a ball to hit. */
  setHoopOnly(on, scoreboard = !on) {
    this.scoreboard.setEnabled(scoreboard);
    if (on === this.hoopOnly) return;
    this.hoopOnly = on;
    for (const c of this.stage) c.setEnabled(!on);
    this.setDispenserSide(this.side); this.setDeskEnabled(this.deskWanted);
  }

  createBallBody() {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setCcdEnabled(true).setLinearDamping(DRAG).setAngularDamping(0.25).setEnabled(false));
    // A hollow shell (2/3 m r^2) instead of a solid sphere (2/5): this is why real balls grip and kick off spin.
    const collider = this.world.createCollider(RAPIER.ColliderDesc.ball(BALL.radius)
      .setMassProperties(...shell())
      .setRestitution(BALL_MATERIAL.restitution).setFriction(BALL_MATERIAL.friction)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
      .setCollisionGroups(groups(G.BALL, BALL_FILTER)), body);
    this.surfaceOf.set(collider.handle, 'ball');
    return { body, collider };
  }

  setBallFilter(collider, filter) { collider.setCollisionGroups(groups(G.BALL, filter)); }

  createHandCapsule(halfLength, radius, group) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setEnabled(false));
    const m = SURFACES.hand;
    const collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(halfLength, radius)
      .setRestitution(m.restitution).setFriction(m.friction)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
      .setCollisionGroups(groups(group, G.BALL)), body);
    this.surfaceOf.set(collider.handle, 'hand');
    return { body, collider };
  }

  step() {
    const { rim } = this;
    if (rim.step(this.scale)) this.rimBody.setNextKinematicRotation({ x: Math.sin(rim.angle / 2), y: 0, z: 0, w: Math.cos(rim.angle / 2) });
    this.world.step();
  }

  get activeBodies() {
    let n = 0;
    this.world.forEachActiveRigidBody(() => { n++; });
    return n;
  }

  dispose() { this.world.free(); }
}
