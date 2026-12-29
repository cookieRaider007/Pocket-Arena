import {
  ACESFilmicToneMapping, AmbientLight, CylinderGeometry, DirectionalLight, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, Scene, SphereGeometry, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer,
} from 'three';
import { ARENA, BALL, HAND_SIZE, HOOP, HOT_STREAK, MENU_BUTTON, VERSION, realness } from '../core/layout.js';
import { HEADSET, SMALL } from '../core/device.js';
import { Store, tuneForHeadset } from '../core/Store.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { HandColliders } from '../physics/HandColliders.js';
import { sampleArc, shotVelocity } from '../physics/ballistics.js';
import { Simulation } from '../game/Simulation.js';
import { MODES } from '../game/modes.js';
import { ArenaView, HandOccluder } from '../arena/ArenaView.js';
import { createEnvironment, createMaterials } from '../arena/materials.js';
import { FONT } from '../arena/Displays.js';
import { AudioEngine } from '../audio/AudioEngine.js';
import { HandModel, BONES, J } from '../input/HandModel.js';
import { HandInteractor } from '../input/HandInteractor.js';
import { ControllerInteractor } from '../input/ControllerInteractor.js';
import { MenuGesture } from '../input/MenuGesture.js';
import { DesktopInput } from '../input/DesktopInput.js';
import { Placement, yawOf } from '../xr/Placement.js';
import { XRSessionManager } from '../xr/XRSessionManager.js';
import { Panel } from '../ui/Panel.js';
import { Toasts } from '../ui/Toast.js';
import { pages } from '../ui/pages.js';
import { DevPanel } from '../dev/DevPanel.js';

const SIDES = ['left', 'right'];
const v = new Vector3(), w = new Vector3(), q = new Quaternion(), m = new Matrix4();

/** Composition root: owns the systems, runs the frame, and exposes the actions menus call. */
export class App {
  static async create(canvas, onProgress = () => {}) {
    const app = new App();
    app.canvas = canvas; app.version = VERSION;
    app.store = new Store();
    if (HEADSET) tuneForHeadset(app.store.settings);
    app.#renderer(canvas);
    onProgress(0.1);
    const base = import.meta.env.BASE_URL;
    let done = 0;
    const loader = new TextureLoader();
    const load = async (name, srgb) => {
      const t = await loader.loadAsync(`${base}textures/${name}${SMALL && /^court_(albedo|normal)/.test(name) ? '_1k' : ''}.webp`);
      if (srgb) t.colorSpace = SRGBColorSpace;
      t.anisotropy = Math.min(8, app.renderer.capabilities.getMaxAnisotropy());
      onProgress(0.1 + 0.6 * (++done / 5));
      return t;
    };
    const [physics, tex] = await Promise.all([
      PhysicsWorld.create(),
      (async () => {
        const [courtAlbedo, courtNormal, courtOrm, leather, walnut] = await Promise.all([
          load('court_albedo', true), load('court_normal'), load('court_orm'), load('leather'), load('walnut', true)]);
        walnut.wrapS = walnut.wrapT = leather.wrapS = leather.wrapT = 1000;
        return { courtAlbedo, courtNormal, courtOrm, leather, walnut };
      })(),
      Promise.all([500, 700].map((k) => document.fonts.load(`${k} 40px ${FONT}`))).catch(() => {}),
    ]);
    onProgress(0.8);
    app.#build(physics, tex);
    onProgress(0.95);
    await app.renderer.compileAsync?.(app.scene, app.camera).catch(() => {});
    onProgress(1);
    return app;
  }

  // ------------------------------------------------------------------ set-up

  #renderer(canvas) {
    const r = this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = SRGBColorSpace; r.toneMapping = ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.info.autoReset = false;
    r.xr.enabled = true;
    this.camera = new PerspectiveCamera(42, 1, 0.02, 30);
    this.scene = new Scene();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  #build(physics, tex) {
    const { scene, store } = this, s = store.settings;
    this.envTarget = createEnvironment(this.renderer);
    scene.environment = this.envTarget.texture; scene.environmentIntensity = 0.9;
    const key = new DirectionalLight('#fff0da', 1.5);
    this.sim = new Simulation(physics);
    this.colliders = new HandColliders(this.sim);
    this.view = new ArenaView(this.sim, tex, createMaterials(tex));
    key.position.set(-0.4, 1.5, 0.7); key.target = this.view.floor;
    this.view.root.add(key, new AmbientLight('#dfe8ee', 0.12));
    scene.add(this.view.root);
    this.placement = new Placement(this.view.root, store.placement);
    this.placement.target.scale = 1; this.placement.apply(true);
    this.audio = new AudioEngine(); this.audio.prepare(); this.audio.apply(s);
    this.panel = new Panel(this.audio); scene.add(this.panel.group);
    this.toasts = new Toasts(this.view.root);
    this.dev = new DevPanel(this.view.root);
    this.occluder = new HandOccluder(BONES); scene.add(this.occluder.group);
    this.#rays();

    this.xr = new XRSessionManager(this.renderer);
    this.hands = {}; this.pads = {}; this.actors = {};
    for (const side of SIDES) {
      const hand = this.hands[side] = new HandModel(side);
      this.actors[side] = new HandInteractor(hand, this.sim, this.colliders);
      this.pads[side] = new ControllerInteractor(side, this.sim, this.colliders);
      for (const a of [this.actors[side], this.pads[side]]) a.onEvent = (type, e) => this.#handEvent(type, e);
    }
    this.gesture = new MenuGesture({ window: s.menuWindow });
    this.desktop = new DesktopInput(this.canvas, this.camera, this); this.stationHead = null; this.button = new Vector3();
    this.menuPress = {}; this.menuPressAmount = 0; this.arc = new Float32Array(26 * 3);
    this.input = 'none'; this.head = new Vector3(0, 1.2, 0); this.forward = new Vector3(0, 0, -1);
    this.inverse = new Matrix4(); this.quatInv = new Quaternion();
    this.paused = true; this.blurred = false; this.reduced = 0; this.slow = 0; this.shotLevel = 0;
    this.#simEvents(); this.#xrEvents();
    this.applySettings();
    this.startMode('free', true);
    this.time = 0; this.lastStamp = 0;
    this.renderer.setAnimationLoop((t, frame) => this.#frame(t, frame));
  }

  #rays() {
    this.rays = {};
    for (const side of SIDES) {
      const g = new Group();
      const beam = new Mesh(new CylinderGeometry(0.0008, 0.0016, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#ffe2b0', transparent: true, opacity: 0.55, depthWrite: false }));
      const dot = new Mesh(new SphereGeometry(0.004, 12, 8), new MeshBasicMaterial({ color: '#ffd391', depthTest: false, transparent: true }));
      beam.renderOrder = 13; dot.renderOrder = 14; g.add(beam, dot); g.visible = false; this.scene.add(g);
      this.rays[side] = { g, beam, dot };
    }
  }

  #simEvents() {
    const { sim } = this, world = (p) => v.copy(p).applyMatrix4(this.view.root.matrixWorld);
    sim.on('impact', (e) => {
      this.audio.impact(e.surface, e.strength, world(e.pos));
      if (e.surface === 'rim' && e.strength > 0.6) this.pulseAll(Math.min(0.25, e.strength * 0.08), 14);
    });
    sim.on('spring', (e) => this.audio.play('spring', { gain: 0.25 + 0.5 * e.strength, rate: 1.08 - 0.16 * e.strength, pos: world(e.pos), gap: 0.12 }));
    sim.on('serve', (e) => { if (!this.paused) this.audio.play('serve', { gain: 0.32, rate: 0.95 + Math.random() * 0.1, pos: world(e.pos), gap: 0.08 }); });
    sim.on('shot', (e) => { this.view.setLastThrow(null); this.mode.onShot(e); });
    sim.on('miss', (e) => {
      this.#coach(e.shot);
      const had = this.mode.streak; this.mode.onMiss(e);
      if (had >= 3) this.audio.play('groan', { gain: 0.4, pos: world(HOOP.center) });
    });
    sim.on('score', (e) => this.#scored(e, world(HOOP.center)));
  }

  #scored(e, at) {
    const { stats } = this.store;
    this.audio.play(e.swish ? 'swish' : 'net', { gain: e.swish ? 1 : 0.65, rate: 0.95 + Math.random() * 0.1, pos: at });
    const r = this.mode.onScore(e);
    if (!r) return;
    const st = this.mode.streak;
    stats.made++; stats.points += r.points; if (e.swish) stats.swishes++;
    stats.bestStreak = Math.max(stats.bestStreak, st); stats.longest = Math.max(stats.longest, e.shot.kind === 'loose' ? 0 : e.distance);
    this.store.save();
    this.view.flash(e.swish ? 1 : 0.6);
    if (st >= HOT_STREAK && st % HOT_STREAK === 0 && this.store.settings.celebrate) { this.#celebrate(st, r, at); return; }
    this.toasts.show(`+${r.points}`, { sub: r.sub });
    this.audio.play('cheer', { gain: Math.min(0.75, 0.16 + st * 0.07 + (e.swish ? 0.08 : 0)), rate: 0.96 + Math.random() * 0.08, pos: at, gap: 0.4 });
    this.pulseAll(0.45, 40);
  }

  /** Five in a row, ten, fifteen: a moment of its own. */
  #celebrate(streak, r, at) {
    this.view.party.burst();
    this.toasts.show(`${streak} IN A ROW!`, { sub: `+${r.points}  ${streak > HOT_STREAK ? 'UNSTOPPABLE' : 'ON FIRE'}`, color: '#ffc861', life: 2.4, size: 1.7, fit: true });
    this.audio.play('fanfare', { gain: 0.8, rate: 2 ** (Math.min(4, streak / HOT_STREAK - 1) / 12), pos: at });
    this.audio.play('cheer', { gain: 0.95, pos: at, gap: 0 });
    [0, 110, 220, 400].forEach((ms, i) => setTimeout(() => this.pulseAll(i === 3 ? 0.9 : 0.55, i === 3 ? 220 : 60), ms));
  }

  #handEvent(type, e) {
    const at = v.copy(e.ball.pos).applyMatrix4(this.view.root.matrixWorld);
    if (type === 'grab') this.audio.play('grab', { gain: 0.35, pos: at });
    else if (type === 'flick') this.audio.play('grab', { gain: Math.min(1, 0.4 + e.speed * 0.2), rate: 1.3, pos: at });
  }

  #xrEvents() {
    const { xr } = this;
    xr.on('start', () => {
      this.desktop.cancel(); this.desktop.enabled = false; this.closeMenu();
      this.inXR = true; this.paused = false; this.blurred = false; this.needPlace = 3; this.anchorReady = false;
      this.reduced = 0; this.slow = 0; this.settled = 2.5;
      document.body.classList.add('xr');
      this.sim.resetAll(); this.stationHead = null; this.spotRoom = null; this.ballDrag = null; this.view.party.prepare();
      this.placement.target.scale = this.placement.scale = Math.min(ARENA.maxScale, Math.max(ARENA.minScale, this.store.placement.scale || 1));
      this.startMode('free', true);
      this.applySettings();
      const id = this.store.placement.anchor;
      if (id) xr.restoreAnchor(id).then((ok) => { this.anchorReady = ok; });
    });
    xr.on('end', () => {
      for (const s of SIDES) { this.actors[s].cancel(); this.pads[s].cancel(); this.hands[s].tracked = false; this.pads[s].tracked = false; this.colliders.update(s, null); this.rays[s].g.visible = false; }
      if (this.placement.active) this.placement.active = false;
      this.placement.grabs.clear(); this.gesture.reset();
      this.inXR = false; this.paused = true; this.closeMenu();
      this.occluder.update([], 'off');
      const t = this.placement.target; t.position.set(0, 0, 0); t.yaw = 0; t.scale = 1; this.placement.apply(true);
      this.sim.resetAll(); this.applySettings();
      setTimeout(() => this.resize()); // once three.js has let go of the session
      this.store.save(true);
      document.body.classList.remove('xr');
      this.onXREnd?.();
    });
    xr.on('visibility', (state) => {
      this.blurred = state !== 'visible';
      if (this.blurred) for (const s of SIDES) { this.actors[s].cancel(); this.pads[s].cancel(); }
    });
    // After a system recenter an anchored arena stays put; without an anchor, bring it back into reach.
    xr.on('reset', () => { if (!this.xr.anchor) this.needPlace = 3; });
  }

  // ------------------------------------------------------------------ actions

  async enterXR() {
    const { resolution, foveation, fps, depth } = this.store.settings;
    this.audio.unlock();
    // The page behind the headset view is not seen, so hand its picture memory back while playing.
    if (HEADSET) this.renderer.setSize(16, 16, false);
    try { return await this.xr.enter({ resolution, foveation, fps, depth }); } catch (err) { this.resize(); throw err; }
  }
  exitXR() { return this.xr.exit(); }

  startScreen() { this.audio.unlock(); this.desktop.enabled = true; this.paused = false; this.sim.resetAll(); this.startMode('free', true); }
  stopScreen() { this.desktop.cancel(); this.desktop.enabled = false; this.paused = true; this.closeMenu(); }

  startMode(id, quiet = false) {
    this.modeId = id; this.mode = new MODES[id](this); this.result = null;
    this.sim.clearBalls(); this.view.party.reset(); this.#applyStage(); this.mode.start();
    this.closeMenu();
    if (!quiet) this.audio.play('click');
  }

  finish(mode) {
    const s = this.store.stats, record = mode.score > s.rushBest;
    s.rushGames++; s.rushBest = Math.max(s.rushBest, mode.score); this.store.save(true);
    this.result = { score: mode.score, made: mode.made, accuracy: mode.accuracy, streak: mode.best, record };
    if (record) this.audio.play('chime', { gain: 0.8 });
    this.openMenu('results');
  }

  announce(text, sound) { this.toasts.show(text, { life: 0.95, size: 1.35 }); this.cue(sound); }
  cue(sound, rate = 1) { this.audio.play(sound, { gain: 0.6, rate, pos: v.copy(HOOP.center).applyMatrix4(this.view.root.matrixWorld) }); }

  openMenu(page = 'home') { if (this.placement.active) return; this.#placePanel(); this.openPage(page); }
  openPage(id) { this.pageId = id; this.panel.show(() => pages[id](this)); }
  closeMenu() { this.pageId = null; this.panel.hide(); }
  toggleMenu() { if (this.placement.active) this.endPlacement(); else if (this.panel.open) this.closeMenu(); else this.openMenu(this.result ? 'results' : 'home'); this.audio.play('click', { gain: 0.5 }); }

  #placePanel() {
    const g = this.panel.group;
    if (!this.inXR) {
      this.camera.getWorldDirection(w);
      const fit = Math.max(0.56, 0.56 / Math.min(1.25, this.camera.aspect) * 1.12);
      g.position.copy(this.camera.position).addScaledVector(w, fit); g.quaternion.copy(this.camera.quaternion); return;
    }
    // Towards the arena when it is ahead, otherwise straight ahead, just below eye level.
    w.subVectors(this.hoopOnly ? this.placement.ring(w) : this.placement.position, this.head).setY(0);
    const f = v.copy(this.forward).setY(0).normalize();
    if (w.lengthSq() < 0.01 || w.normalize().dot(f) < 0.6) w.copy(f);
    g.position.copy(this.head).addScaledVector(w, 0.48); g.position.y -= 0.06;
    g.lookAt(this.head);
  }

  beginPlacement() {
    for (const s of SIDES) { this.actors[s].cancel(); this.pads[s].cancel(); }
    this.placement.begin(); this.openPage('placement');
    this.#panelAside();
  }
  /** Keep the controls to one side so the arena stays visible. */
  #panelAside() {
    if (this.inXR) {
      w.subVectors(this.hoopOnly ? this.placement.ring(v) : this.placement.position, this.head).setY(0).normalize();
      const side = v.crossVectors(w, new Vector3(0, 1, 0)).multiplyScalar(-0.31 * this.side);
      this.panel.group.position.copy(this.head).addScaledVector(w, 0.44).add(side); this.panel.group.position.y -= 0.1; this.panel.group.lookAt(this.head);
    } else this.#placePanel();
  }
  async endPlacement() {
    const { placement, store } = this;
    placement.end(this.head, this.forward);
    this.applySettings(); this.closeMenu();
    if (this.inXR) { this.anchorDue = true; } else store.save();
  }
  nudge(o) { this.placement.nudge(o, this.inXR ? this.head : v.set(0, 1, 1)); }

  recenter() {
    if (!this.inXR) { Object.assign(this.desktop.orbit, { yaw: 0, pitch: 0.5, dist: 0.98 }); this.closeMenu(); return; }
    this.placement.recenter(this.head, this.forward, { useSaved: false }); this.stationHead = null; this.spotRoom = null;
    if (this.placement.active) return;
    this.placement.remember(this.head, this.forward); this.anchorDue = true; this.closeMenu();
  }
  resetArena() {
    Object.assign(this.store.placement, { scale: 1, height: null, distance: 0.68, yaw: 0, ringDistance: null, ringHeight: null, ballSpot: null });
    this.placement.target.scale = 1;
    this.recenter(); this.applySettings();
  }
  resetSettings() { this.store.resetSettings(); if (HEADSET) tuneForHeadset(this.store.settings); this.applySettings(); }
  clearBalls() { this.sim.clearBalls(); this.closeMenu(); }

  set(key, value) { this.store.settings[key] = value; this.applySettings(key); this.store.save(); }

  applySettings(key) {
    const s = this.store.settings, { sim } = this, { physics } = sim;
    this.side = s.hand === 'left' ? -1 : 1;
    this.view.heldOpacity = { through: 0.55, solid: 1 }[s.heldBall] ?? 0;
    if (!this.guided) this.view.setLastThrow(null);
    this.#applyStage(); if (key === undefined || key === 'arena' || key === 'hand' || key === 'size' || key === 'ball') this.stationHead = null;
    const { scale } = this.placement; this.appliedScale = scale;
    physics.setGravity(this.gravity, scale); this.#roomFloor();
    this.audio.pitch = Math.max(1, scale) ** -0.2; this.toasts.fit = Math.max(1, scale) ** -0.35;
    this.view.setScale(scale, this.nearButton);
    this.dev.mesh.scale.setScalar(Math.min(1, 1.4 / scale)); this.dev.mesh.position.x = -0.24 - 0.28 * Math.min(1, 1.4 / scale);
    physics.setDeskEnabled(!this.inXR || s.onTable);
    sim.configure({ side: this.side, spawn: this.near ? 'float' : this.shotMode === 'flick' ? 'tee' : s.spawn, respawnDelay: s.respawn, maxSpeed: this.speedLimit * 1.2 });
    sim.slots.forEach((k, i) => { k.guarded = (this.shotMode === 'flick' && i === 0) || this.movingBall; });
    this.view.setSide(this.side); this.#placeButton(); this.view.tee.visible = this.shotMode === 'flick' && !this.near;
    this.view.shadow.visible = !this.inXR || s.onTable;
    this.view.uniforms.uDetail.value = s.reflections && this.reduced < 2 ? 1 : 0;
    this.colliders.enabled = s.collisions;
    this.gesture.window = s.menuWindow;
    this.audio.apply(s);
    if (this.inXR) {
      this.renderer.xr.setFoveation(this.reduced ? 1 : s.foveation);
      if (key === 'fps') this.xr.setFrameRate(s.fps);
    }
  }

  /** The bigger ball is played with your own throw only: no assisted style, aim help or guide. */
  get bigBall() { return this.placement.scale > 1.05; }
  /** Too big for fingertips: the ball rests on the palm, and there is nothing to flick. */
  get handful() { return this.placement.scale > ARENA.courtScale; }
  get shotMode() { const { mode } = this.store.settings; return (mode === 'assisted' && this.bigBall) || this.handful ? 'natural' : mode; }
  get hold() { return this.handful ? 'palm' : this.store.settings.hold; }
  /** A miniature floats a little, a full-size ball falls as it does on Earth. */
  get gravity() { const g = this.store.settings.gravity; return g + (9.81 - g) * realness(this.placement.scale); }
  /** Bigger hoops are further away, so throws may be faster. */
  get speedLimit() { return this.store.settings.limit * (1 + realness(this.placement.scale)); }

  /** A miniature on a palm is hidden by the hand, so choosing the palm brings the ball up to a size you can see. */
  chooseHold(hold) {
    this.set('hold', hold);
    if (hold === 'palm' && this.placement.target.scale < HAND_SIZE) this.setSize(HAND_SIZE);
  }

  /** One size for ball, ring, board and court. Usable at any time in the headset. */
  setSize(scale) {
    if (!this.inXR || this.needPlace) return;
    for (const s of SIDES) { this.actors[s].cancel(); this.pads[s].cancel(); }
    this.xr.clearAnchor(); this.anchorReady = false; // it marks the old position
    this.placement.resize(scale, this.head); this.sim.clearBalls();
    this.applySettings('size'); this.resized = 0.6;
  }
  get guided() { return this.store.settings.guide && !this.bigBall; }

  get hoopOnly() { return this.store.settings.arena === 'hoop' || this.placement.scale > ARENA.courtScale + 1e-6; }
  /** The arena is out of comfortable reach, or not there: balls and the menu button come to the player. */
  get near() { return this.nearButton || (!!this.inXR && (this.movingBall || !!this.store.placement.ballSpot)); }
  get nearButton() { return !!this.inXR && (this.hoopOnly || this.placement.scale > 1.4); }

  /** Whole arena, or the board and ring alone. Timed games keep the scoreboard, because it holds the clock. */
  #applyStage() {
    const on = this.hoopOnly, board = !on || this.modeId === 'rush';
    this.sim.setHoopOnly(on, board); this.view.setHoopOnly(on, board);
    this.placement.hoopOnly = this.store.settings.arena === 'hoop';
  }

  /** Big balls bounce off your real floor, which the headset puts at height zero. */
  #roomFloor() {
    const { physics } = this.sim, k = this.placement.scale;
    const y = this.inXR && this.handful && !this.xr.noFloor ? -this.view.root.position.y / k : null;
    if (y === null ? physics.roomFloor !== null : physics.roomFloor === null || Math.abs(y - physics.roomFloor) * k > 0.002) physics.setRoomFloor(y);
  }

  #placeButton() {
    this.view.menuButton.visible = this.nearButton ? !!this.stationHead : !this.hoopOnly; // the page has its own menu button
    this.view.placeMenuButton(this.nearButton && this.stationHead ? this.button : null);
  }

  /** Seated player's frame: ahead towards the hoop, and right, both level. */
  #facing() {
    const ahead = new Vector3().subVectors(this.hoopOnly ? this.placement.ring(w) : this.placement.position, this.head).setY(0), far = ahead.length();
    if (far < 0.05) ahead.copy(this.forward).setY(0);
    ahead.normalize();
    return { ahead, right: new Vector3(-ahead.z, 0, ahead.x), far };
  }
  /** A spot is { side, up, ahead } in metres from the eyes; side is positive towards the shooting hand. */
  #spotToRoom({ side, up, ahead }, f = this.#facing()) {
    return new Vector3().copy(this.head).addScaledVector(f.right, side * this.side).addScaledVector(f.ahead, ahead).setY(this.head.y + up);
  }

  /** Keep something of radius `r` from sinking into the desk. A spot the player chose only yields to a desk the headset can see. */
  #aboveDesk(p, r, chosen) {
    let top = this.placement.tableUnder(p, r, this.head.y);
    const { height } = this.store.placement;
    if (top === null && !chosen && this.store.settings.onTable && height !== null && height < this.head.y - 0.25) top = height;
    if (top !== null) p.y = Math.max(p.y, top + r + 0.03);
    return p;
  }

  /**
   * The next ball and, without a deck, the menu button wait within reach of the player. They stay
   * put in the room until the player moves away, the hoop moves, or the player moves the ball.
   */
  #stations() {
    if (!this.near || this.placement.active || this.needPlace) return;
    this.#roomFloor();
    if (this.stationHead && Math.hypot(this.stationHead.x - this.head.x, this.stationHead.z - this.head.z) < 0.45) return;
    if (this.stationHead) this.spotRoom = null; // moved to another seat: bring the ball along
    this.stationHead = (this.stationHead ?? new Vector3()).copy(this.head);
    const f = this.#facing(), { scale } = this.placement, real = realness(scale), r = BALL.radius * scale, chosen = this.store.placement.ballSpot;
    const reach = Math.min(0.42 + 0.1 * real, Math.max(0.26, f.far - (this.hoopOnly ? 0.1 : 0.26) * scale));
    if (chosen) this.spotRoom ??= this.#spotToRoom(chosen, f);
    const at = chosen ? v.copy(this.spotRoom) : this.#spotToRoom({ side: 0.13 + 0.14 * real, up: r - 0.3, ahead: reach }, f);
    const { x, y, z } = this.#aboveDesk(at, r, !!chosen).applyMatrix4(this.inverse);
    this.sim.configure({ spawnAt: { x, y, z } });
    this.button.copy(this.#aboveDesk(this.#spotToRoom({ side: -0.2, up: -0.32, ahead: Math.min(reach, 0.42) }, f), 0.012, false).applyMatrix4(this.inverse));
    this.#placeButton();
  }

  // Moving the ball: while its page is open, a pinch or squeeze anywhere brings the waiting ball to that hand.
  get movingBall() { return this.pageId === 'moveball'; }
  beginMoveBall() {
    if (!this.inXR) return;
    for (const s of SIDES) { this.actors[s].cancel(); this.pads[s].cancel(); }
    this.openPage('moveball'); this.#panelAside(); this.applySettings('ball'); this.wasMovingBall = true;
  }
  /** @param {Vector3} p centre of the ball in the room */
  putBall(p) {
    const f = this.#facing(), d = new Vector3().subVectors(p, this.head);
    if (d.length() > 1.2) d.setLength(1.2);
    this.spotRoom = new Vector3().copy(this.head).add(d);
    const first = !this.store.placement.ballSpot;
    this.store.placement.ballSpot = { side: d.dot(f.right) * this.side, up: d.y, ahead: d.dot(f.ahead) };
    if (first) this.applySettings('ball');
    this.stationHead = null; this.#stations();
  }
  nudgeBall(side, up, ahead) {
    const b = this.sim.slots[0], f = this.#facing();
    if (b) this.putBall(new Vector3(b.x, b.y, b.z).applyMatrix4(this.view.root.matrixWorld).addScaledVector(f.right, side).addScaledVector(f.ahead, ahead).add(new Vector3(0, up, 0)));
  }
  resetBallSpot() { this.store.placement.ballSpot = null; this.spotRoom = null; this.applySettings('ball'); this.store.save(); }
  #dragBall(side, on, pos) {
    if (on) this.ballDrag = side; else if (this.ballDrag === side) this.ballDrag = null;
    if (this.ballDrag === side) this.putBall(new Vector3().copy(pos).add(new Vector3(0, BALL.radius * this.placement.scale + 0.015, 0)));
  }

  pulseAll(k, ms) { for (const s of SIDES) if (this.pads[s].tracked) this.pads[s].pulse(k, ms); }

  resize() {
    if (this.renderer.xr.isPresenting) return;
    const W = window.innerWidth, H = window.innerHeight;
    this.renderer.setPixelRatio(HEADSET ? 1 : Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H; this.camera.fov = 42; this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ frame

  #frame(stamp, frame) {
    // The start screen only drifts slowly, so half the frames are enough there.
    if (!this.inXR && !this.desktop.enabled && stamp - this.lastStamp < 30) return;
    const began = performance.now();
    const ms = this.lastStamp ? stamp - this.lastStamp : 14;
    this.lastStamp = stamp;
    if (ms <= 0) return;
    this.step(Math.min(0.1, ms / 1000), this.renderer.xr.isPresenting ? frame : null);
    this.dev.sample(ms, performance.now() - began);
    if (this.inXR) this.#adapt(ms);
  }

  /** One full update and render. Public so automated tests can drive time directly. */
  step(dt, frame) {
    this.time += dt;
    const { sim, view, placement } = this;
    if (frame) this.#readXR(frame, dt); else this.#desktopFrame(dt);
    view.root.updateMatrixWorld(true);
    this.inverse.copy(view.root.matrixWorld).invert(); this.quatInv.copy(view.root.quaternion).invert();
    if (this.wasMovingBall && !this.movingBall) { this.wasMovingBall = false; this.ballDrag = null; this.applySettings('ball'); this.store.save(); }
    if (frame) { this.#stations(); this.#xrInput(dt); }
    placement.update(dt);
    if (this.resized > 0 && (this.resized -= dt) <= 0 && !placement.active) { placement.remember(this.head, this.forward); this.anchorDue = true; }
    const grown = placement.scale !== this.appliedScale;
    if (grown) this.applySettings('size');
    if (placement.active || grown) { view.root.updateMatrixWorld(true); this.inverse.copy(view.root.matrixWorld).invert(); }

    const frozen = this.paused || this.blurred || (this.panel.open && this.modeId !== 'free');
    this.frozen = frozen;
    if (!this.blurred) {
      if (!frozen) { this.mode.update(dt); this.store.stats.playSeconds += dt; }
      sim.update(dt);
    }
    this.#showAim();
    view.scoreboard.set(this.mode.board()); view.setBaskets(this.mode.made);
    view.party.hot = this.store.settings.celebrate && this.mode.streak >= HOT_STREAK;
    view.update(dt, this.inverse, this.menuPressAmount);
    this.toasts.update(dt); this.panel.update(dt);
    this.#sound();
    this.dev.update(dt, this.store.settings.dev, () => this.diagnostics());
    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera);
  }

  #desktopFrame(dt) {
    this.desktop.update(this.time, dt);
    if (!this.desktop.enabled) this.desktop.orbit.yaw = Math.sin(this.time * 0.18) * 0.45;
    this.input = 'mouse or touch';
    this.head.copy(this.camera.position); this.camera.getWorldDirection(this.forward);
    this.menuPressAmount *= 0.85;
  }

  #readXR(frame, dt) {
    const ref = this.renderer.xr.getReferenceSpace(), { session } = this.xr;
    const viewer = frame.getViewerPose(ref);
    if (viewer) { m.fromArray(viewer.transform.matrix); this.head.setFromMatrixPosition(m); q.setFromRotationMatrix(m); this.forward.set(0, 0, -1).applyQuaternion(q); }
    const found = { left: null, right: null };
    for (const src of session?.inputSources ?? []) if (src.handedness in found && (src.hand || src.gamepad)) if (!found[src.handedness]?.hand || src.hand) found[src.handedness] = src;
    let kind = [];
    for (const side of SIDES) {
      const src = found[side], hand = this.hands[side];
      if (hand.read(frame, src?.hand ? src : null, ref, dt)) kind.push('hands');
      hand.ray.valid = false;
      if (src?.hand) {
        const p = frame.getPose(src.targetRaySpace, ref);
        if (p) { m.fromArray(p.transform.matrix); hand.ray.origin.setFromMatrixPosition(m); hand.ray.dir.set(-m.elements[8], -m.elements[9], -m.elements[10]).normalize(); hand.ray.valid = true; }
      }
      if (this.pads[side].read(frame, src && !src.hand ? src : null, ref, dt)) kind.push('controllers');
    }
    kind = [...new Set(kind)];
    this.input = kind.join(' + ') || 'none';

    if (viewer && this.needPlace) {
      // Give head tracking a few frames to settle before trusting its height.
      if (--this.needPlace === 0) { this.placement.recenter(this.head, this.forward); this.applySettings(); this.anchorDue = !this.store.placement.anchor; }
    }
    if ((this.planeTimer = (this.planeTimer ?? 0) - dt) <= 0) { this.planeTimer = 0.5; this.placement.planes = this.xr.readPlanes(frame); }
    if (!this.needPlace) {
      if (this.anchorDue && !this.placement.active) {
        this.anchorDue = false;
        const old = this.store.placement.anchor; this.store.placement.anchor = null; this.store.save();
        if (old) this.xr.clearAnchor(old);
        this.xr.setAnchor(frame, this.placement.position, this.view.root.quaternion).then((id) => { if (id) { this.store.placement.anchor = id; this.store.save(); } });
      }
      const a = this.xr.anchorPose(frame);
      if (a && !this.placement.active) {
        v.copy(a.position);
        // An anchor left in another room is no use here.
        if (v.distanceTo(this.head) < 3.5) this.placement.follow(v, a.orientation); else if (this.anchorReady) { this.anchorReady = false; this.anchorDue = true; }
      }
    }
  }

  #xrInput(dt) {
    const s = this.store.settings, { panel, placement } = this;
    const opts = { mode: this.shotMode, assist: s.assist, flickAssist: this.bigBall ? 0 : s.flickAssist, unaided: this.bigBall, sensitivity: s.sensitivity, limit: this.speedLimit, gripEase: s.gripEase, hold: this.hold,
      palmGain: 1 + 0.25 * realness(placement.scale) }; // a full-size ball rolls off the fingertips, which outrun the palm
    let press = 0;
    for (const side of SIDES) {
      const hand = this.hands[side], pad = this.pads[side], actor = this.actors[side], ray = this.rays[side];
      const facing = side === 'left' && hand.tracked && hand.palmFacing(this.head);
      let busyUI = false, hit = null, from = null, dir = null;
      if (hand.tracked) {
        hand.toLocal(this.inverse);
        const tip = hand.world[J.indexTip];
        busyUI = panel.poke(`tip-${side}`, tip);
        if (!busyUI && !actor.holding && hand.ray.valid && !facing && !placement.grabs.has(side)) { from = hand.ray.origin; dir = hand.ray.dir; hit = panel.point(`ray-${side}`, from, dir, hand.indexAperture < 0.017); }
        press = Math.max(press, this.#menuPoke(side, hand.local[J.indexTip], dt, actor.holding));
        if (placement.active) {
          if (side === (s.hand === 'left' ? 'left' : 'right')) { if (placement.updateTouch(tip, dt)) this.audio.play('chime', { gain: 0.4 }); }
          const pinch = placement.grabs.has(side) ? hand.aperture < 0.035 : hand.aperture < 0.018 && !busyUI && hit === null && !placement.touch;
          this.#placeGrab(side, pinch && hand.stable > 0.05, hand.pinchPoint, yawOf(hand.basis));
        }
        if (this.movingBall) {
          const pinch = this.ballDrag === side ? hand.aperture < 0.035 : hand.aperture < 0.018 && !busyUI && hit === null;
          this.#dragBall(side, pinch && hand.stable > 0.05, hand.pinchPoint);
        }
        if (side === 'left') {
          const busy = actor.holding || this.ballDrag === side || placement.grabs.size > 0 || busyUI;
          if (this.gesture.update(this.time, dt, { tracked: true, palmFacing: facing, aperture: hand.indexAperture, busy })) this.toggleMenu();
        }
      } else if (side === 'left') this.gesture.update(this.time, dt, { tracked: false });
      if (pad.tracked) {
        busyUI = panel.poke(`pad-${side}`, pad.origin);
        if (!busyUI && !pad.holding) { from = pad.origin; dir = pad.dir; hit = panel.point(`ray-${side}`, from, dir, pad.down(0)); }
        press = Math.max(press, this.#menuPoke(side, v.copy(pad.origin).applyMatrix4(this.inverse), dt, pad.holding));
        if (pad.pressed(5)) this.toggleMenu();
        if (this.movingBall) this.#dragBall(side, pad.down(1), pad.origin);
        if (placement.active) {
          if (side === (s.hand === 'left' ? 'left' : 'right') && placement.updateTouch(pad.origin, dt)) this.audio.play('chime', { gain: 0.4 });
          this.#placeGrab(side, pad.down(1), pad.origin, yawOf(pad.quat));
          this.#sticks(side, pad, dt);
        }
      }
      if (!hand.tracked && !pad.tracked) { placement.drop(side); if (this.ballDrag === side) this.ballDrag = null; panel.forget(`tip-${side}`); panel.forget(`ray-${side}`); }

      const pointing = hit !== null && hit !== undefined;
      ray.g.visible = pointing;
      if (pointing) {
        ray.g.position.copy(from); ray.g.quaternion.setFromUnitVectors(w.set(0, 0, -1), dir);
        ray.beam.scale.z = hit; ray.dot.position.set(0, 0, -hit);
      }
      const suppressed = busyUI || pointing || placement.active || this.movingBall || this.blurred;
      if (hand.tracked || (actor.holding && !pad.tracked)) actor.update(this.time, dt, this.quatInv, { ...opts, suppressed, summon: side === s.hand && !facing && !panel.open, noSummon: facing || panel.open });
      if (pad.tracked || pad.holding) pad.update(this.time, dt, this.inverse, this.quatInv, { ...opts, suppressed });
      if (!hand.tracked && !pad.tracked) this.colliders.update(side, null);
    }
    this.menuPressAmount += (press - this.menuPressAmount) * Math.min(1, dt * 30);
    this.occluder.update([this.hands.left, this.hands.right], s.handView === 'real' ? 'depth' : s.handView === 'ghost' ? 'ghost' : 'off');
  }

  #placeGrab(side, on, pos, yaw) {
    const p = this.placement;
    if (on && !p.grabs.has(side)) p.grab(side, pos, yaw); else if (on) p.move(side, pos, yaw); else p.drop(side);
  }

  #sticks(side, pad, dt) {
    const [x, y] = pad.axes;
    if (!x && !y) return;
    if (side === 'left') this.placement.nudge({ side: x * dt * 0.35, distance: -y * dt * 0.35 }, this.head);
    else if (Math.abs(x) > Math.abs(y)) this.placement.nudge({ yaw: -x * dt * 1.4 }); else if (pad.down(3)) this.placement.nudge({ scale: -y * dt * 0.6 * this.placement.target.scale }); else this.placement.nudge({ height: -y * dt * 0.25 });
  }

  /** The red dome on the arena: a fingertip has to come from above and push it down. */
  #menuPoke(side, tip, dt, holding) {
    const st = (this.menuPress[side] ??= { armed: false, cool: 0 }), B = this.view.menuButton.position, u = 1 / this.placement.scale, k = this.view.menuButton.scale.x;
    st.cool = Math.max(0, st.cool - dt);
    const d = Math.hypot(tip.x - B.x, tip.z - B.z), h = tip.y - 0.007 * u - (B.y + 0.0075 * k);
    if (d > MENU_BUTTON.r * k + 0.006 * u || holding || this.placement.active) { st.armed = false; return 0; }
    if (h > 0.004 * k) { st.armed = h < 0.06 * k; return 0; }
    if (h < -0.03 * k) return 0;
    if (st.armed && h < -0.002 * k && !st.cool) { st.armed = false; st.cool = 0.9; this.toggleMenu(); }
    return Math.min(1, -h / (0.004 * k) + 0.4);
  }

  #showAim() {
    const src = [this.actors.left, this.actors.right, this.pads.left, this.pads.right, this.desktop].find((a) => a.ball && a.aim.active && a.aim.velocity);
    if (!src || !this.store.settings.trajectory) { this.#showGuide(src); return; }
    const vel = src.aim.velocity;
    this.view.setTrajectory(this.arc, this.#arcTo(src.pos, vel, this.arc), src.aim.onTarget);
  }

  /** While you hold a ball for a natural throw, draw the path that would drop it in. */
  #showGuide(aiming) {
    const held = !aiming && this.guided && [this.actors.left, this.actors.right, this.pads.left, this.pads.right, this.desktop].find((a) => a.ball);
    const vel = held && shotVelocity(held.pos, HOOP.center, this.sim.physics.g);
    if (!vel) { this.view.setTrajectory(null, 0, false); return; }
    this.view.setTrajectory(this.arc, this.#arcTo(held.pos, vel, this.arc), true);
  }

  /** Show where a miss went, and in Free Play say what to change. */
  #coach(shot) {
    if (!this.guided || !shot.vel) return;
    const pts = (this.missArc ??= new Float32Array(26 * 3)), h = HOOP.center;
    this.view.setLastThrow(pts, this.#arcTo(shot.from, shot.vel, pts));
    if (this.modeId !== 'free') return;
    const { from: p, vel } = shot, g = this.sim.physics.g, rise = vel.y ** 2 - 2 * g * (h.y - p.y);
    if (rise <= 0) { this.toasts.show('HIGHER', { size: 0.8 }); return; }
    const time = (vel.y + Math.sqrt(rise)) / g, x = h.x - p.x, z = h.z - p.z, d = Math.hypot(x, z) || 1;
    const dx = p.x + vel.x * time - h.x, dz = p.z + vel.z * time - h.z;
    const long = (dx * x + dz * z) / d, right = (dz * x - dx * z) / d, near = HOOP.inner;
    const text = Math.hypot(long, right) < near ? 'SO CLOSE' : Math.abs(long) >= Math.abs(right) ? (long < 0 ? 'SHORT' : 'LONG') : right > 0 ? 'TOO FAR RIGHT' : 'TOO FAR LEFT';
    this.toasts.show(text, { size: 0.8 });
  }

  /** Sample a flight down to rim height, or its whole length if it never gets there. */
  #arcTo(from, vel, t) {
    const g = this.sim.physics.g;
    const flight = (vel.y + Math.sqrt(Math.max(0, vel.y ** 2 - 2 * g * (HOOP.center.y - from.y)))) / g;
    return sampleArc(from, vel, g, Math.max(0.2, flight) / 24, 24, this.hoopOnly ? -9 : ARENA.floorY + BALL.radius, t);
  }

  #sound() {
    this.audio.listener(this.head, this.forward, w.set(0, 1, 0));
    let level = 0, at = null;
    for (const b of this.sim.active) if (b.state === 'live' && b.rolling > level) { level = b.rolling; at = b.pos; }
    this.audio.roll(this.blurred ? 0 : level * 0.35, at && v.copy(at).applyMatrix4(this.view.root.matrixWorld));
  }

  /** If the headset cannot hold its refresh rate, trade edge sharpness first and reflections second. */
  #adapt(ms) {
    if (this.blurred || (this.settled = Math.max(0, this.settled - ms / 1000)) > 0 || this.store.settings.preset === 'custom') return;
    const target = 1000 / (this.xr.session?.frameRate || this.store.settings.fps);
    this.slow = ms > target * 1.35 ? this.slow + ms : Math.max(0, this.slow - ms * 0.25);
    if (this.slow > 1500 && this.reduced < 2) { this.reduced++; this.slow = 0; this.settled = 4; this.applySettings(); }
  }

  diagnostics() {
    const i = this.renderer.info.render, hand = (h, p) => (h.tracked ? `tracked, pinch ${(h.aperture * 1000).toFixed(0)} mm` : p.tracked ? 'controller' : 'not seen');
    const s = this.xr.session;
    return {
      calls: i.calls, triangles: i.triangles, active: this.sim.physics.activeBodies, balls: this.sim.balls.filter((b) => b.state !== 'pool').length,
      input: this.input, left: hand(this.hands.left, this.pads.left), right: hand(this.hands.right, this.pads.right),
      session: s ? `${s.visibilityState}, ${s.environmentBlendMode ?? 'unknown'} ${s.frameRate ? `${s.frameRate} Hz` : ''}` : 'not in XR',
      quality: `${this.store.settings.preset}${this.reduced ? `, reduced ${this.reduced}` : ''}`,
      features: this.xr.features.join(' ') || 'none',
    };
  }

  /** Render targets do not survive a lost WebGL context, so the reflection map is made again. */
  rebuildEnvironment() { this.envTarget = createEnvironment(this.renderer); this.scene.environment = this.envTarget.texture; }

  dispose() { this.renderer.setAnimationLoop(null); this.sim.physics.dispose(); this.envTarget.dispose(); this.renderer.dispose(); }
}
