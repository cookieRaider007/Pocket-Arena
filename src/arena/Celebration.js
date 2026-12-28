import {
  AdditiveBlending, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, RingGeometry, ShaderMaterial, Vector3,
} from 'three';
import { BALL, BOARD, HOOP, realness } from '../core/layout.js';

const PIECES = 180, BURST = 3.6, WAVE = 1.1, EMBERS = 40, EMBER_LIFE = 0.55;

const NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }`;

/**
 * Effects for a run of baskets: a confetti burst and shock wave at every fifth in a row, then a
 * burning rim and an ember trail on each shot until the run ends.
 *
 * Everything moves in shaders. The script only sets a clock, and nothing is drawn (or costs
 * anything) outside a run. At most four draw calls, about 2,000 triangles.
 */
export class Celebration {
  constructor() {
    this.group = new Group();
    this.time = 0; this.started = -99; this.heat = 0; this.hot = false; this.warmUp = 0;
    this.u = { uT: { value: 99 }, uHeat: { value: 0 }, uClock: { value: 0 }, uSize: { value: 1 }, uPace: { value: 1 } };
    this.#confetti(); this.#wave(); this.#flames(); this.#embers();
    for (const m of [this.confetti, this.wave, this.flames, this.embers]) { m.visible = false; m.frustumCulled = false; m.matrixAutoUpdate = false; this.group.add(m); }
  }

  #mesh(geometry, vertexShader, fragmentShader, o = {}) {
    return new Mesh(geometry, new ShaderMaterial({ uniforms: this.u, vertexShader, fragmentShader: fragmentShader.replace(/}\s*$/, '\n#include <colorspace_fragment>\n}'), transparent: true, depthWrite: false, side: DoubleSide, ...o }));
  }

  #confetti() {
    const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(1, 0.6);
    g.index = quad.index; g.setAttribute('position', quad.attributes.position);
    let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const from = new Float32Array(PIECES * 3), vel = new Float32Array(PIECES * 3), look = new Float32Array(PIECES * 4);
    for (let i = 0; i < PIECES; i++) {
      const side = i % 2 ? 1 : -1, top = BOARD.bottomY + BOARD.height; // fired from both top corners of the backboard
      from.set([side * (BOARD.width / 2 - 0.01), top - 0.01, BOARD.faceZ + 0.008], i * 3);
      vel.set([-side * (rnd() * 0.75 - 0.3), 0.1 + rnd() * 0.55, 0.05 + rnd() * 0.75], i * 3);
      look.set([rnd(), rnd() * 6.283, 4 + rnd() * 9, rnd() * 0.12], i * 4);
    }
    g.setAttribute('aFrom', new InstancedBufferAttribute(from, 3)); g.setAttribute('aVel', new InstancedBufferAttribute(vel, 3)); g.setAttribute('aLook', new InstancedBufferAttribute(look, 4));
    g.instanceCount = PIECES;
    this.confetti = this.#mesh(g, `
attribute vec3 aFrom, aVel; attribute vec4 aLook; uniform float uT, uSize, uPace; varying vec3 vCol; varying float vFade;
void main() {
  float t = max(0.0, uT - aLook.w) * uPace, slow = (1.0 - exp(-3.0 * t)) / 3.0; // air stops paper quickly
  vec3 at = aFrom + aVel * slow - vec3(0.0, 0.17 * (t - slow), 0.0);
  at.x += sin(t * 3.0 + aLook.y) * 0.012 * min(1.0, t);
  float a = aLook.y + t * aLook.z, b = aLook.y * 2.0 + t * aLook.z * 0.7;
  vec3 p = position * 0.0085 * uSize;
  p = vec3(p.x, p.y * cos(a), p.y * sin(a)); p = vec3(p.x * cos(b) + p.z * sin(b), p.y, p.z * cos(b) - p.x * sin(b));
  vFade = step(aLook.w, uT) * (1.0 - smoothstep(${(BURST - 0.8).toFixed(1)}, ${BURST.toFixed(1)}, uT));
  vec3 gold = vec3(0.95, 0.55, 0.12), orange = vec3(0.85, 0.2, 0.03), teal = vec3(0.05, 0.42, 0.5), cream = vec3(0.92, 0.85, 0.7);
  vCol = (aLook.x < 0.35 ? gold : aLook.x < 0.6 ? orange : aLook.x < 0.82 ? teal : cream) * (0.65 + 0.35 * abs(cos(a) * cos(b)));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at + p * vFade, 1.0);
}`, 'varying vec3 vCol; varying float vFade; void main() { gl_FragColor = vec4(vCol, vFade); }');
    this.confetti.renderOrder = 7;
  }

  #wave() {
    const g = new RingGeometry(0.9, 1, 72, 1).rotateX(-Math.PI / 2);
    this.wave = this.#mesh(g, `
uniform float uT; varying float vEdge; varying float vFade;
void main() {
  float t = clamp(uT / ${WAVE.toFixed(1)}, 0.0, 1.0), e = 1.0 - pow(1.0 - t, 3.0), r = length(position.xz);
  vEdge = (r - 0.9) * 10.0; vFade = (1.0 - t) * (1.0 - t);
  vec2 dir = position.xz / r;
  float R = ${HOOP.radius.toFixed(4)} * (1.0 + 3.2 * e) + (vEdge - 1.0) * 0.016 * (1.0 + e);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(${HOOP.center.x.toFixed(4)} + dir.x * R, ${HOOP.center.y.toFixed(4)}, ${HOOP.center.z.toFixed(4)} + dir.y * R, 1.0);
}`, 'varying float vEdge; varying float vFade; void main() { gl_FragColor = vec4(1.0, 0.6, 0.18, vFade * vEdge * vEdge); }', { blending: AdditiveBlending });
    this.wave.renderOrder = 7;
  }

  #flames() {
    const h = 0.034, g = new CylinderGeometry(HOOP.radius, HOOP.radius, h, 56, 5, true).translate(HOOP.center.x, HOOP.center.y + h / 2, HOOP.center.z);
    this.flames = this.#mesh(g, `
uniform float uClock, uHeat; varying vec2 vF;
void main() {
  vF = uv; vec3 p = position; vec2 c = vec2(${HOOP.center.x.toFixed(4)}, ${HOOP.center.z.toFixed(4)}), d = normalize(p.xz - c);
  p.xz += d * (0.0016 + sin(uv.x * 37.7 + uClock * 5.0) * 0.0035 * uv.y); // lean and lick, always outside the opening's middle
  p.y = ${HOOP.center.y.toFixed(4)} + (p.y - ${HOOP.center.y.toFixed(4)}) * uHeat;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`, `uniform float uClock, uHeat; varying vec2 vF; ${NOISE}
void main() {
  // Whole numbers of cells around the ring, blended across the join, keep it seamless.
  float x = vF.x * 22.0, up = vF.y * 2.4 - uClock * 2.1;
  float n = mix(noise(vec2(x, up)), noise(vec2(x - 22.0, up)), smoothstep(0.85, 1.0, vF.x)) * 0.65 + noise(vec2(sin(vF.x * 6.2832) * 7.0, cos(vF.x * 6.2832) * 7.0 + up * 1.7)) * 0.35;
  float f = smoothstep(vF.y * 0.95, vF.y * 0.95 + 0.35, n) * (1.0 - vF.y);
  vec3 col = mix(vec3(1.0, 0.07, 0.0), vec3(1.0, 0.5, 0.08), smoothstep(0.25, 0.8, f));
  gl_FragColor = vec4(col, f * 0.85 * uHeat);
}`, { blending: AdditiveBlending });
    this.flames.renderOrder = 6;
  }

  #embers() {
    const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(2, 2);
    g.index = quad.index; g.setAttribute('position', quad.attributes.position);
    this.trail = new InstancedBufferAttribute(new Float32Array(EMBERS * 4).fill(-99), 4).setUsage(DynamicDrawUsage); // place and time of birth
    g.setAttribute('aBorn', this.trail); g.instanceCount = EMBERS; this.next = 0; this.last = new Vector3(9, 9, 9);
    this.embers = this.#mesh(g, `
attribute vec4 aBorn; uniform float uClock; varying vec2 vP; varying float vA;
void main() {
  float a = (uClock - aBorn.w) / ${EMBER_LIFE.toFixed(2)}, on = step(0.0, a) * step(a, 1.0);
  vP = position.xy; vA = (1.0 - a) * on;
  vec4 v = modelViewMatrix * vec4(aBorn.xyz, 1.0);
  float s = length(modelViewMatrix[0].xyz) * ${BALL.radius.toFixed(4)} * mix(0.95, 0.25, clamp(a, 0.0, 1.0)) * on;
  gl_Position = projectionMatrix * (v + vec4(position.xy * s, 0.0, 0.0));
}`, 'varying vec2 vP; varying float vA; void main() { float d = max(0.0, 1.0 - dot(vP, vP)); gl_FragColor = vec4(mix(vec3(1.0, 0.14, 0.01), vec3(1.0, 0.6, 0.15), d * vA), d * d * vA * 0.5); }', { blending: AdditiveBlending });
    this.embers.renderOrder = 5;
  }

  /** Every fifth basket in a row. */
  burst() { this.started = this.time; }

  /** Draw everything once with nothing to see, so the shaders are ready before the first real use. */
  prepare() { this.warmUp = 3; }

  reset() { this.started = -99; this.hot = false; this.heat = 0; }

  setScale(scale) {
    this.u.uSize.value = scale ** -0.45; // paper stays paper-sized next to a real hoop
    this.u.uPace.value = 1 - 0.45 * realness(scale); // and takes its time over the longer way down
  }

  /** Glow from 0 to 1 for the rim and boards. */
  get glow() { const t = this.time - this.started; return Math.max(this.heat * (0.55 + 0.12 * Math.sin(this.time * 5)), t < 1.6 ? 1 - t / 1.6 : 0); }

  update(dt, balls) {
    this.time += dt;
    this.heat += ((this.hot ? 1 : 0) - this.heat) * Math.min(1, dt * (this.hot ? 4 : 2.5));
    if (!this.hot && this.heat < 0.01) this.heat = 0;
    const t = this.time - this.started, warm = this.warmUp > 0; if (warm) this.warmUp--;
    this.u.uT.value = t; this.u.uHeat.value = this.heat; this.u.uClock.value = this.time;
    this.confetti.visible = warm || t < BURST; this.wave.visible = warm || t < WAVE; this.flames.visible = this.embers.visible = warm || this.heat > 0;
    if (!this.hot) return;
    for (const b of balls) {
      if (b.state !== 'live' || !b.shot?.attempt || b.shot.resolved || this.last.distanceToSquared(b.renderPos) < (BALL.radius * 0.45) ** 2) continue;
      this.last.copy(b.renderPos);
      this.trail.setXYZW(this.next = (this.next + 1) % EMBERS, b.renderPos.x, b.renderPos.y, b.renderPos.z, this.time);
      this.trail.needsUpdate = true;
    }
  }
}
