import { CylinderGeometry, IcosahedronGeometry, InstancedMesh, DynamicDrawUsage } from 'three';
import { NET } from '../physics/NetSim.js';

const CORD = 0.00062;

/** Draws the simulated net as instanced cord segments and knots: two draw calls. */
export class NetView {
  constructor(net, material) {
    this.net = net;
    this.strands = new InstancedMesh(new CylinderGeometry(1, 1, 1, 6, 1, true), material, net.linkCount);
    this.knots = new InstancedMesh(new IcosahedronGeometry(CORD * 1.75, 1), material, net.count);
    for (const m of [this.strands, this.knots]) { m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.matrixAutoUpdate = false; }
    this.wasAsleep = false;
    this.knots.instanceMatrix.array.fill(0);
    for (let i = 0; i < net.count; i++) { const a = this.knots.instanceMatrix.array; a[i * 16] = a[i * 16 + 5] = a[i * 16 + 10] = i < NET.cols ? 1.25 : 1; a[i * 16 + 15] = 1; }
    this.update(true);
  }

  update(force = false) {
    const { net } = this;
    if (net.asleep && this.wasAsleep && !force) return;
    this.wasAsleep = net.asleep;
    const p = net.pos, m = this.strands.instanceMatrix.array, k = this.knots.instanceMatrix.array;
    for (let i = 0; i < net.linkCount; i++) {
      const a = net.links[i * 2] * 3, b = net.links[i * 2 + 1] * 3, o = i * 16;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
      const l = Math.hypot(dx, dy, dz) || 1e-6, ux = dx / l, uy = dy / l, uz = dz / l;
      // Any frame around the strand axis will do; a thin cord has no visible roll.
      let sx = uz, sy = 0, sz = -ux; const sl = Math.hypot(sx, sz) || 1e-6; sx /= sl; sz /= sl;
      const tx = sy * uz - sz * uy, ty = sz * ux - sx * uz, tz = sx * uy - sy * ux;
      m[o] = sx * CORD; m[o + 1] = 0; m[o + 2] = sz * CORD; m[o + 3] = 0;
      m[o + 4] = dx; m[o + 5] = dy; m[o + 6] = dz; m[o + 7] = 0;
      m[o + 8] = -tx * CORD; m[o + 9] = -ty * CORD; m[o + 10] = -tz * CORD; m[o + 11] = 0;
      m[o + 12] = p[a] + dx / 2; m[o + 13] = p[a + 1] + dy / 2; m[o + 14] = p[a + 2] + dz / 2; m[o + 15] = 1;
    }
    for (let i = 0; i < net.count; i++) { k[i * 16 + 12] = p[i * 3]; k[i * 16 + 13] = p[i * 3 + 1]; k[i * 16 + 14] = p[i * 3 + 2]; }
    this.strands.instanceMatrix.needsUpdate = true;
    this.knots.instanceMatrix.needsUpdate = true;
  }
}
