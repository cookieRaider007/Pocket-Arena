import { GreaterDepth, Color, MeshBasicMaterial, MeshStandardMaterial, Scene, Mesh, BoxGeometry, PMREMGenerator, BackSide, SphereGeometry } from 'three';
import { createBallMaterial } from './BallMaterial.js';

/** Shared palette: maple, petrol ink, brass, cream. */
export const PALETTE = {
  ink: '#0e3b47', inkDeep: '#0a1a20', brass: '#c8963e', cream: '#f6efdf', orange: '#d9571c', walnut: '#4a2c1c', charcoal: '#17191c',
};

/** A handful of shared materials; colours live on vertices so parts can be merged. */
export function createMaterials(tex) {
  const std = (o) => new MeshStandardMaterial({ vertexColors: true, ...o });
  const grain = { value: 1 }; // repeats of the leather patch per ball radius
  return {
    satin: std({ roughness: 0.55, metalness: 0 }),
    gloss: std({ roughness: 0.22, metalness: 0 }),
    metal: std({ roughness: 0.27, metalness: 1 }),
    padding: std({ roughness: 0.72, metalness: 0 }),
    rim: new MeshStandardMaterial({ color: '#d8480f', roughness: 0.3, metalness: 0.45 }),
    glass: new MeshStandardMaterial({ color: '#cfe4ea', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.19, envMapIntensity: 1.9, depthWrite: false }),
    walnut: new MeshStandardMaterial({ map: tex.walnut, roughness: 0.38, metalness: 0 }),
    ball: createBallMaterial(tex.leather, grain),
    // The part of a held ball that a hand covers, drawn as if seen through the hand.
    heldBall: createBallMaterial(tex.leather, grain, { transparent: true, opacity: 0.55, depthFunc: GreaterDepth, depthWrite: false }),
    grain,
    cord: new MeshStandardMaterial({ color: '#f3efe6', roughness: 0.92, metalness: 0 }),
  };
}

/** A small photographic studio, prefiltered once and used for all reflections. */
export function createEnvironment(renderer) {
  const scene = new Scene();
  const box = new BoxGeometry();
  const add = (color, intensity, x, y, z, w, h, d) => {
    const m = new Mesh(box, new MeshBasicMaterial({ color: new Color(color).multiplyScalar(intensity) }));
    m.position.set(x, y, z); m.scale.set(w, h, d); scene.add(m);
  };
  const room = new Mesh(new SphereGeometry(12, 24, 16), new MeshBasicMaterial({ color: new Color('#6f7780').multiplyScalar(0.55), side: BackSide }));
  scene.add(room);
  add('#8a7f74', 0.35, 0, -4, 0, 16, 0.2, 16);
  add('#fff1dc', 9, -1.8, 5, 1.5, 1.3, 0.1, 4.2);
  add('#fff1dc', 9, 1.8, 5, 1.5, 1.3, 0.1, 4.2);
  add('#ffffff', 5, 0, 5, -3.5, 4, 0.1, 0.9);
  add('#cfe2ff', 2.6, -7, 1.5, 0, 0.1, 3, 5);
  add('#ffe2bd', 2.2, 7, 1.8, 1, 0.1, 2.4, 4);
  add('#ffffff', 1.6, 0, 2.2, 7.5, 6, 1.8, 0.1);
  const pmrem = new PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.03);
  pmrem.dispose();
  box.dispose(); room.geometry.dispose();
  scene.traverse((o) => o.material?.dispose());
  return rt;
}
