import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { FONT } from '../arena/Displays.js';

/** Short floating captions above the hoop ("+3 SWISH", "3", "GO"). Two pooled quads. */
export class Toasts {
  constructor(parent) {
    this.items = Array.from({ length: 3 }, () => {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 160;
      const texture = new CanvasTexture(canvas); texture.colorSpace = SRGBColorSpace;
      const mesh = new Mesh(new PlaneGeometry(0.16, 0.05), new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }));
      mesh.visible = false; mesh.renderOrder = 8; parent.add(mesh);
      return { canvas, ctx: canvas.getContext('2d'), texture, mesh, t: 9, life: 1 };
    });
    this.i = 0; this.fit = 1; // smaller relative to a big hoop
  }
  show(text, { sub = '', color = '#fff1d6', y = 0.345, z = -0.03, life = 1.1, size = 1, fit = false } = {}) {
    const k = this.items[this.i = (this.i + 1) % this.items.length], { ctx: c } = k;
    c.clearRect(0, 0, 512, 160); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    let px = sub ? 84 : 112; c.font = `700 ${px}px ${FONT}`;
    if (fit) while (c.measureText(text).width > 480) c.font = `700 ${px -= 4}px ${FONT}`;
    c.strokeStyle = 'rgba(6,14,17,.85)'; c.lineWidth = 14; c.fillStyle = color;
    const ty = sub ? 56 : 84; c.strokeText(text, 256, ty); c.fillText(text, 256, ty);
    if (sub) { c.font = `700 44px ${FONT}`; c.lineWidth = 10; c.strokeText(sub, 256, 126); c.fillStyle = '#ffb347'; c.fillText(sub, 256, 126); }
    k.texture.needsUpdate = true; k.t = 0; k.life = life; k.y = y; k.size = size; k.mesh.position.set(0, y, z); k.mesh.visible = true;
  }
  update(dt) {
    for (const k of this.items) {
      if (!k.mesh.visible) continue;
      k.t += dt; const f = k.t / k.life;
      if (f >= 1) { k.mesh.visible = false; continue; }
      k.mesh.position.y = k.y + 0.03 * (1 - (1 - f) ** 2);
      k.mesh.material.opacity = Math.min(1, f * 12) * (1 - Math.max(0, (f - 0.65) / 0.35));
      k.mesh.scale.setScalar(k.size * this.fit * (0.85 + 0.15 * Math.min(1, f * 9)));
    }
  }
}
