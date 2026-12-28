import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';

/** Optional diagnostics, drawn twice a second beside the arena. */
export class DevPanel {
  constructor(parent) {
    this.canvas = document.createElement('canvas'); this.canvas.width = 640; this.canvas.height = 640;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new CanvasTexture(this.canvas); this.texture.colorSpace = SRGBColorSpace;
    this.mesh = new Mesh(new PlaneGeometry(0.24, 0.24), new MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }));
    this.mesh.position.set(-0.52, 0.25, -0.12); this.mesh.rotation.y = 0.45; this.mesh.visible = false; parent.add(this.mesh);
    this.frames = []; this.timer = 0; this.lines = [];
    this.fps = 0; this.worst = 0; this.cpu = 0;
  }
  /** @param {number} ms wall time since the last frame @param {number} cpu script time this frame */
  sample(ms, cpu) {
    this.frames.push(ms); if (this.frames.length > 90) this.frames.shift();
    this.cpu += (cpu - this.cpu) * 0.05;
  }
  update(dt, visible, info) {
    this.mesh.visible = visible;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.5;
    const n = this.frames.length || 1, avg = this.frames.reduce((a, b) => a + b, 0) / n;
    this.fps = avg ? 1000 / avg : 0; this.worst = Math.max(0, ...this.frames);
    if (!visible) return;
    const d = info();
    this.lines = [
      ['FPS', `${this.fps.toFixed(0)}  (${avg.toFixed(1)} ms, worst ${this.worst.toFixed(1)})`], ['Script time', `${this.cpu.toFixed(2)} ms`],
      ['Draw calls', d.calls], ['Triangles', d.triangles.toLocaleString('en-US')], ['Physics bodies', `${d.active} awake, ${d.balls} balls`],
      ['Input', d.input], ['Left hand', d.left], ['Right hand', d.right], ['Session', d.session], ['Quality', d.quality], ['Features', d.features],
    ];
    const c = this.ctx; c.clearRect(0, 0, 640, 640); c.fillStyle = 'rgba(6,14,17,.88)'; c.beginPath(); c.roundRect(0, 0, 640, 640, 24); c.fill();
    c.textBaseline = 'top';
    let y = 24;
    for (const [k, v] of this.lines) {
      c.font = '500 25px ui-monospace, Menlo, Consolas, monospace'; c.fillStyle = '#7fb6bd'; c.fillText(k, 24, y); c.fillStyle = '#f6efdf';
      const words = String(v).split(' '); let line = '';
      for (const q of words) { if (c.measureText(`${line} ${q}`).width > 380) { c.fillText(line, 236, y); y += 32; line = q; } else line = line ? `${line} ${q}` : q; }
      c.fillText(line, 236, y); y += 46;
    }
    this.texture.needsUpdate = true;
  }
}
