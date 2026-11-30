import * as THREE from 'three';

const POINTS = 22;

/** A fading light ribbon dragged behind a moving point (tail lamps, nitro streaks). */
export class Trail {
  constructor(scene, width = 0.34) {
    this.width = width;
    this.xs = new Float32Array(POINTS); this.zs = new Float32Array(POINTS);
    this.count = 0;
    this.pos = new Float32Array(POINTS * 6);
    this.col = new Float32Array(POINTS * 6);
    const idx = [];
    for (let i = 0; i < POINTS - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
  }

  reset() { this.count = 0; this.mesh.visible = false; }
  dispose(scene) { scene.remove(this.mesh); this.mesh.geometry.dispose(); }

  /** Feed the newest position every frame; `strength` 0..1 scales brightness. */
  update(x, z, y, r, g, b, strength) {
    const { xs, zs } = this;
    if (this.count === 0 || Math.hypot(x - xs[0], z - zs[0]) > 1.1) {
      if (this.count > 0 && Math.hypot(x - xs[0], z - zs[0]) > 30) this.count = 0; // teleported
      xs.copyWithin(1, 0, POINTS - 1); zs.copyWithin(1, 0, POINTS - 1);
      this.count = Math.min(POINTS, this.count + 1);
    }
    xs[0] = x; zs[0] = z;
    this.mesh.visible = strength > 0.02 && this.count > 2;
    if (!this.mesh.visible) return;
    const { pos, col } = this;
    for (let i = 0; i < POINTS; i++) {
      const k = Math.min(i, this.count - 1), n = Math.min(k + 1, this.count - 1), p = Math.max(k - 1, 0);
      let dx = xs[p] - xs[n], dz = zs[p] - zs[n];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const w = this.width * (1 - k / POINTS * 0.6);
      pos[i * 6] = xs[k] - dz * w; pos[i * 6 + 1] = y; pos[i * 6 + 2] = zs[k] + dx * w;
      pos[i * 6 + 3] = xs[k] + dz * w; pos[i * 6 + 4] = y; pos[i * 6 + 5] = zs[k] - dx * w;
      const fade = i >= this.count ? 0 : Math.pow(1 - i / (this.count - 1 || 1), 1.6) * strength;
      for (let v = 0; v < 2; v++) { col[i * 6 + v * 3] = r * fade; col[i * 6 + v * 3 + 1] = g * fade; col[i * 6 + v * 3 + 2] = b * fade; }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}
