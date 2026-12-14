// Verlet cloth cape: a small particle grid pinned along the shoulders of a body group.
// Simulated in world space, so inertia, turning and dashing make it trail and swing on its own.
import * as THREE from 'three';
import { flagged, FLAG_RAW } from './ascii.js';

const G = -9.8, ITER = 6, DAMP = 0.985;

export class Cape {
  // anchor: Object3D whose local frame defines the shoulder line (top edge at y=top, z=back)
  constructor(scene, anchor, { cols = 6, rows = 10, width = 0.42, length = 1.02, top = 1.44, back = -0.15, color = 0x1a2132, hem = 0x55607e } = {}) {
    Object.assign(this, { anchor, cols, rows, width, length, top, back });
    const n = cols * rows;
    this.p = new Float32Array(n * 3); this.o = new Float32Array(n * 3);
    this.geo = new THREE.PlaneGeometry(width, length, cols - 1, rows - 1);
    // trim colour on the bottom row via vertex colours
    const col = new Float32Array(n * 3), base = new THREE.Color(color), trim = new THREE.Color(hem);
    for (let i = 0; i < n; i++) (Math.floor(i / cols) === rows - 1 ? trim : base).toArray(col, i * 3);
    this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // raw shading like the wanderer it belongs to (not glyphs)
    const mat = flagged(new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x05070c, vertexColors: true, side: THREE.DoubleSide }), FLAG_RAW);
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; scene.add(this.mesh);
    // constraints: structural + shear + bend (skip-one), as [i, j, rest]
    this.c = [];
    const dx = width / (cols - 1), dy = length / (rows - 1), idx = (x, y) => y * cols + x;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (x < cols - 1) this.c.push([idx(x, y), idx(x + 1, y), dx]);
      if (y < rows - 1) this.c.push([idx(x, y), idx(x, y + 1), dy]);
      if (x < cols - 1 && y < rows - 1) { const d = Math.hypot(dx, dy); this.c.push([idx(x, y), idx(x + 1, y + 1), d], [idx(x + 1, y), idx(x, y + 1), d]); }
      if (y < rows - 2) this.c.push([idx(x, y), idx(x, y + 2), dy * 2]);
    }
    this._v = new THREE.Vector3(); this.ready = false;
  }
  pin(x, out) {   // world position of the shoulder pin for column x (slightly curved around the back)
    const u = x / (this.cols - 1) - 0.5;
    return out.set(u * this.width, this.top, this.back - (0.25 - u * u) * 0.12).applyMatrix4(this.anchor.matrixWorld);
  }
  reset() {
    const { cols, rows, p, o } = this, dy = this.length / (rows - 1);
    for (let x = 0; x < cols; x++) {
      this.pin(x, this._v);
      for (let y = 0; y < rows; y++) { const i = (y * cols + x) * 3; p[i] = o[i] = this._v.x; p[i + 1] = o[i + 1] = this._v.y - y * dy; p[i + 2] = o[i + 2] = this._v.z; }
    }
    this.ready = true;
  }
  // center: body axis (x,z) for collision; ground: floor height; wind: small world-space push
  update(dt, cx, cz, ground, t, visible) {
    this.mesh.visible = visible;
    this.anchor.updateWorldMatrix(true, false);
    this.pin(0, this._v);
    if (!this.ready || Math.hypot(this._v.x - this.p[0], this._v.z - this.p[2]) > 2) this.reset();
    const { p, o, cols, rows } = this, n = cols * rows, h = Math.min(dt, 1 / 30) / 2;
    const wx = Math.sin(t * 1.3) * 0.6 + Math.sin(t * 3.7) * 0.25, wz = Math.cos(t * 0.9) * 0.4;
    for (let step = 0; step < 2; step++) {
      for (let i = cols; i < n; i++) {   // integrate everything but the pinned top row
        const k = i * 3;
        for (let a = 0; a < 3; a++) {
          const v = (p[k + a] - o[k + a]) * DAMP; o[k + a] = p[k + a];
          p[k + a] += v + (a === 1 ? G : a === 0 ? wx : wz) * h * h;
        }
      }
      for (let x = 0; x < cols; x++) { this.pin(x, this._v); const k = x * 3; o[k] = p[k] = this._v.x; o[k + 1] = p[k + 1] = this._v.y; o[k + 2] = p[k + 2] = this._v.z; }
      for (let it = 0; it < ITER; it++) {
        for (const [i, j, r] of this.c) {
          const a = i * 3, b = j * 3, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6, f = (d - r) / d;
          const wa = i < cols ? 0 : 0.5, wb = j < cols ? 0 : 0.5, s = f / ((wa + wb) || 1);
          p[a] += dx * s * wa; p[a + 1] += dy * s * wa; p[a + 2] += dz * s * wa;
          p[b] -= dx * s * wb; p[b + 1] -= dy * s * wb; p[b + 2] -= dz * s * wb;
        }
        for (let i = cols; i < n; i++) {   // keep out of the body cylinder and above the ground
          // body = cone flaring from the shoulders to the robe hem; move prev too so a push adds no velocity
          const k = i * 3, ex = p[k] - cx, ez = p[k + 2] - cz, d = Math.hypot(ex, ez);
          const R = 0.16 + 0.13 * Math.min(1, Math.max(0, (ground + 1.4 - p[k + 1]) / 1.0));
          if (d < R) { const s = R / (d || 1e-6), nx = cx + ex * s - p[k], nz = cz + ez * s - p[k + 2]; p[k] += nx; p[k + 2] += nz; o[k] += nx; o[k + 2] += nz; }
          if (p[k + 1] < ground + 0.03) { o[k + 1] += ground + 0.03 - p[k + 1]; p[k + 1] = ground + 0.03; }
        }
      }
    }
    const pos = this.geo.attributes.position.array;
    pos.set(p); this.geo.attributes.position.needsUpdate = true; this.geo.computeVertexNormals();
  }
}

// shortcut: self-check runs only under ?debug; it asserts the cloth stays near its rest length after settling
export function selfTestCape() {
  const scene = new THREE.Scene(), body = new THREE.Group(); scene.add(body); body.updateMatrixWorld();
  const cape = new Cape(scene, body);
  for (let i = 0; i < 120; i++) cape.update(1 / 60, 0, 0, 0, i / 60, true);
  const p = cape.p, bottom = (cape.rows - 1) * cape.cols * 3, drop = p[1] - p[bottom + 1];
  console.assert(drop > cape.length * 0.8 && drop < cape.length * 1.15, 'cape should hang to ~its length, got', drop);
  return drop;
}
