import {
  BoxGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, RingGeometry, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARENA, BALL, BOARD, COURT, DISPENSER, FLICK_TEE, HOOP, LED, MENU_BUTTON, SCOREBOARD, STANDS, SUPPORT, realness } from '../core/layout.js';
import { Batch } from './geometry.js';
import { PALETTE as C } from './materials.js';
import { createBallUniforms, createFloor, createTableShadow, updateBallUniforms } from './Floor.js';
import { BasketCount, LedStrip, ScoreboardFace, labelTexture } from './Displays.js';
import { Celebration } from './Celebration.js';
import { HINGE } from '../physics/SpringRim.js';
import { FADE } from '../game/Simulation.js';
import { NetView } from './NetView.js';

const m4 = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(1, 1, 1);
const TRAIL = 26;

/** All visuals of the miniature arena. Reads the simulation, never writes to it. */
export class ArenaView {
  constructor(sim, tex, mat) {
    this.sim = sim; this.mat = mat;
    this.root = new Group(); this.root.name = 'arena';
    this.uniforms = createBallUniforms();
    this.floor = createFloor(tex, this.uniforms);
    this.shadow = createTableShadow(this.uniforms);
    // `stage` is everything you can do without: board and ring only hides it as one group.
    this.stage = new Group(); this.scoreGroup = new Group(); this.root.add(this.stage, this.scoreGroup);
    this.stage.add(this.floor, this.shadow);
    this.led = new LedStrip();
    this.scoreboard = new ScoreboardFace(); this.baskets = new BasketCount(); this.basketPop = 0;

    const b = new Batch();
    this.#foundation(b); this.#hoop(b); this.#stands(b); this.#boards(b);
    b.build(this.stage);
    this.#dispenser();
    this.#menuButton();
    this.net = new NetView(sim.net, mat.cord);
    this.root.add(this.net.strands, this.net.knots);
    this.#balls();
    this.#trajectory();
    this.party = new Celebration(); this.root.add(this.party.group); this.hung.add(this.party.flames);
    this.rimFlash = 0;
  }

  #foundation(b) {
    const { width: W, depth: D, floorY: F } = ARENA, m = this.mat;
    // Walnut body with a shadow gap below and a brass inlay under the deck.
    const body = new Mesh(new RoundedBoxGeometry(W, F - 0.009, D, 3, 0.004), m.walnut);
    body.position.y = 0.005 + (F - 0.009) / 2; body.updateMatrix(); body.matrixAutoUpdate = false;
    const uv = body.geometry.attributes.uv, pos = body.geometry.attributes.position, n = body.geometry.attributes.normal;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.abs(n.getX(i)) > 0.7 ? pos.getZ(i) : pos.getX(i)) * 1.6, pos.getY(i) * 12);
    this.stage.add(body);
    b.box(m.satin, '#0b0c0d', 0, 0.003, 0, W - 0.022, 0.006, D - 0.022, 0.001);
    b.box(m.metal, C.brass, 0, F - 0.0035, 0, W + 0.0012, 0.0014, D + 0.0012, 0.0005);
    b.box(m.satin, C.charcoal, 0, F - 0.0018, 0, W, 0.0026, D, 0.001);
    // Side aprons sit flush beside the hardwood.
    const ax = (COURT.floorHalfWidth + W / 2) / 2, aw = W / 2 - COURT.floorHalfWidth;
    for (const k of [-1, 1]) {
      b.box(m.satin, '#1d2226', k * ax, F - 0.0004, 0, aw, 0.0014, D, 0.0005);
      b.box(m.metal, C.brass, k * COURT.floorHalfWidth, F, 0, 0.0012, 0.0012, D - 0.004, 0.0004);
    }
    const plate = new Mesh(new PlaneGeometry(0.13, 0.0125), new MeshStandardMaterial({ map: labelTexture('POCKET ARENA', { w: 1024, h: 98, size: 74, spacing: '18px' }), roughness: 0.35, metalness: 0.6 }));
    plate.position.set(0, 0.016, D / 2 + 0.0005); this.stage.add(plate);
  }

  #hoop(stage) {
    const b = new Batch(), score = new Batch(); // the hoop itself, and the scoreboard above it
    const m = this.mat, h = HOOP.center;
    const rim = new Mesh(new TorusGeometry(HOOP.radius, HOOP.tube, 14, 88), m.rim);
    rim.rotation.x = Math.PI / 2; rim.position.set(h.x, h.y, h.z);
    // The ring, its bracket and hooks tip together about the hinge at the backboard.
    const ring = new Batch(), hinge = (this.rimHinge = new Group()), hung = (this.hung = new Group());
    hinge.position.set(0, HINGE.y, HINGE.z); hung.position.set(0, -HINGE.y, -HINGE.z); hinge.add(hung); this.root.add(hinge); hung.add(rim);
    this.rim = rim;
    const back = h.z - HOOP.radius;
    ring.box(m.metal, '#c24a14', 0, h.y - 0.0022, (back + BOARD.faceZ) / 2 + 0.0008, 0.021, 0.0028, back - BOARD.faceZ + 0.003, 0.0008);
    b.box(m.metal, '#b04010', 0, h.y - 0.008, BOARD.faceZ + 0.0016, 0.026, 0.017, 0.0032, 0.001);
    for (const x of [-0.009, 0.009]) {
      for (const y of [-0.0035, -0.0125]) b.rod(m.metal, '#d9d9d6', [x, h.y + y, BOARD.faceZ + 0.003], [x, h.y + y, BOARD.faceZ + 0.0044], 0.0013, 6);
      ring.rod(m.metal, '#c24a14', [x, h.y - 0.0135, BOARD.faceZ + 0.003], [x * 1.6, h.y - 0.002, back + 0.004], 0.0011, 8);
    }
    for (let i = 0; i < 12; i++) { // net hooks under the ring
      const a = (i / 12) * Math.PI * 2, R = HOOP.radius;
      ring.rod(m.metal, '#c24a14', [Math.cos(a) * R, h.y - HOOP.tube * 0.7, h.z + Math.sin(a) * R], [Math.cos(a) * R, h.y - HOOP.tube - 0.0013, h.z + Math.sin(a) * R], 0.0006, 5);
    }

    const { width: w, height: ht, centerY: y, faceZ: z, thickness: t } = BOARD;
    const glass = new Mesh(new RoundedBoxGeometry(w - 0.004, ht - 0.004, t * 0.8, 2, 0.001), m.glass);
    glass.position.set(0, y, BOARD.centerZ); glass.renderOrder = 3; this.root.add(glass);
    const white = '#f4f6f5', e = 0.0045;
    for (const k of [-1, 1]) {
      b.box(m.gloss, white, 0, y + k * (ht / 2 - e / 2), BOARD.centerZ, w, e, t, 0.0012);
      b.box(m.gloss, white, k * (w / 2 - e / 2), y, BOARD.centerZ, e, ht, t, 0.0012);
      b.box(m.metal, '#8f9698', k * w * 0.3, y, BOARD.centerZ - t / 2 - 0.003, 0.005, ht - 0.01, 0.005, 0.001);
    }
    // Target square, 24 by 18 inches at regulation, scaled with the board.
    const sw = 0.084, sh = 0.062, sy = h.y + 0.004 + sh / 2, l = 0.0032;
    for (const k of [-1, 1]) {
      b.box(m.gloss, white, 0, sy + k * (sh / 2 - l / 2), z + 0.0002, sw, l, 0.0008, 0.0002, 1);
      b.box(m.gloss, white, k * (sw / 2 - l / 2), sy, z + 0.0002, l, sh, 0.0008, 0.0002, 1);
    }
    const count = (this.basketFace = new Mesh(new PlaneGeometry(0.1, 0.05), new MeshBasicMaterial({ map: this.baskets.texture, transparent: true, depthWrite: false, toneMapped: false })));
    count.position.set(0, sy + sh / 2 + 0.0305, z + 0.0006); count.renderOrder = 4; this.root.add(count);
    // Bottom and corner padding.
    b.box(m.padding, C.ink, 0, y - ht / 2 - 0.0005, BOARD.centerZ, w + 0.004, 0.009, t + 0.004, 0.003, 3);
    for (const k of [-1, 1]) b.box(m.padding, C.ink, k * (w / 2 + 0.0003), y - ht / 2 + 0.013, BOARD.centerZ, 0.007, 0.034, t + 0.004, 0.003, 3);

    b.build(this.root); ring.build(hung);
    // Support: padded base, mast, twin arms.
    const P = SUPPORT.pole, F = ARENA.floorY, B = SUPPORT.base;
    stage.box(m.padding, C.ink, 0, F + B.h / 2, B.z, B.w, B.h, B.d, 0.006, 4);
    stage.box(m.padding, '#0a2c36', 0, F + B.h * 0.5, B.z + B.d / 2, B.w * 0.985, 0.0006, 0.0008, 0.0003, 1);
    stage.box(m.padding, C.ink, P.x, F + 0.09, P.z, P.w + 0.009, 0.09, P.d + 0.004, 0.005, 4);
    stage.box(m.metal, '#3b4246', P.x, (F + P.top) / 2, P.z, P.w * 0.72, P.top - F, P.d * 0.72, 0.002);
    for (const k of [-1, 1]) {
      stage.rod(m.metal, '#59636a', [k * 0.006, P.top - 0.012, P.z], [k * w * 0.3, y + 0.03, BOARD.centerZ - 0.006], 0.003);
      stage.rod(m.metal, '#59636a', [k * 0.006, P.top - 0.07, P.z], [k * w * 0.3, y - 0.035, BOARD.centerZ - 0.006], 0.0024);
    }
    const S = SCOREBOARD;
    for (const k of [-1, 1]) score.rod(m.metal, '#59636a', [k * w * 0.3, y + ht / 2 - 0.01, BOARD.centerZ - 0.006], [k * w * 0.3, S.y - S.height / 2, S.z], 0.0024);
    score.box(m.satin, '#101315', 0, S.y, S.z, S.width, S.height, S.depth, 0.004, 3);
    score.box(m.metal, C.brass, 0, S.y + S.height / 2 + 0.0004, S.z, S.width - 0.012, 0.0016, S.depth - 0.006, 0.0006);
    const face = new Mesh(new PlaneGeometry(S.width - 0.01, S.height - 0.009), new MeshBasicMaterial({ map: this.scoreboard.texture, toneMapped: false }));
    face.position.set(0, S.y, S.z + S.depth / 2 + 0.0004); this.scoreGroup.add(face); score.build(this.scoreGroup);
    const logo = new Mesh(new PlaneGeometry(0.052, 0.013), new MeshStandardMaterial({ map: labelTexture('PA', { w: 256, h: 64, bg: null, fg: C.cream, size: 62 }), transparent: true, roughness: 0.7 }));
    logo.position.set(0, F + B.h * 0.7, B.z + B.d / 2 + 0.0006); this.stage.add(logo);
  }

  #stands(b) {
    const m = this.mat, S = STANDS, F = ARENA.floorY, len = S.z1 - S.z0, zc = (S.z0 + S.z1) / 2;
    const rowW = (S.x1 - S.x0) / S.rows, per = 15, pitch = len / per;
    const seat = mergeGeometries([
      new RoundedBoxGeometry(0.0135, 0.0032, 0.0142, 1, 0.0014).translate(0.0005, 0.0062, 0),
      new RoundedBoxGeometry(0.0028, 0.0125, 0.0142, 1, 0.0013).rotateZ(-0.16).translate(0.0082, 0.0122, 0),
      new BoxGeometry(0.0025, 0.006, 0.003).toNonIndexed().translate(0.002, 0.003, 0),
    ]);
    const seats = new InstancedMesh(seat, new MeshStandardMaterial({ roughness: 0.42 }), 2 * S.rows * per);
    let n = 0;
    const cols = [new Color('#14505f'), new Color('#0f4250'), new Color('#1a5f70')], cream = new Color('#e4d9c0');
    for (const k of [-1, 1]) {
      for (let r = 0; r < S.rows; r++) {
        const h = S.rowH * (r + 1), x = S.x0 + rowW * (r + 0.5);
        b.box(m.satin, r % 2 ? '#2a3034' : '#242a2e', k * x, F + h / 2, zc, rowW, h, len, 0.0008, 1);
        b.box(m.metal, C.brass, k * (x - rowW / 2 + 0.0006), F + h, zc, 0.001, 0.001, len, 0.0003, 1);
        for (let i = 0; i < per; i++) {
          if (i === 7) continue; // centre aisle
          const z = S.z0 + pitch * (i + 0.5);
          q.setFromAxisAngle(p.set(0, 1, 0), k > 0 ? 0 : Math.PI);
          seats.setMatrixAt(n, m4.compose(p.set(k * x, F + h, z), q, s.set(1, 1, 1)));
          seats.setColorAt(n++, r === 0 && (i < 2 || i > 12) ? cream : cols[(i * 7 + r * 3 + (k > 0 ? 1 : 0)) % 3]);
        }
        b.box(m.satin, '#3a4146', k * (x - rowW / 4), F + h - S.rowH / 4, zc, rowW / 2, S.rowH / 2, pitch * 0.7, 0.0004, 1);
      }
      const top = F + S.rowH * S.rows + 0.022, xo = k * (S.x1 - 0.001);
      for (const z of [S.z0 + 0.002, zc, S.z1 - 0.002]) b.rod(m.metal, C.brass, [xo, F, z], [xo, top, z], 0.0011, 8);
      b.rod(m.metal, C.brass, [xo, top, S.z0 + 0.002], [xo, top, S.z1 - 0.002], 0.0012, 8);
      b.rod(m.metal, C.brass, [xo, top - 0.01, S.z0 + 0.002], [xo, top - 0.01, S.z1 - 0.002], 0.0008, 8);
    }
    seats.count = n; seats.computeBoundingSphere(); this.stage.add(seats);
  }

  #boards(b) {
    const F = ARENA.floorY, L = LED, m = this.mat, len = L.z1 - L.z0, zc = (L.z0 + L.z1) / 2;
    const parts = [];
    const strip = (w, uv0, make) => {
      const g = new PlaneGeometry(w, L.h - 0.004); const uv = g.attributes.uv;
      for (let i = 0; i < 4; i++) uv.setX(i, uv0 + uv.getX(i) * (w / 0.62));
      make(g); parts.push(g);
    };
    for (const k of [-1, 1]) {
      b.box(m.satin, '#0c0e10', k * L.x, F + L.h / 2, zc, L.t, L.h, len, 0.001, 1);
      strip(len - 0.004, k > 0 ? 0 : 0.5, (g) => g.rotateY(-k * Math.PI / 2).translate(k * (L.x - L.t / 2 - 0.0003), F + L.h / 2, zc));
      b.box(m.satin, '#0c0e10', k * 0.135, F + L.h / 2, -0.212, 0.165, L.h, L.t, 0.001, 1);
      strip(0.161, k > 0 ? 0.33 : 0, (g) => g.translate(k * 0.135, F + L.h / 2, -0.212 + L.t / 2 + 0.0003));
    }
    this.ledMaterial = new MeshBasicMaterial({ map: this.led.texture, toneMapped: false });
    this.stage.add(new Mesh(mergeGeometries(parts), this.ledMaterial));
  }

  #dispenser() {
    const g = new Group(), b = new Batch(), m = this.mat, D = DISPENSER, F = ARENA.floorY;
    // Built for the right side; the whole group mirrors for left-handed play.
    b.box(m.gloss, '#0d2329', D.x, F + 0.026, D.z, D.w, 0.052, D.d, 0.004, 3);
    b.box(m.gloss, '#0d2329', D.x, F + D.h - 0.004, D.z, D.w, 0.008, D.d, 0.003, 3);
    b.box(m.metal, C.brass, D.x, F + 0.0525, D.z, D.w - 0.004, 0.0012, D.d - 0.004, 0.0004);
    b.box(m.metal, C.brass, D.x, F + D.h - 0.0085, D.z, D.w - 0.004, 0.0012, D.d - 0.004, 0.0004);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.rod(m.metal, C.brass, [D.x + x * (D.w / 2 - 0.005), F + 0.05, D.z + z * (D.d / 2 - 0.005)], [D.x + x * (D.w / 2 - 0.005), F + D.h - 0.006, D.z + z * (D.d / 2 - 0.005)], 0.0014, 8);
    for (const dx of D.cradles) {
      b.ring(m.metal, C.brass, D.x + dx, D.cradleY + 0.0065, D.cradleZ, 0.0125, 0.0014, 8, 32);
      b.box(m.satin, '#15191c', D.x + dx, F + 0.0045, D.cradleZ, 0.031, 0.009, 0.034, 0.003, 3);
      b.rod(m.satin, '#0a0c0d', [D.x + dx, F + 0.006, D.cradleZ], [D.x + dx, D.cradleY + 0.0055, D.cradleZ], 0.0128, 24);
    }
    // Outlet mouths
    for (const dx of D.cradles) {
      const t = new TorusGeometry(0.0178, 0.0012, 8, 32); t.translate(D.x + dx, F + 0.026, D.z + D.d / 2 + 0.0002); b.add(m.metal, t, C.brass);
      const c = new CylinderGeometry(0.0172, 0.0172, 0.0006, 28); c.rotateX(Math.PI / 2); c.translate(D.x + dx, F + 0.026, D.z + D.d / 2 + 0.0001); b.add(m.satin, c, '#020303');
    }
    b.build(g);
    const glass = new Mesh(new RoundedBoxGeometry(D.w - 0.006, D.h - 0.06, D.d - 0.006, 2, 0.003), m.glass);
    glass.position.set(D.x, F + 0.0725, D.z); glass.renderOrder = 3; g.add(glass);
    this.dispenser = g; this.stage.add(g);

    const tee = new Batch(), T = FLICK_TEE, t = new Group();
    tee.ring(m.metal, C.brass, T.x, T.y - 0.0135, T.z, 0.0115, 0.0012, 8, 32);
    tee.rod(m.metal, C.brass, [T.x, F, T.z], [T.x, T.y - 0.022, T.z], 0.0016, 10);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; tee.rod(m.metal, C.brass, [T.x, T.y - 0.022, T.z], [T.x + Math.cos(a) * 0.0115, T.y - 0.0135, T.z + Math.sin(a) * 0.0115], 0.0009, 6); }
    tee.rod(m.satin, C.charcoal, [T.x, F, T.z], [T.x, F + 0.003, T.z], 0.016, 28);
    tee.build(t); this.tee = t; this.stage.add(t); t.visible = false;
  }

  #menuButton() {
    const B = MENU_BUTTON, g = new Group();
    const ring = new Mesh(new CylinderGeometry(B.r + 0.004, B.r + 0.005, 0.006, 40), new MeshStandardMaterial({ color: C.brass, metalness: 1, roughness: 0.28 }));
    ring.position.set(0, -0.002, 0);
    const cap = new Mesh(new CylinderGeometry(B.r - 0.001, B.r, 0.007, 40), [
      new MeshStandardMaterial({ color: '#8e2f12', roughness: 0.35 }),
      new MeshStandardMaterial({ map: labelTexture('MENU', { w: 128, h: 128, bg: '#c8481c', fg: '#fff3e2', size: 44, spacing: '2px' }), roughness: 0.35 }),
      new MeshStandardMaterial({ color: '#8e2f12' }),
    ]);
    cap.position.y = 0.004; cap.rotation.y = Math.PI / 2;
    // Cylinder caps are mapped with +Z at the bottom, so the label already reads from the player's seat.
    g.add(ring, cap); g.position.set(B.x, B.y, B.z);
    this.menuCap = cap; this.menuButton = g; this.root.add(g);
  }

  #balls() {
    const geo = new SphereGeometry(BALL.radius, 36, 24);
    this.ballShapes = [geo, new SphereGeometry(BALL.radius, 72, 48)]; // the finer one for balls you hold at real size
    this.ballMesh = new InstancedMesh(geo, this.mat.ball, this.sim.balls.length + 6);
    this.ballMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.ballMesh.frustumCulled = false; this.ballMesh.matrixAutoUpdate = false;
    this.root.add(this.ballMesh);
    this.heldMesh = new InstancedMesh(geo, this.mat.heldBall, 2);
    this.heldMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    Object.assign(this.heldMesh, { frustumCulled: false, matrixAutoUpdate: false, renderOrder: 7, count: 0, visible: false });
    this.root.add(this.heldMesh);
    this.heldOpacity = 0.55;
  }

  #trajectory() {
    this.arc = new InstancedMesh(new SphereGeometry(1, 10, 8), new MeshBasicMaterial({ color: '#fff3df', transparent: true, opacity: 0.85, depthWrite: false }), TRAIL);
    this.arc.frustumCulled = false; this.arc.visible = false; this.arc.renderOrder = 6;
    this.halo = new Mesh(new RingGeometry(HOOP.radius + 0.004, HOOP.radius + 0.0065, 64).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#8ff0c4', transparent: true, opacity: 0.9, side: DoubleSide, depthWrite: false }));
    this.halo.position.set(HOOP.center.x, HOOP.center.y + 0.001, HOOP.center.z); this.halo.visible = false; this.halo.renderOrder = 6;
    // Where the last miss went, to compare with the suggested path.
    this.lastArc = new InstancedMesh(this.arc.geometry, new MeshBasicMaterial({ color: '#ff8a4c', transparent: true, opacity: 0.6, depthWrite: false }), TRAIL);
    this.lastArc.frustumCulled = false; this.lastArc.visible = false; this.lastArc.renderOrder = 6;
    this.root.add(this.arc, this.halo, this.lastArc);
  }

  /** @param {Float32Array|null} pts arena-local points */
  setTrajectory(pts, count, onTarget) {
    this.arc.visible = !!pts && count > 0;
    this.halo.visible = !!pts && onTarget;
    if (!this.arc.visible) return;
    this.#dots(this.arc, pts, count, 0.0026);
    this.arc.material.color.set(onTarget ? '#8ff0c4' : '#fff3df');
  }

  setLastThrow(pts, count = 0) {
    this.lastArc.visible = !!pts && count > 0;
    if (this.lastArc.visible) this.#dots(this.lastArc, pts, count, 0.0019);
  }

  #dots(mesh, pts, count, size) {
    const n = Math.min(TRAIL, count);
    for (let i = 0; i < n; i++) {
      const r = size * (1 - (i / TRAIL) * 0.55);
      m4.makeScale(r, r, r).setPosition(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
      mesh.setMatrixAt(i, m4);
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
  }

  setSide(side) {
    this.dispenser.scale.x = side; this.side = side;
    this.#fillWindow();
  }

  /** @param {boolean} scoreboard keep the scoreboard over a hoop that stands alone, for timed games */
  setHoopOnly(on, scoreboard) { this.stage.visible = !on; this.scoreGroup.visible = !on || scoreboard; }

  /** Things that must not grow with the arena: ball smoothness goes up, the menu button keeps its real size. */
  setScale(scale, loose) {
    this.ballMesh.geometry = this.heldMesh.geometry = this.ballShapes[scale > ARENA.courtScale ? 1 : 0];
    this.party.setScale(scale);
    this.mat.grain.value = 1 + 1.2 * realness(scale); // leather grain is much coarser on a mini ball
    this.menuButton.scale.setScalar(loose ? 1 / scale : 1);
  }

  /** On the deck, or at `at` (arena-local) when there is no deck. */
  placeMenuButton(at) {
    const B = MENU_BUTTON;
    if (at) this.menuButton.position.set(at.x, at.y, at.z); else this.menuButton.position.set(B.x * this.side, B.y, B.z);
  }

  /** Decorative balls behind the dispenser glass, drawn with the live ones. */
  #fillWindow() {
    const D = DISPENSER, F = ARENA.floorY, k = this.side ?? 1;
    const spots = [[-0.034, 0.072, 0], [0.004, 0.072, 0.001], [0.038, 0.072, -0.001]];
    this.window = spots.map(([x, y, z], i) => {
      q.setFromAxisAngle(p.set(0.4, 0.8, 0.2).normalize(), i * 1.9 + 0.7);
      return new Matrix4().compose(p.set(k * (D.x + x), F + y, D.z + z), q, s.set(1, 1, 1));
    });
  }

  /** Baskets made in this game, on the backboard. */
  setBaskets(n) { if (this.baskets.set(n)) this.basketPop = 1; }

  flash(strength = 1) { this.rimFlash = Math.max(this.rimFlash, strength); }

  update(dt, arenaInverse, menuPress) {
    const { sim } = this;
    let held = 0, n = 0; // only balls in play are sent to the GPU
    for (const b of sim.balls) {
      if (b.state === 'pool') continue;
      let k = b.state === 'live' && b.landed > FADE.start ? Math.max(0.02, (FADE.end - b.landed) / (FADE.end - FADE.start)) : 1;
      if (sim.hoopOnly) k *= b.state === 'parked' ? Math.max(0.05, b.serveT) : b.state === 'live' && b.vel.y < 0 ? Math.min(1, Math.max(0.02, (b.renderPos.y - b.sink) / 0.1)) : 1;
      m4.compose(p.copy(b.renderPos), q.copy(b.renderQuat), s.set(k, k, k));
      if (b.held && this.heldOpacity > 0 && held < 2) this.heldMesh.setMatrixAt(held++, m4);
      this.ballMesh.setMatrixAt(n++, m4);
    }
    if (this.stage.visible) for (const w of this.window) this.ballMesh.setMatrixAt(n++, w);
    this.ballMesh.count = n;
    this.ballMesh.instanceMatrix.needsUpdate = true;
    this.heldMesh.count = held; this.heldMesh.visible = held > 0;
    this.heldMesh.material.opacity = this.heldOpacity;
    if (held) this.heldMesh.instanceMatrix.needsUpdate = true;
    if (this.stage.visible) updateBallUniforms(this.uniforms, sim, arenaInverse);
    const spring = sim.physics.rim; this.rimHinge.rotation.x = spring.prev + (spring.angle - spring.prev) * sim.alpha;
    this.net.update();
    this.led.update(dt);
    this.rimFlash = Math.max(0, this.rimFlash - dt * 1.8);
    this.basketPop = Math.max(0, this.basketPop - dt * 3); this.basketFace.scale.setScalar(1 + 0.22 * this.basketPop * this.basketPop);
    this.party.update(dt, sim.balls);
    const { glow } = this.party, rim = Math.max(this.rimFlash, glow * 1.3);
    this.mat.rim.emissive.setRGB(0.55 * rim, 0.17 * rim, 0.02 * rim);
    this.ledMaterial.color.setRGB(1 + glow * 0.9, 1 + glow * 0.35, 1 - glow * 0.35);
    this.menuCap.position.y = 0.004 - menuPress * 0.004;
  }
}

/** Hands as depth-only shapes: your real hands, seen through passthrough, cover the ball correctly. */
export class HandOccluder {
  constructor(bones) {
    this.group = new Group();
    const depth = new MeshBasicMaterial({ colorWrite: false });
    const ghost = new MeshStandardMaterial({ color: '#9fd4dc', transparent: true, opacity: 0.35, roughness: 0.5 });
    this.materials = { depth, ghost };
    this.bones = bones;
    // A unit capsule body plus separate joint spheres avoids distorting capsule ends.
    this.links = new InstancedMesh(new CylinderGeometry(1, 1, 1, 10, 1, true), depth, bones.length * 2);
    this.joints = new InstancedMesh(new SphereGeometry(1, 12, 8), depth, bones.length * 4);
    for (const m of [this.links, this.joints]) { m.frustumCulled = false; m.renderOrder = -20; m.visible = false; this.group.add(m); }
    this.up = new Vector3(0, 1, 0); this.d = new Vector3();
  }

  update(hands, mode) {
    const mat = mode === 'ghost' ? this.materials.ghost : this.materials.depth;
    this.links.material = mat; this.joints.material = mat;
    let n = 0, j = 0;
    if (mode !== 'off') for (const h of hands) {
      if (!h.tracked) continue;
      for (const [a, b, r0] of this.bones) {
        const A = h.world[a], B = h.world[b], r = r0 * 0.94;
        this.d.subVectors(B, A); const l = this.d.length(); if (l < 1e-5) continue;
        q.setFromUnitVectors(this.up, this.d.divideScalar(l));
        this.links.setMatrixAt(n++, m4.compose(p.copy(A).addScaledVector(this.d, l / 2), q, s.set(r, l, r)));
        this.joints.setMatrixAt(j++, m4.makeScale(r, r, r).setPosition(A));
        this.joints.setMatrixAt(j++, m4.makeScale(r, r, r).setPosition(B));
      }
    }
    this.links.count = n; this.joints.count = j;
    this.links.visible = this.joints.visible = n > 0;
    if (n) { this.links.instanceMatrix.needsUpdate = true; this.joints.instanceMatrix.needsUpdate = true; }
  }
}
