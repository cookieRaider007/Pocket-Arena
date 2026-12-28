import { HOOP, BALL } from '../core/layout.js';

/**
 * Two-gate basket detection, evaluated on every physics step.
 *
 * Gate 1 is the rim plane and gate 2 sits one ball radius lower, inside the net.
 * The ball centre must cross gate 1 downwards inside the opening and then gate 2
 * downwards, without leaving in between. A ball that came up through the ring is
 * void until it has clearly left the hoop.
 */
const GATE1 = HOOP.center.y;
const GATE2 = HOOP.center.y - BALL.radius * 1.15;
const OPENING2 = (HOOP.inner - BALL.radius * 0.35) ** 2;

export class ScoreState {
  constructor() { this.reset(); }
  reset() { this.armed = false; this.void = false; this.done = false; }
}

const r2 = (x, z) => (x - HOOP.center.x) ** 2 + (z - HOOP.center.z) ** 2;

/** @returns {boolean} true exactly once per legitimate basket */
export function updateScore(s, prev, cur, held) {
  const clearR = (HOOP.radius + BALL.radius) ** 2;
  if (r2(cur.x, cur.z) > clearR && (s.void || s.done || s.armed)) {
    s.armed = false; s.void = false; s.done = false;
  }
  // Crossing the rim plane
  if (prev.y > GATE1 && cur.y <= GATE1) {
    const t = (prev.y - GATE1) / (prev.y - cur.y);
    const inside = r2(prev.x + (cur.x - prev.x) * t, prev.z + (cur.z - prev.z) * t) < OPENING2;
    s.armed = inside && !s.void && !s.done;
  } else if (prev.y <= GATE1 && cur.y > GATE1) {
    if (r2(cur.x, cur.z) < HOOP.inner ** 2) {
      if (!s.armed) s.void = true; // came from underneath
    }
    s.armed = false;
  }
  if (s.armed && !held && prev.y > GATE2 && cur.y <= GATE2) {
    s.armed = false;
    s.done = true;
    return true;
  }
  return false;
}
