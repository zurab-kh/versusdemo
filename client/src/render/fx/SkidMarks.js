import * as THREE from 'three';

const CAPACITY = 1400, WIDTH = 0.17, MIN_STEP = 0.7, MAX_STEP = 9;

/**
 * Rubber left on the road. Each sliding wheel lays short dark quads into a ring buffer, so the
 * oldest marks are overwritten and the cost stays flat however long the race runs.
 */
export class SkidMarks {
  constructor(scene) {
    this.positions = new Float32Array(CAPACITY * 12);
    const index = [];
    for (let i = 0; i < CAPACITY; i++) { const a = i * 4; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(index);
    this.geometry.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(this.geometry, new THREE.MeshBasicMaterial({ color: 0x030306, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    scene.add(mesh);
    this.cursor = 0; this.used = 0;
    this.wheels = new Map(); // key → last point
  }

  /** The wheel `key` is sliding at (x, z). */
  mark(key, x, z) {
    const last = this.wheels.get(key);
    if (!last) { this.wheels.set(key, { x, z, y: this.yo || 0 }); return; }
    const dx = x - last.x, dz = z - last.z, len = Math.hypot(dx, dz);
    if (len < MIN_STEP) return;
    if (len < MAX_STEP) {
      const nx = (-dz / len) * WIDTH, nz = (dx / len) * WIDTH, p = this.positions, o = this.cursor * 12;
      const y0 = last.y + 0.035, y1 = (this.yo || 0) + 0.035;
      p[o] = last.x + nx; p[o + 1] = y0; p[o + 2] = last.z + nz;
      p[o + 3] = last.x - nx; p[o + 4] = y0; p[o + 5] = last.z - nz;
      p[o + 6] = x + nx; p[o + 7] = y1; p[o + 8] = z + nz;
      p[o + 9] = x - nx; p[o + 10] = y1; p[o + 11] = z - nz;
      this.cursor = (this.cursor + 1) % CAPACITY;
      this.used = Math.min(CAPACITY, this.used + 1);
      this.geometry.setDrawRange(0, this.used * 6);
      this.geometry.attributes.position.needsUpdate = true;
    }
    last.x = x; last.z = z; last.y = this.yo || 0;
  }

  /** The wheel regained grip (or the car died): the next mark starts a new streak. */
  lift(key) { this.wheels.delete(key); }
}
