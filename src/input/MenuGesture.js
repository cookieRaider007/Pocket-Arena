/**
 * Left-hand menu gesture: palm facing the player plus two deliberate pinches.
 * Raising or turning the hand never does anything on its own.
 */
export class MenuGesture {
  constructor(opts = {}) {
    this.window = opts.window ?? 0.5;   // both pinches must land inside this many seconds
    this.cooldown = opts.cooldown ?? 1.5;
    this.maxPinch = 0.3;                // a long pinch is a grab (or the system gesture), not a tap
    this.reset();
    this.cool = 0;
  }
  reset() { this.first = -1; this.downAt = -1; this.facingFor = 0; this.pinched = false; }

  /** @returns {boolean} true on the frame the gesture completes */
  update(t, dt, { tracked, palmFacing, aperture, busy }) {
    this.cool = Math.max(0, this.cool - dt);
    if (!tracked || busy || !palmFacing) { this.reset(); return false; }
    this.facingFor += dt;
    const was = this.pinched;
    this.pinched = was ? aperture < 0.03 : aperture < 0.016;
    if (this.first >= 0 && t - this.first > this.window) this.first = -1;
    // The palm must already have been facing you before the first pinch.
    if (this.facingFor < 0.2 || this.cool > 0) { if (!this.pinched) this.downAt = -1; return false; }
    if (this.pinched && !was) this.downAt = t;
    if (!this.pinched && was && this.downAt >= 0) {
      const tap = t - this.downAt < this.maxPinch;
      const second = this.first >= 0;
      if (tap && second) { this.first = -1; this.downAt = -1; this.cool = this.cooldown; return true; }
      this.first = tap ? this.downAt : -1;
      this.downAt = -1;
    }
    return false;
  }
}
