import { Plane, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { ARENA, BALL, FLICK_TEE, MENU_BUTTON } from '../core/layout.js';
import { G } from '../physics/PhysicsWorld.js';
import { AssistedAim } from '../shooting/AssistedAim.js';
import { flickLaunch } from '../shooting/FingerFlick.js';
import { backspin } from './HandInteractor.js';
import { ReleaseEstimator } from './ReleaseEstimator.js';

const v = new Vector3(), w = new Vector3(), right = new Vector3(), fwd = new Vector3();
const IDENT = new Quaternion();
const AIM_SPOT = new Vector3(0.0, ARENA.floorY + 0.14, 0.26);

/**
 * Mouse and touch for desktop testing and phone preview. Inactive inside XR: it never
 * feeds or imitates hand tracking.
 */
export class DesktopInput {
  constructor(el, camera, app) {
    this.el = el; this.camera = camera; this.app = app;
    this.enabled = false; this.ndc = new Vector2(); this.ray = new Raycaster(); this.plane = new Plane();
    this.orbit = { yaw: 0, pitch: 0.5, dist: 0.98, tx: 0, ty: 0.16, tz: 0 };
    this.view = { ...this.orbit };
    this.ball = null; this.kind = null; this.down = false; this.touches = new Map(); this.pos = new Vector3(); this.quat = new Quaternion();
    this.est = new ReleaseEstimator(); this.aim = new AssistedAim(); this.last = new Vector2();
    const on = (t, f, o) => el.addEventListener(t, f, o);
    on('pointerdown', (e) => this.#down(e)); on('pointermove', (e) => this.#move(e));
    on('pointerup', (e) => this.#up(e)); on('pointercancel', (e) => this.#up(e));
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => { if (!this.enabled) return; e.preventDefault(); this.#zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    window.addEventListener('keydown', (e) => this.#key(e));
  }

  get holding() { return !!this.ball; }
  #zoom(k) { this.orbit.dist = Math.min(1.8, Math.max(0.4, this.orbit.dist * k)); }

  #aimRay(e) {
    const r = this.el.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
  }

  #down(e) {
    if (!this.enabled) return;
    this.el.setPointerCapture?.(e.pointerId);
    this.touches.set(e.pointerId, new Vector2(e.clientX, e.clientY));
    if (this.touches.size === 2) { if (this.ball) this.cancel(); const [a, b] = this.touches.values(); this.pinch = a.distanceTo(b); return; }
    this.down = true; this.kind = null; this.last.set(e.clientX, e.clientY); this.#aimRay(e);
    const { app } = this;
    if (app.panel.open && app.panel.point('mouse', this.ray.ray.origin, this.ray.ray.direction, true) !== null) { this.kind = 'ui'; return; }
    if (app.placement.active) return;
    // The arena is unscaled and unrotated outside XR, so world and arena space match.
    const o = this.ray.ray, M = MENU_BUTTON;
    if (o.distanceToPoint(v.copy(app.view.menuButton.position)) < M.r + 0.005 && app.view.menuButton.visible) { app.toggleMenu(); this.kind = 'ui'; return; }
    if (e.button !== 0 || app.paused) return;
    let best = null, near = BALL.radius * (e.pointerType === 'touch' ? 2.2 : 1.45);
    for (const b of app.sim.balls) {
      if (b.state === 'pool' || b.held) continue;
      const d = o.distanceToPoint(v.copy(b.pos));
      if (d < near) { near = d; best = b; }
    }
    const mode = app.shotMode;
    if (mode === 'flick') { this.kind = 'flick'; this.tip = null; return; }
    if (!best) return;
    app.sim.grab(best, this, G.HAND_R);
    this.ball = best; this.quat.copy(best.quat); this.pos.copy(best.pos); this.est.reset();
    if (mode === 'assisted') { this.kind = 'aim'; this.aimYaw = 0; this.aimPitch = 0; this.aim.begin({ x: 0, y: 0, z: -1 }); } else {
      this.kind = 'throw';
      this.camera.getWorldDirection(fwd);
      this.plane.setFromNormalAndCoplanarPoint(fwd, v.copy(best.pos).setY(Math.max(best.pos.y, 0.1)));
    }
  }

  #move(e) {
    if (!this.enabled) return;
    const t = this.touches.get(e.pointerId);
    if (this.touches.size === 2 && t) {
      t.set(e.clientX, e.clientY); const [a, b] = this.touches.values(); const d = a.distanceTo(b);
      if (this.pinch) this.#zoom(this.pinch / d); this.pinch = d; return;
    }
    this.#aimRay(e);
    const dx = e.clientX - this.last.x, dy = e.clientY - this.last.y; this.last.set(e.clientX, e.clientY);
    const { app } = this;
    if (this.kind === 'ui' || !this.down) { app.panel.point('mouse', this.ray.ray.origin, this.ray.ray.direction, this.down && this.kind === 'ui'); return; }
    if (this.kind === 'aim') { this.aimYaw -= dx * 0.0022; this.aimPitch -= dy * 0.0026; } else if (this.kind === 'flick') this.#flick(e.timeStamp / 1000); else if (!this.kind) {
      this.orbit.yaw -= dx * 0.005; this.orbit.pitch = Math.min(1.45, Math.max(0.05, this.orbit.pitch + dy * 0.005));
    }
  }

  #flick(t) {
    this.camera.getWorldDirection(fwd);
    this.plane.setFromNormalAndCoplanarPoint(fwd, v.copy(this.app.sim.slots[0] ?? FLICK_TEE));
    if (!this.ray.ray.intersectPlane(this.plane, w)) return;
    const { sim, store } = this.app, prev = this.tip;
    this.tip = { p: w.clone(), t };
    if (!prev || t - prev.t < 0.002) return;
    const b = sim.balls.find((k) => k.state === 'parked' && k.serveT >= 1 && k.slot.guarded);
    if (!b) return;
    const seg = w.clone().sub(prev.p), len = seg.length(), dt = t - prev.t;
    const s = len ? Math.min(1, Math.max(0, v.copy(b.pos).sub(prev.p).dot(seg) / (len * len))) : 0;
    if (v.copy(prev.p).addScaledVector(seg, s).distanceTo(b.pos) > BALL.radius * 1.1 || len / dt < 0.3) return;
    // Upward swipes drive the ball away from the camera.
    right.setFromMatrixColumn(this.camera.matrixWorld, 0); fwd.setY(0).normalize();
    const vx = seg.dot(right) / dt, vy = seg.y / dt;
    if (vy < 0.1) return;
    const vel = right.clone().multiplyScalar(vx).addScaledVector(fwd, vy);
    const tip = { x: b.pos.x - fwd.x * 0.02, y: b.pos.y - 0.004, z: b.pos.z - fwd.z * 0.02 };
    const { flickAssist, sensitivity } = store.settings;
    const shot = flickLaunch(b.pos, tip, vel, { g: sim.physics.g, scale: 1, assist: this.app.bigBall ? 0 : flickAssist, sensitivity: sensitivity * 0.8 });
    if (shot) { b.blockedHands = 0; sim.release(b, shot.vel, shot.ang, 'flick'); this.app.audio.play('grab', { gain: 0.6 }); this.kind = 'done'; }
  }

  #up(e) {
    this.touches.delete(e.pointerId); this.pinch = 0;
    if (!this.enabled) return;
    if (this.kind === 'ui') { this.#aimRay(e); this.app.panel.point('mouse', this.ray.ray.origin, this.ray.ray.direction, false); }
    if (this.ball) this.#shoot();
    this.down = false; this.kind = null;
  }

  #shoot() {
    const { sim, store } = this.app, b = this.ball;
    this.ball = null;
    if (b.holder !== this) return;
    if (this.kind === 'aim') {
      const a = this.aim.velocity; this.aim.end();
      sim.release(b, a ? { ...a } : { x: 0, y: 0, z: 0 }, a ? backspin(a, 26) : { x: 0, y: 0, z: 0 }, a ? 'assisted' : 'drop');
      return;
    }
    const r = this.est.estimate({ spike: 14, deadzone: 0.12 }), s = store.settings;
    this.camera.getWorldDirection(fwd).setY(0).normalize();
    // A mouse has no depth, so swiping up also throws away from you.
    r.vel.addScaledVector(fwd, Math.max(0, r.vel.y) * 0.75).multiplyScalar(0.9 * s.sensitivity);
    if (r.vel.length() > s.limit) r.vel.setLength(s.limit);
    sim.release(b, r.vel, backspin(r.vel, 18), 'natural');
  }

  cancel() { if (this.ball?.holder === this) this.app.sim.release(this.ball, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 'drop'); this.ball = null; this.kind = null; this.aim.end(); }

  update(t, dt) {
    const { app } = this;
    if (this.ball && this.ball.holder !== this) this.ball = null;
    if (this.ball) {
      const k = 1 - Math.exp(-dt * 26);
      if (this.kind === 'aim') {
        this.pos.lerp(AIM_SPOT, k);
        const c = Math.cos(this.aimPitch);
        this.aim.update(this.pos, { x: -Math.sin(this.aimYaw) * c, y: Math.sin(this.aimPitch), z: -Math.cos(this.aimYaw) * c }, app.store.settings.assist, app.sim.physics.g);
      } else if (this.ray.ray.intersectPlane(this.plane, w)) {
        w.y = Math.max(w.y, ARENA.floorY + BALL.radius * 1.1);
        this.pos.lerp(w, Math.min(1, k * 1.6));
        this.est.push(t, this.pos, IDENT, true);
      }
      app.sim.moveHeld(this.ball, this.pos, this.quat);
    }
    const s = this.view, o = this.orbit, k = 1 - Math.exp(-dt * 9);
    for (const i in o) s[i] += (o[i] - s[i]) * k;
    // Step back on narrow screens until the full width of the arena fits.
    const fit = 0.25 + (ARENA.width / 2 + 0.015) / (Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect);
    const far = s.dist * Math.max(1, fit / 0.98);
    this.camera.position.set(s.tx + Math.sin(s.yaw) * Math.cos(s.pitch) * far, s.ty + Math.sin(s.pitch) * far, s.tz + Math.cos(s.yaw) * Math.cos(s.pitch) * far);
    this.camera.lookAt(s.tx, s.ty, s.tz);
    this.camera.updateMatrixWorld();
  }

  #key(e) {
    if (!this.enabled || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const { app } = this, k = e.key.toLowerCase();
    if (k === 'm' || k === 'escape') app.toggleMenu();
    else if (k === '1' || k === '2' || k === '3') app.set('mode', ['natural', 'flick', 'assisted'][k - 1]);
    else if (k === 'c') app.clearBalls();
    else if (k === 'd') app.set('dev', !app.store.settings.dev);
    else if (k === 'r') Object.assign(this.orbit, { yaw: 0, pitch: 0.5, dist: 0.98 });
    else return;
    e.preventDefault();
  }
}
