import { BALL, HOOP } from '../core/layout.js';
import { velocityForAngle } from '../physics/ballistics.js';

const REFERENCE_FLICK = 1.3; // m/s, a relaxed index-finger flick

/**
 * Convert a fingertip strike into a launch.
 *
 * Direction comes from the finger's travel and from where it met the ball. Striking
 * below centre lofts the shot, striking above flattens it. Raw finger speed varies far
 * more than shot speed can, so `assist` compresses the power curve around a hoop-length
 * shot; at 0 speed maps straight through.
 *
 * All vectors arena-local. `tipVel` in local m/s, `scale` converts to real speed.
 */
export function flickLaunch(ball, tip, tipVel, { g, scale, assist, sensitivity }) {
  const speed = Math.hypot(tipVel.x, tipVel.y, tipVel.z) * scale;
  let nx = ball.x - tip.x, ny = ball.y - tip.y, nz = ball.z - tip.z;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  const vh = Math.hypot(tipVel.x, tipVel.z), nh = Math.hypot(nx, nz);
  let dx = (vh > 1e-4 ? tipVel.x / vh : 0) * 0.65 + (nh > 0.05 ? nx / nh : 0) * 0.35;
  let dz = (vh > 1e-4 ? tipVel.z / vh : 0) * 0.65 + (nh > 0.05 ? nz / nh : 0) * 0.35;
  const dl = Math.hypot(dx, dz);
  if (dl < 1e-3) return null;
  dx /= dl; dz /= dl;

  const h = HOOP.center;
  const hx = h.x - ball.x, hz = h.z - ball.z, hd = Math.hypot(hx, hz) || 1;
  const facing = (dx * hx + dz * hz) / hd;
  if (facing > 0.9) {
    const k = assist * 0.55;
    dx += (hx / hd - dx) * k; dz += (hz / hd - dz) * k;
    const l = Math.hypot(dx, dz); dx /= l; dz /= l;
  }
  const loft = Math.min(1.36, Math.max(0.75, 1.08 + ny * 0.4 + Math.atan2(tipVel.y, vh || 1e-4) * 0.12));
  const ref = velocityForAngle(ball, h, loft, g) ?? velocityForAngle(ball, h, 1.3, g);
  const refSpeed = ref ? Math.hypot(ref.x, ref.y, ref.z) : Math.sqrt(g * hd) * 1.4;
  const curve = 1 - 0.68 * assist;
  const power = refSpeed * ((speed * sensitivity) / REFERENCE_FLICK) ** curve;
  const c = Math.cos(loft) * power;
  // Brushing up the back of the ball spins it backwards; brushing across bends it.
  const spin = (power / BALL.radius) * 0.22;
  const side = (tipVel.x * nz - tipVel.z * nx) / (vh || 1);
  return {
    vel: { x: dx * c, y: Math.sin(loft) * power, z: dz * c },
    ang: { x: -dz * spin, y: side * spin * 0.6, z: dx * spin },
    speed, loft, contact: { x: nx, y: ny, z: nz },
  };
}
