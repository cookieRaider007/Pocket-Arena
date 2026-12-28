import { MeshStandardMaterial } from 'three';

/**
 * Classic game ball: orange-brown pebbled leather, eight panels, black seams, no markings.
 *
 * Seams are computed per pixel from the position on the sphere, so they stay crisp when a real-size
 * ball fills your view. The grain is one small repeating patch projected from three sides, which
 * needs a tenth of the memory of a full set of ball textures.
 */
export function createBallMaterial(leather, uGrain, options = {}) {
  const mat = new MeshStandardMaterial({ color: '#b25a24', roughness: 0.6, metalness: 0, ...options });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLeather: { value: leather }, uGrain });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOnBall;\nvarying mat3 vToView;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vOnBall = normal;
#ifdef USE_INSTANCING
vToView = normalMatrix * mat3(instanceMatrix);
#else
vToView = normalMatrix;
#endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uLeather;
uniform float uGrain;
varying vec3 vOnBall;
varying mat3 vToView;
const float SEAM = 0.026; // half width, as a fraction of the radius

/** Distance to the nearest seam (x) and the direction away from it (yzw), on a unit sphere. */
vec4 seams(vec3 n) {
  float best = abs(asin(clamp(n.y, -1.0, 1.0)));
  vec3 away = sign(n.y) * (vec3(0.0, 1.0, 0.0) - n * n.y);
  float d = abs(asin(clamp(n.x, -1.0, 1.0)));
  if (d < best) { best = d; away = sign(n.x) * (vec3(1.0, 0.0, 0.0) - n * n.x); }
  // Two loops, one around each side: wider towards the front and back than towards the top.
  float r2 = max(dot(n.yz, n.yz), 1e-5), side = acos(min(1.0, abs(n.x)));
  float loop = side - (0.9 - 0.15 * (n.y * n.y - n.z * n.z) / r2);
  if (abs(loop) * 0.97 < best) { best = abs(loop) * 0.97; away = -sign(loop) * sign(n.x) * (vec3(1.0, 0.0, 0.0) - n * n.x); }
  return vec4(best, away / max(length(away), 1e-4));
}`)
      .replace('#include <map_fragment>', `
vec3 onBall = normalize(vOnBall);
vec4 seam = seams(onBall);
float soft = (length(dFdx(vOnBall)) + length(dFdy(vOnBall))) * 0.7;
float groove = 1.0 - smoothstep(SEAM - soft, SEAM + soft, seam.x);
float flatten = smoothstep(SEAM * 1.1, SEAM * 2.2, seam.x); // the grain is pressed flat beside a seam
vec3 face = pow(abs(onBall), vec3(10.0));
face /= face.x + face.y + face.z;
vec3 gx = texture2D(uLeather, onBall.zy * uGrain).xyz, gy = texture2D(uLeather, onBall.xz * uGrain + 0.37).xyz, gz = texture2D(uLeather, onBall.xy * uGrain + 0.71).xyz;
float bump = mix(0.75, gx.z * face.x + gy.z * face.y + gz.z * face.z, flatten);
diffuseColor.rgb *= 0.62 + 0.46 * bump;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.0065, 0.006, 0.006), groove);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness + 0.16 * (0.75 - bump), 0.62, groove);')
      .replace('#include <normal_fragment_maps>', `
vec3 tilt = vec3(0.0, gx.yx - 0.5) * face.x + vec3(gy.x - 0.5, 0.0, gy.y - 0.5) * face.y + vec3(gz.xy - 0.5, 0.0) * face.z;
float wall = smoothstep(SEAM * 0.35, SEAM * 0.95, seam.x) * (1.0 - smoothstep(SEAM * 1.0, SEAM * 2.0, seam.x));
normal = normalize(vToView * (onBall + tilt * 1.5 * flatten - seam.yzw * wall * 0.85));`);
  };
  mat.customProgramCacheKey = () => 'ball';
  return mat;
}
