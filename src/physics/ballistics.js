import { BALL, DRAG, HOOP, STEP } from '../core/layout.js';

/** Projectile helpers. Vectors are plain {x,y,z}; g is a positive magnitude. */

/** Launch velocity from `from` through `to` at a fixed loft angle, or null if unreachable. */
export function velocityForAngle(from, to, angle, g) {
  const dx = to.x - from.x, dz = to.z - from.z, dy = to.y - from.y;
  const d = Math.hypot(dx, dz);
  if (d < 1e-5) return null;
  const c = Math.cos(angle);
  const denom = 2 * c * c * (d * Math.tan(angle) - dy);
  if (denom <= 1e-6) return null;
  const v = Math.sqrt((g * d * d) / denom);
  return { x: (dx / d) * v * c, y: v * Math.sin(angle), z: (dz / d) * v * c };
}

/** A comfortable loft: steeper when the target is close or far above the ball. */
export function naturalLoft(from, to) {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  const slope = Math.atan2(to.y - from.y, Math.max(d, 1e-4));
  return Math.min(1.42, Math.max(0.92, Math.PI / 4 + slope / 2 + 0.12));
}

/** Correct an ideal launch for drag and for Rapier's stepping (gravity is applied over 6 solver passes), so it arrives exactly at time t. */
function trueUp(from, to, g, t) {
  const k = t - (DRAG * t * t) / 2;
  return { x: (to.x - from.x) / k, y: (to.y - from.y + g * ((t * t + (STEP * t) / 6) / 2 - (DRAG * t ** 3) / 6)) / k, z: (to.z - from.z) / k };
}

/** Does a ball flying this arc come down through the opening without touching the near side of the rim? */
function clearsRim(from, to, v, g, tHit) {
  const across = Math.hypot(v.x, v.z), d = across * tHit, need = BALL.radius + HOOP.tube + 0.0012;
  if (v.y - g * tHit >= -0.35 * across) return false;
  for (let i = 1; i <= 16; i++) {
    const t = tHit - (i / 16) * ((HOOP.radius + BALL.radius) / Math.max(across, 1e-3)), y = from.y + v.y * t - 0.5 * g * t * t - to.y;
    if (t > 0 && Math.hypot(d - across * t - HOOP.radius, y) < need) return false;
  }
  return true;
}

/** Best launch that falls through the target from above. */
export function shotVelocity(from, to, g) {
  const base = naturalLoft(from, to);
  for (let a = base; a < 1.52; a += 0.02) {
    const v = velocityForAngle(from, to, a, g);
    if (!v) continue;
    const t = Math.hypot(to.x - from.x, to.z - from.z) / Math.hypot(v.x, v.z);
    if (clearsRim(from, to, v, g, t)) return trueUp(from, to, g, t);
  }
  return velocityForAngle(from, to, 1.5, g);
}

/** Fill `out` with points along an arc. Returns the number written. */
export function sampleArc(from, v, g, dt, count, minY, out) {
  let n = 0;
  for (let i = 1; i <= count; i++) {
    const t = i * dt;
    const k = t - (DRAG * t * t) / 2, y = from.y + v.y * k - g * ((t * t + (STEP * t) / 6) / 2 - (DRAG * t ** 3) / 6);
    if (y < minY) break;
    out[n * 3] = from.x + v.x * k; out[n * 3 + 1] = y; out[n * 3 + 2] = from.z + v.z * k;
    n++;
  }
  return n;
}
