import { Matrix4, Quaternion, Vector3 } from 'three';

/** WebXR joint order. */
export const JOINTS = [
  'wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip',
];
export const J = { wrist: 0, thumbTip: 4, indexMCP: 6, indexTip: 9, middleMCP: 11, middleTip: 14, ringTip: 19, pinkyMCP: 21, pinkyTip: 24 };

/** Bones used both for collision capsules and for the passthrough occluder: [a, b, radius]. */
export const BONES = [
  [4, 3, 0.0085], [3, 2, 0.0095], [2, 1, 0.012],
  [9, 8, 0.0072], [8, 7, 0.0078], [7, 6, 0.0088],
  [14, 13, 0.0074], [13, 12, 0.008], [12, 11, 0.009],
  [19, 18, 0.007], [18, 17, 0.0076], [17, 16, 0.0086],
  [24, 23, 0.0062], [23, 22, 0.0068], [22, 21, 0.0076],
  [6, 0, 0.0125], [11, 0, 0.0135], [16, 0, 0.013], [21, 0, 0.012],
];

const a = new Vector3(), b = new Vector3(), c = new Vector3(), m = new Matrix4();

/** One tracked hand, in both world space and arena-local space. */
export class HandModel {
  constructor(side) {
    this.side = side; // 'left' | 'right'
    this.world = Array.from({ length: 25 }, () => new Vector3());
    this.local = Array.from({ length: 25 }, () => new Vector3());
    this.prevWorld = Array.from({ length: 25 }, () => new Vector3());
    this.raw = new Float32Array(25 * 16);
    this.radii = new Float32Array(25);
    this.tracked = false;
    this.stable = 0;     // seconds of uninterrupted tracking
    this.lost = 0;       // seconds since tracking dropped
    this.jumped = false; // implausible motion this frame
    this.palmNormal = new Vector3();
    this.palm = new Vector3();
    this.basis = new Quaternion();
    this.pinchPoint = new Vector3();
    this.pinchLocal = new Vector3();
    this.aperture = 1;
    this.indexAperture = 1;
    this.finger = J.indexTip;
    this.ray = { origin: new Vector3(), dir: new Vector3(0, 0, -1), valid: false };
  }

  /** @returns {boolean} whether this frame carried a full set of joints */
  read(frame, source, ref, dt) {
    const hand = source?.hand;
    let ok = false;
    if (hand && frame) {
      try {
        if (!this.spaces || this.spacesFor !== hand) { this.spaces = JOINTS.map((n) => hand.get(n)); this.spacesFor = hand; }
        if (frame.fillPoses) ok = frame.fillPoses(this.spaces, ref, this.raw);
        else {
          ok = true;
          for (let i = 0; i < 25 && ok; i++) {
            const p = frame.getJointPose(this.spaces[i], ref);
            if (p) this.raw.set(p.transform.matrix, i * 16); else ok = false;
          }
        }
      } catch { ok = false; }
    }
    if (ok) for (let i = 0; i < 400; i++) if (!Number.isFinite(this.raw[i])) { ok = false; break; }
    this.jumped = false;
    if (!ok) { this.tracked = false; this.stable = 0; this.lost += dt; return false; }

    const fresh = !this.tracked;
    let fastest = 0;
    for (let i = 0; i < 25; i++) {
      this.prevWorld[i].copy(this.world[i]);
      this.world[i].fromArray(this.raw, i * 16 + 12);
      if (!fresh) fastest = Math.max(fastest, this.world[i].distanceToSquared(this.prevWorld[i]));
    }
    if (fresh) for (let i = 0; i < 25; i++) this.prevWorld[i].copy(this.world[i]);
    else if (Math.sqrt(fastest) > 9 * Math.max(dt, 0.008)) this.jumped = true;
    this.tracked = true; this.lost = 0;
    this.stable = this.jumped ? 0 : this.stable + dt;
    this.#derive();
    return true;
  }

  #derive() {
    const w = this.world;
    // Palm normal from bone positions, so it does not depend on per-device joint orientation.
    a.subVectors(w[J.indexMCP], w[J.wrist]); b.subVectors(w[J.pinkyMCP], w[J.wrist]);
    this.palmNormal.crossVectors(a, b).normalize();
    if (this.side === 'left') this.palmNormal.negate();
    this.palm.copy(w[J.wrist]).add(w[J.middleMCP]).multiplyScalar(0.5);
    a.subVectors(w[J.middleMCP], w[J.wrist]).normalize();        // forward
    b.copy(this.palmNormal).negate();                             // up
    c.crossVectors(b, a.clone().negate()).normalize();            // right
    b.crossVectors(a.clone().negate(), c).normalize();
    m.makeBasis(c, b, a.clone().negate());
    this.basis.setFromRotationMatrix(m);
    const di = w[J.thumbTip].distanceTo(w[J.indexTip]);
    const dm = w[J.thumbTip].distanceTo(w[J.middleTip]);
    this.indexAperture = di;
    this.finger = dm < di - 0.006 ? J.middleTip : J.indexTip;
    this.aperture = Math.min(di, dm);
    this.pinchPoint.copy(w[J.thumbTip]).add(w[this.finger]).multiplyScalar(0.5);
  }

  toLocal(inverse) {
    for (let i = 0; i < 25; i++) this.local[i].copy(this.world[i]).applyMatrix4(inverse);
    this.pinchLocal.copy(this.pinchPoint).applyMatrix4(inverse);
  }

  palmFacing(head) {
    a.subVectors(head, this.palm).normalize();
    return this.palmNormal.dot(a) > 0.62;
  }
}
