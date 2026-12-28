import {
  CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Raycaster, ShaderMaterial, SRGBColorSpace, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FONT } from '../arena/Displays.js';

export const PX = { w: 1280, h: 880 };
const WIDTH = 0.44, HEIGHT = (WIDTH * PX.h) / PX.w, UNIT = WIDTH / PX.w;
const a = new Vector3(), b = new Vector3(), inv = new Matrix4();
const ray = new Raycaster();

/**
 * A floating panel drawn to one canvas, with a separate highlight quad so hovering and
 * pressing never re-upload the texture. Works with fingertips, rays and the mouse.
 *
 * Widgets: { type: 'button'|'toggle'|'choice'|'slider'|'text'|'stat', x, y, w, h, ... }
 */
export class Panel {
  constructor(audio) {
    this.audio = audio;
    this.group = new Group(); this.group.visible = false;
    this.canvas = document.createElement('canvas'); this.canvas.width = PX.w; this.canvas.height = PX.h;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace; this.texture.anisotropy = 8; this.texture.minFilter = LinearMipmapLinearFilter; this.texture.magFilter = LinearFilter;
    const slab = new Mesh(new RoundedBoxGeometry(WIDTH + 0.016, HEIGHT + 0.016, 0.009, 4, 0.0044), new MeshStandardMaterial({ color: '#0b161a', roughness: 0.3, metalness: 0.2, transparent: true, opacity: 0.93 }));
    slab.position.z = -0.0055; slab.renderOrder = 10;
    this.slabMaterial = slab.material;
    this.face = new Mesh(new PlaneGeometry(WIDTH, HEIGHT), new MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }));
    this.face.renderOrder = 11;
    this.glow = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uSize: { value: new Vector2() }, uPress: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform vec2 uSize; uniform float uPress;
void main(){ vec2 p = (vUv - 0.5) * uSize; vec2 q = abs(p) - uSize * 0.5 + 18.0; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 18.0;
float line = 1.0 - smoothstep(1.0, 3.5, abs(d + 3.0)); float fill = 1.0 - smoothstep(-2.0, 0.0, d);
gl_FragColor = vec4(vec3(1.0, 0.83, 0.55), max(line * 0.95, fill * (0.08 + 0.3 * uPress))); }`,
    }));
    this.glow.position.z = 0.0008; this.glow.renderOrder = 12; this.glow.visible = false;
    this.group.add(slab, this.face, this.glow);
    this.pointers = new Map();
    this.widgets = []; this.page = null; this.open = false; this.fade = 0; this.signature = '';
  }

  show(page) { this.page = page; this.open = true; this.signature = ''; this.guard = 0.25; this.redraw(); }
  hide() { this.open = false; this.page = null; this.pointers.clear(); this.glow.visible = false; }

  update(dt) {
    this.guard = Math.max(0, (this.guard ?? 0) - dt);
    this.fade += ((this.open ? 1 : 0) - this.fade) * Math.min(1, dt * 14);
    this.group.visible = this.open || this.fade > 0.03;
    this.face.material.opacity = this.fade; this.slabMaterial.opacity = 0.93 * this.fade;
    this.group.scale.setScalar(0.94 + 0.06 * this.fade);
    if (this.open) this.redraw();
    let hot = null, press = 0;
    for (const p of this.pointers.values()) if (p.over) { hot = p.over; press = Math.max(press, p.down ? 1 : p.near ?? 0); }
    this.glow.visible = !!hot && this.open;
    if (hot) {
      const u = this.glow.material.uniforms; u.uSize.value.set(hot.w + 8, hot.h + 8); u.uPress.value = press;
      this.glow.scale.set((hot.w + 8) * UNIT, (hot.h + 8) * UNIT, 1);
      this.glow.position.set((hot.x + hot.w / 2) * UNIT - WIDTH / 2, HEIGHT / 2 - (hot.y + hot.h / 2) * UNIT, 0.0008);
    }
  }

  // --------------------------------------------------------------- pointers

  #hit(x, y) { // local metres
    const px = (x + WIDTH / 2) / UNIT, py = (HEIGHT / 2 - y) / UNIT;
    if (px < 0 || py < 0 || px > PX.w || py > PX.h) return null;
    const w = this.widgets.find((k) => k.active && px >= k.x && px <= k.x + k.w && py >= k.y && py <= k.y + k.h);
    return { px, py, w };
  }

  /**
   * Fingertip contact. A press needs the tip to start in front of the face and push through it.
   * @returns {boolean} the finger is close enough that the hand should not do anything else
   */
  poke(id, tip) {
    if (!this.open) return false;
    this.group.updateWorldMatrix(true, false);
    a.copy(tip).applyMatrix4(inv.copy(this.group.matrixWorld).invert());
    const st = this.#pointer(id), z = a.z - 0.006; // fingertip pad radius
    const hit = this.#hit(a.x, a.y);
    if (!hit || z > 0.09 || z < -0.06) { this.#leave(st); return !!hit && z < 0.12 && z > -0.1; }
    const near = Math.max(0, 1 - z / 0.05);
    if (z > 0.012) st.armed = true;
    this.#hover(st, hit.w, near);
    if (!st.down && st.armed && z <= 0) { st.armed = false; this.#press(st, hit); }
    else if (st.down) { this.#drag(st, hit); if (z > 0.008) this.#release(st); }
    return true;
  }

  /** @returns {number|null} distance to the panel if the ray meets it */
  point(id, origin, dir, pressed) {
    if (!this.open) return null;
    this.group.updateWorldMatrix(true, true);
    ray.set(origin, b.copy(dir).normalize());
    const h = ray.intersectObject(this.face, false)[0];
    const st = this.#pointer(id);
    if (!h) { if (!st.down) this.#leave(st); st.wasPressed = pressed; if (!pressed) this.#release(st); return null; }
    a.copy(h.point).applyMatrix4(inv.copy(this.group.matrixWorld).invert());
    const hit = this.#hit(a.x, a.y);
    if (hit) {
      this.#hover(st, hit.w, 0);
      if (pressed && !st.wasPressed) this.#press(st, hit); else if (pressed) this.#drag(st, hit);
    }
    if (!pressed) this.#release(st);
    st.wasPressed = pressed;
    return h.distance;
  }

  forget(id) { this.pointers.delete(id); }
  #pointer(id) { if (!this.pointers.has(id)) this.pointers.set(id, { over: null, down: false, armed: false }); return this.pointers.get(id); }
  #hover(st, w, near) { if (w !== st.over && !st.down) { st.over = w ?? null; if (w) this.audio.play('hover', { gain: 0.18 }); } st.near = near * 0.4; }
  #leave(st) { if (!st.down) st.over = null; else this.#release(st); st.armed = false; }
  #press(st, hit) {
    if (!hit.w || this.guard > 0) return;
    st.down = true; st.over = hit.w; st.pressed = hit.w;
    this.audio.play('click', { gain: 0.6 });
    this.onPress?.();
    const w = hit.w;
    if (w.type === 'slider') this.#drag(st, hit);
    else if (w.type === 'choice') { const i = Math.min(w.options.length - 1, Math.floor(((hit.px - w.x) / w.w) * w.options.length)); w.set(w.options[i][0]); }
    else if (w.type === 'toggle') w.set(!w.get());
    else w.press?.();
  }
  #drag(st, hit) {
    const w = st.pressed;
    if (w?.type !== 'slider') return;
    const t = Math.min(1, Math.max(0, (hit.px - w.x - 24) / (w.w - 48)));
    const v = Math.round((w.min + (w.max - w.min) * t) / w.step) * w.step;
    if (Math.abs(v - w.get()) > w.step / 2) w.set(+v.toFixed(4));
  }
  #release(st) { st.down = false; st.pressed = null; }

  // --------------------------------------------------------------- drawing

  redraw() {
    const def = this.page?.();
    if (!def) return;
    const sig = JSON.stringify(def, (k, v) => (typeof v === 'function' ? (k === 'get' ? v() : undefined) : v));
    this.widgets = def.widgets.map((w) => ({ ...w, active: ['button', 'toggle', 'choice', 'slider'].includes(w.type) && !w.disabled }));
    // Keep hover state pointing at the fresh widget objects.
    for (const p of this.pointers.values()) {
      if (p.over) p.over = this.widgets.find((w) => w.x === p.over.x && w.y === p.over.y && w.active) ?? null;
      if (p.pressed) p.pressed = this.widgets.find((w) => w.x === p.pressed.x && w.y === p.pressed.y && w.active) ?? null;
    }
    if (sig === this.signature) return;
    this.signature = sig;
    const { ctx: c } = this, { w: W, h: H } = PX;
    c.clearRect(0, 0, W, H);
    rr(c, 0, 0, W, H, 34); const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#12262d'); g.addColorStop(1, '#0a161a'); c.fillStyle = g; c.fill();
    c.textBaseline = 'middle'; c.textAlign = 'left';
    c.fillStyle = '#f6efdf'; c.font = `700 62px ${FONT}`; c.fillText(def.title, 48, 66);
    if (def.subtitle) { c.fillStyle = '#9db8bd'; c.font = `500 34px ${FONT}`; c.textAlign = 'right'; c.fillText(def.subtitle, W - (def.wide ? 48 : 176), 68); }
    c.fillStyle = '#c8963e'; c.fillRect(48, 112, W - 96, 3);
    for (const w of this.widgets) this.#widget(c, w);
    this.texture.needsUpdate = true;
  }

  #cap(c, x, y, w, h, on, tone) {
    rr(c, x, y + 5, w, h, 18); c.fillStyle = '#050b0d'; c.fill();
    const g = c.createLinearGradient(0, y, 0, y + h);
    if (on) { g.addColorStop(0, '#e0b05a'); g.addColorStop(1, '#bd8931'); } else if (tone === 'primary') { g.addColorStop(0, '#e2662a'); g.addColorStop(1, '#bd4513'); } else { g.addColorStop(0, '#24424b'); g.addColorStop(1, '#19323a'); }
    rr(c, x, y, w, h, 18); c.fillStyle = g; c.fill();
    rr(c, x + 1.5, y + 1.5, w - 3, h - 3, 17); c.strokeStyle = 'rgba(255,255,255,.13)'; c.lineWidth = 2; c.stroke();
  }

  #widget(c, w) {
    const cy = w.y + w.h / 2;
    c.textAlign = 'center'; c.globalAlpha = w.disabled ? 0.4 : 1;
    if (w.type === 'button') {
      this.#cap(c, w.x, w.y, w.w, w.h, w.on, w.tone);
      c.fillStyle = w.on ? '#1c1204' : '#fbf6ea';
      c.font = `700 ${w.size ?? 42}px ${FONT}`; c.fillText(w.label, w.x + w.w / 2, w.hint ? cy - 20 : cy + 2);
      if (w.hint) { c.font = `500 30px ${FONT}`; c.fillStyle = w.on ? '#3b2908' : w.tone === 'primary' ? '#ffe3d2' : '#a9c3c8'; c.fillText(w.hint, w.x + w.w / 2, cy + 30); }
    } else if (w.type === 'toggle') {
      const on = w.get();
      c.textAlign = 'left'; c.fillStyle = '#f6efdf'; c.font = `500 38px ${FONT}`; c.fillText(w.label, w.x + 14, cy);
      const tx = w.x + w.w - 122; rr(c, tx, cy - 28, 108, 56, 28); c.fillStyle = on ? '#c8963e' : '#1d3037'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 2; c.stroke();
      c.beginPath(); c.arc(on ? tx + 80 : tx + 28, cy, 21, 0, 7); c.fillStyle = '#fbf6ea'; c.fill();
    } else if (w.type === 'choice') {
      const v = w.get(), n = w.options.length, sw = w.w / n;
      rr(c, w.x, w.y, w.w, w.h, 18); c.fillStyle = '#0a1518'; c.fill();
      w.options.forEach(([id, label, hint], i) => {
        if (id === v) this.#cap(c, w.x + i * sw + 4, w.y + 3, sw - 8, w.h - 10, true);
        c.fillStyle = id === v ? '#1c1204' : '#cfdcde'; c.font = `700 ${w.size ?? 36}px ${FONT}`; c.fillText(label, w.x + (i + 0.5) * sw, hint ? cy - 17 : cy);
        if (hint) { c.font = `500 27px ${FONT}`; c.fillStyle = id === v ? '#3b2908' : '#8fabb0'; c.fillText(hint, w.x + (i + 0.5) * sw, cy + 24); }
      });
    } else if (w.type === 'slider') {
      const v = w.get(), t = Math.min(1, Math.max(0, (v - w.min) / (w.max - w.min))), x0 = w.x + 24, x1 = w.x + w.w - 24, ty = w.y + w.h - 20;
      c.textAlign = 'left'; c.fillStyle = '#f6efdf'; c.font = `500 36px ${FONT}`; c.fillText(w.label, w.x + 14, w.y + 20);
      c.textAlign = 'right'; c.fillStyle = '#e6b35c'; c.font = `700 36px ${FONT}`; c.fillText(w.format ? w.format(v) : `${Math.round(v * 100)}%`, w.x + w.w - 14, w.y + 20);
      rr(c, x0, ty - 7, x1 - x0, 14, 7); c.fillStyle = '#071013'; c.fill();
      rr(c, x0, ty - 7, Math.max(14, (x1 - x0) * t), 14, 7); c.fillStyle = '#c8963e'; c.fill();
      c.beginPath(); c.arc(x0 + (x1 - x0) * t, ty, 20, 0, 7); c.fillStyle = '#fbf6ea'; c.fill();
    } else if (w.type === 'text') {
      c.textAlign = w.align ?? 'left'; c.fillStyle = w.color ?? '#a9c3c8'; c.font = `${w.bold ? 700 : 500} ${w.size ?? 34}px ${FONT}`;
      const x = w.align === 'center' ? w.x + w.w / 2 : w.x;
      wrap(c, w.text, w.w).forEach((l, i) => c.fillText(l, x, w.y + (w.size ?? 34) * (0.6 + i * 1.25)));
    } else if (w.type === 'stat') {
      rr(c, w.x, w.y, w.w, w.h, 18); c.fillStyle = 'rgba(255,255,255,.045)'; c.fill();
      c.fillStyle = w.hot ? '#ffb347' : '#fbf6ea'; c.font = `700 ${w.size ?? 72}px ${FONT}`; c.fillText(w.value, w.x + w.w / 2, w.y + w.h * 0.42);
      c.fillStyle = '#9db8bd'; c.font = `500 30px ${FONT}`; c.fillText(w.label, w.x + w.w / 2, w.y + w.h * 0.8);
    }
    c.globalAlpha = 1;
  }
}

function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); }
function wrap(c, text, width) {
  const out = []; let line = '';
  for (const word of text.split(' ')) { const t = line ? `${line} ${word}` : word; if (c.measureText(t).width > width && line) { out.push(line); line = word; } else line = t; }
  if (line) out.push(line);
  return out;
}
