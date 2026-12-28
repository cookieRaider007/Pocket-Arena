import { BufferAttribute, Color, CylinderGeometry, Matrix4, Mesh, Quaternion, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Collects static parts and emits one mesh per material. */
export class Batch {
  constructor() { this.parts = new Map(); }

  add(material, geometry, color = '#ffffff', matrix = null) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    const c = new Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
    g.setAttribute('color', new BufferAttribute(arr, 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(g);
    geometry.dispose();
    return this;
  }

  box(material, color, x, y, z, w, h, d, r = 0.0015, seg = 2) {
    return this.add(material, new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), color, new Matrix4().makeTranslation(x, y, z));
  }

  /** Cylinder between two points. */
  rod(material, color, a, b, r, radial = 12) {
    const va = new Vector3(...a), vb = new Vector3(...b), d = vb.clone().sub(va), l = d.length();
    const m = new Matrix4().compose(va.add(vb).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()), new Vector3(1, 1, 1));
    return this.add(material, new CylinderGeometry(r, r, l, radial), color, m);
  }

  ring(material, color, x, y, z, R, r, radial = 8, tubular = 40) {
    const g = new TorusGeometry(R, r, radial, tubular); g.rotateX(Math.PI / 2);
    return this.add(material, g, color, new Matrix4().makeTranslation(x, y, z));
  }

  build(parent) {
    for (const [material, list] of this.parts) {
      const mesh = new Mesh(mergeGeometries(list), material);
      list.forEach((g) => g.dispose());
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    this.parts.clear();
  }
}
