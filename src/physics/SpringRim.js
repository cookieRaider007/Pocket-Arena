import { HOOP, STEP } from '../core/layout.js';

/** Where the ring is bolted to the backboard: it tips about this line. */
export const HINGE = { y: HOOP.center.y - 0.0025, z: HOOP.center.z - HOOP.radius - 0.008 };
const REACH = HOOP.center.z + HOOP.radius - HINGE.z; // hinge to the front of the ring

const FREQ = 7.5, DAMP = 0.11, GIVE = 5; // Hz at miniature size, damping ratio, turn per unit of ball speed change
const DOWN = 0.3, UP = 0.05; // radians: about 17 degrees down, and a hard stop just above level

/**
 * A breakaway ring: a ball that hits it tips it down on a sprung hinge, and it snaps back and shivers.
 * The ring is moved by script and pushes balls through Rapier, so the spring can never blow up.
 */
export class SpringRim {
  constructor() { this.reset(); }

  reset() { this.angle = 0; this.prev = 0; this.speed = 0; }

  get moving() { return this.angle !== 0 || this.speed !== 0; }

  /** A larger ring swings more slowly, as a heavier one would. */
  static slow(scale) { return scale ** 0.3; }

  /**
   * @param {number} dvy how much the ring changed the ball's vertical speed, arena-local; positive when the ball bounced up
   * @param {number} z where along the ring
   * @returns {number} the turn it added, radians per second
   */
  hit(dvy, z, scale) {
    const k = Math.sqrt(scale);
    if (Math.abs(dvy) * k < 0.3) return 0; // a ball rolling round or resting does not shake it
    const lever = Math.min(1, Math.max(0.1, (z - HINGE.z) / REACH));
    const turn = (dvy * k * lever * GIVE) / SpringRim.slow(scale);
    this.speed += turn;
    return turn;
  }

  step(scale) {
    this.prev = this.angle;
    if (!this.moving) return false;
    const w = (FREQ * Math.PI * 2) / SpringRim.slow(scale);
    this.speed += (-w * w * this.angle - 2 * DAMP * w * this.speed) * STEP;
    this.angle += this.speed * STEP;
    if (this.angle > DOWN) { this.angle = DOWN; this.speed = Math.min(0, this.speed); }
    if (this.angle < -UP) { this.angle = -UP; this.speed = Math.abs(this.speed) * 0.4; } // clacks against its stop
    if (Math.abs(this.angle) < 4e-4 && Math.abs(this.speed) < 0.02) { this.angle = 0; this.speed = 0; }
    return true;
  }

  /** How far the ring has dropped at depth z. */
  drop(z) { return Math.sin(this.angle) * (z - HINGE.z); }
}
