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

/** Best launch that falls through the target from above. */
export function shotVelocity(from, to, g) {
  const base = naturalLoft(from, to);
  for (let a = base; a < 1.52; a += 0.03) {
    const v = velocityForAngle(from, to, a, g);
    if (!v) continue;
    const t = Math.hypot(to.x - from.x, to.z - from.z) / Math.hypot(v.x, v.z);
    if (v.y - g * t < -0.35 * Math.hypot(v.x, v.z)) return v;
  }
  return velocityForAngle(from, to, 1.5, g);
}

/** Fill `out` with points along an arc. Returns the number written. */
export function sampleArc(from, v, g, dt, count, minY, out) {
  let n = 0;
  for (let i = 1; i <= count; i++) {
    const t = i * dt;
    const y = from.y + v.y * t - 0.5 * g * t * t;
    if (y < minY) break;
    out[n * 3] = from.x + v.x * t; out[n * 3 + 1] = y; out[n * 3 + 2] = from.z + v.z * t;
    n++;
  }
  return n;
}
