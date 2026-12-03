import * as THREE from 'three';

const MAX = 420;
const dir = new THREE.Vector3(), side = new THREE.Vector3(), view = new THREE.Vector3(), mid = new THREE.Vector3();

function streakTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 32;
  const g = c.getContext('2d');
  const across = g.createLinearGradient(0, 0, 0, 32);
  across.addColorStop(0, 'rgba(255,255,255,0)'); across.addColorStop(0.5, 'rgba(255,255,255,1)'); across.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = across; g.fillRect(0, 0, 64, 32);
  // Fade the tail (u = 0) so bullets read as comets, not sticks.
  const along = g.createLinearGradient(0, 0, 64, 0);
  along.addColorStop(0, 'rgba(0,0,0,1)'); along.addColorStop(0.75, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = along; g.fillRect(0, 0, 64, 32);
  return new THREE.CanvasTexture(c);
}

/**
 * Camera-facing glowing streaks: travelling bullet tracers and lightning arcs.
 * One mesh, one draw call; quads are re-aimed at the camera every frame.
 */
export class Streaks {
  constructor(scene) {
    this.items = Array.from({ length: MAX }, () => ({ life: 0 }));
    this.cursor = 0;
    this.pos = new Float32Array(MAX * 12);
    this.col = new Float32Array(MAX * 12);
    const uv = new Float32Array(MAX * 8), idx = [];
    for (let i = 0; i < MAX; i++) {
      uv.set([0, 0, 0, 1, 1, 0, 1, 1], i * 8);
      const a = i * 4; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: streakTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  /** A bullet: the glowing head flies from a to b at `speed`, dragging a tail of `length`. */
  bullet(ax, ay, az, bx, by, bz, color, width = 0.22, speed = 620, length = 16, gain = 1) {
    const item = this.items[this.cursor = (this.cursor + 1) % MAX];
    this.awake = true;
    const total = Math.hypot(bx - ax, by - ay, bz - az) || 1;
    const yo = this.yo || 0;
    Object.assign(item, { ax, ay: ay + yo, az, bx, by: by + yo, bz, color, width, speed, length, total, gain, t: 0, life: total / speed + 0.04, max: 0, bolt: false });
  }

  /** A static segment that flickers out (lightning, beams). */
  bolt(ax, ay, az, bx, by, bz, color, width, life, gain = 1) {
    const item = this.items[this.cursor = (this.cursor + 1) % MAX];
    this.awake = true;
    const yo = this.yo || 0;
    Object.assign(item, { ax, ay: ay + yo, az, bx, by: by + yo, bz, color, width, life, gain, max: life, bolt: true, t: 0 });
  }

  update(dt, camera) {
    if (!this.awake) return;
    const { pos, col } = this;
    let alive = 0;
    this.items.forEach((s, i) => {
      const o = i * 12;
      if (s.life <= 0) { if (pos[o] !== 0 || pos[o + 9] !== 0) pos.fill(0, o, o + 12); return; }
      alive++;
      s.life -= dt; s.t += dt;
      let hx, hy, hz, tx, ty, tz, k = 1;
      dir.set(s.bx - s.ax, s.by - s.ay, s.bz - s.az).normalize();
      if (s.bolt) {
        hx = s.bx; hy = s.by; hz = s.bz; tx = s.ax; ty = s.ay; tz = s.az;
        k = Math.max(0, s.life / s.max);
      } else {
        const head = Math.min(s.total, s.t * s.speed), tail = Math.max(0, head - s.length);
        hx = s.ax + dir.x * head; hy = s.ay + dir.y * head; hz = s.az + dir.z * head;
        tx = s.ax + dir.x * tail; ty = s.ay + dir.y * tail; tz = s.az + dir.z * tail;
      }
      mid.set((hx + tx) / 2, (hy + ty) / 2, (hz + tz) / 2);
      view.copy(camera.position).sub(mid);
      side.crossVectors(dir, view).normalize().multiplyScalar(s.width * (s.bolt ? 0.6 + k * 0.4 : 1));
      pos[o] = tx - side.x; pos[o + 1] = ty - side.y; pos[o + 2] = tz - side.z;
      pos[o + 3] = tx + side.x; pos[o + 4] = ty + side.y; pos[o + 5] = tz + side.z;
      pos[o + 6] = hx - side.x; pos[o + 7] = hy - side.y; pos[o + 8] = hz - side.z;
      pos[o + 9] = hx + side.x; pos[o + 10] = hy + side.y; pos[o + 11] = hz + side.z;
      k *= s.gain || 1;
      for (let v = 0; v < 4; v++) { col[o + v * 3] = s.color.r * k; col[o + v * 3 + 1] = s.color.g * k; col[o + v * 3 + 2] = s.color.b * k; }
    });
    if (!alive) this.awake = false;
    this.mesh.visible = alive > 0;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}
