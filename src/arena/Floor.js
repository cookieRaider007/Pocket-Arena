import { Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, Vector4, Matrix4 } from 'three';
import { ARENA, BALL, BOARD, COURT, HOOP, SCOREBOARD } from '../core/layout.js';

const MAX = 8;
/** Uniforms shared by the hardwood and the table shadow. */
export function createBallUniforms() {
  return { uBalls: { value: Array.from({ length: MAX }, () => new Vector4()) }, uArenaInv: { value: new Matrix4() }, uDetail: { value: 1 }, uBallR: { value: BALL.radius } };
}

/** Write the balls nearest the floor into the uniforms. */
export function updateBallUniforms(u, sim, arenaInverse) {
  u.uArenaInv.value.copy(arenaInverse);
  u.uBallR.value = BALL.radius;
  let n = 0;
  for (const b of sim.balls) {
    if (b.state === 'pool' || n >= MAX) continue;
    u.uBalls.value[n++].set(b.renderPos.x, b.renderPos.y, b.renderPos.z, 1);
  }
  for (; n < MAX; n++) u.uBalls.value[n].w = 0;
}

const f = (x) => x.toFixed(5);

/**
 * Hardwood with baked light, plus contact shadows and reflections of the balls, rim and
 * backboard. Both are solved analytically in the fragment shader: no shadow maps, no
 * second render of the scene, and the result stays sharp however close you lean in.
 */
export function createFloor(tex, uniforms) {
  const w = COURT.floorHalfWidth * 2;
  const geo = new PlaneGeometry(w, ARENA.depth);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, ARENA.floorY, 0);
  const mat = new MeshStandardMaterial({ map: tex.courtAlbedo, normalMap: tex.courtNormal, roughnessMap: tex.courtOrm, roughness: 1, metalness: 0 });
  mat.normalScale.set(0.55, 0.55);
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uLight: { value: tex.courtOrm } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uArenaInv;\nvarying vec3 vArena;\nvarying vec3 vEye;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArena = position;\nvEye = (uArenaInv * vec4(cameraPosition, 1.0)).xyz - position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec4 uBalls[${MAX}];
uniform float uDetail;
uniform float uBallR;
uniform sampler2D uLight;
varying vec3 vArena;
varying vec3 vEye;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float baked = texture2D(uLight, vMapUv).r;
float shade = mix(0.3, 1.0, baked);
for (int i = 0; i < ${MAX}; i++) {
  if (uBalls[i].w < 0.5) continue;
  vec3 d = uBalls[i].xyz - vArena;
  float h = max(d.y - uBallR, 0.0);
  float l2 = dot(d, d);
  // Ambient occlusion of a sphere above a plane.
  shade *= 1.0 - 0.75 * clamp(d.y * uBallR * uBallR / (l2 * sqrt(l2)), 0.0, 1.0);
  // Penumbra widens and fades as the ball rises.
  float r = length(d.xz + vec2(0.0, 0.16) * h);
  float pen = uBallR * 0.35 + h * 0.42;
  shade *= 1.0 - 0.5 * exp(-h * 5.0) * (1.0 - smoothstep(uBallR * 0.8 - pen * 0.5, uBallR * 0.9 + pen, r));
}
diffuseColor.rgb *= shade;`)
      .replace('#include <opaque_fragment>', `
if (uDetail > 0.5) {
  vec3 V = normalize(vEye);
  vec3 R = vec3(-V.x, V.y, -V.z);
  float fres = 0.11 + 0.6 * pow(1.0 - V.y, 4.0);
  vec4 refl = vec4(0.0);
  // Backboard: a bright frame and target around faint glass.
  float t = (${f(BOARD.faceZ)} - vArena.z) / min(R.z, -1e-4);
  if (t > 0.0) {
    vec2 q = vec2(vArena.x + R.x * t, vArena.y + R.y * t - ${f(BOARD.centerY)});
    vec2 e = abs(q) - vec2(${f(BOARD.width / 2)}, ${f(BOARD.height / 2)});
    float edge = max(e.x, e.y), soft = 0.002 + t * 0.012;
    float inside = 1.0 - smoothstep(-soft, soft, edge);
    float frame = inside * smoothstep(-0.007 - soft, -0.004 + soft, edge);
    refl = mix(refl, vec4(0.86, 0.9, 0.92, 1.0), max(frame, inside * 0.22));
    vec2 s = abs(vec2(vArena.x + R.x * t, vArena.y + R.y * t - ${f(SCOREBOARD.y)})) - vec2(${f(SCOREBOARD.width / 2)}, ${f(SCOREBOARD.height / 2)});
    float sb = 1.0 - smoothstep(-soft, soft, max(s.x, s.y));
    refl = mix(refl, vec4(0.5, 0.26, 0.08, 1.0), sb * 0.8);
  }
  float tr = (${f(HOOP.center.y)} - vArena.y) / max(R.y, 1e-3);
  vec2 rp = vArena.xz + R.xz * tr - vec2(0.0, ${f(HOOP.center.z)});
  float rs = 0.0012 + tr * 0.006;
  refl = mix(refl, vec4(0.85, 0.27, 0.05, 1.0), 1.0 - smoothstep(${f(HOOP.tube)}, ${f(HOOP.tube)} + rs * 2.0, abs(length(rp) - ${f(HOOP.radius)})));
  for (int i = 0; i < ${MAX}; i++) {
    if (uBalls[i].w < 0.5) continue;
    vec3 d = uBalls[i].xyz - vArena;
    float b = dot(d, R);
    if (b < 0.0) continue;
    float m = sqrt(max(dot(d, d) - b * b, 0.0));
    float s2 = 0.0008 + b * 0.02;
    float c = 1.0 - smoothstep(uBallR - s2, uBallR + s2, m);
    refl = mix(refl, vec4(vec3(0.72, 0.25, 0.07) * (1.05 - 0.6 * m / uBallR), 1.0), c);
  }
  outgoingLight = mix(outgoingLight, refl.rgb * 0.8, refl.a * fres * mix(1.0, 0.6, roughnessFactor * 1.6));
}
#include <opaque_fragment>`);
  };
  const mesh = new Mesh(geo, mat);
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Soft shadow that seats the arena (and any escaped balls) on the real table. */
export function createTableShadow(uniforms) {
  const geo = new PlaneGeometry(1.7, 1.4);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.0012, 0);
  const mat = new ShaderMaterial({
    uniforms: { ...uniforms, uStrength: { value: 0.62 } },
    transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
uniform vec4 uBalls[${MAX}]; uniform float uStrength; uniform float uBallR; varying vec3 vP;
void main(){
  vec2 q = abs(vP.xz) - vec2(${f(ARENA.width / 2 - 0.012)}, ${f(ARENA.depth / 2 - 0.012)});
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  float a = uStrength * (0.62 * exp(-max(d, 0.0) / 0.014) + 0.38 * exp(-max(d, 0.0) / 0.055));
  if (d < -0.012) discard;
  for (int i = 0; i < ${MAX}; i++) {
    if (uBalls[i].w < 0.5 || d < 0.0) continue;
    vec3 e = uBalls[i].xyz - vP; float h = max(e.y - uBallR, 0.0);
    float pen = 0.008 + h * 0.45;
    a = max(a, 0.6 * exp(-h * 12.0) * (1.0 - smoothstep(0.004, uBallR + pen, length(e.xz))));
  }
  a *= 1.0 - smoothstep(0.55, 0.7, max(abs(vP.x) * 0.82, abs(vP.z)));
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -5;
  return mesh;
}
