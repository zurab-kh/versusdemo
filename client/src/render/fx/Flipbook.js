import * as THREE from 'three';

const VERT = `
attribute vec4 aColor; varying vec4 vColor; varying vec2 vUv;
void main(){ vColor = aColor; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Three ways to read a painted sheet:
//   add  – drawn on black, added to the scene (flashes, sparks, plasma)
//   lum  – drawn on black, brightness becomes opacity (fireballs whose smoke must hide what is behind)
//   mask – greyscale opacity mask tinted by the sprite colour (smoke)
const FRAG = `
uniform sampler2D map; uniform int uMode; uniform float uGain;
varying vec4 vColor; varying vec2 vUv;
void main(){
  vec4 t = texture2D(map, vUv);
  if (uMode == 0) { gl_FragColor = vec4(t.rgb * vColor.rgb * vColor.a * uGain, 1.0); return; }
  if (uMode == 1) {
    float peak = max(t.r, max(t.g, t.b));
    float a = smoothstep(0.02, 0.15, peak) * vColor.a;
    // Fire is pushed into HDR, smoke keeps its own darkness.
    vec3 c = t.rgb * mix(1.0, uGain, smoothstep(0.35, 0.8, peak));
    gl_FragColor = vec4(c * vColor.rgb, a);
    return;
  }
  gl_FragColor = vec4(vColor.rgb, smoothstep(0.04, 0.9, t.r) * vColor.a);
}`;

const right = new THREE.Vector3(), up = new THREE.Vector3(), dir = new THREE.Vector3(), view = new THREE.Vector3(), side = new THREE.Vector3();

/**
 * Animated sprites played from a painted sheet (a grid of frames). One mesh and one draw call
 * per sheet; every sprite is a quad that either faces the camera or is stretched along an axis
 * (muzzle flashes, exhaust plumes, beams) and steps through the frames over its life.
 */
export class Flipbook {
  /**
   * @param cols,rows  frames across and down the sheet
   * @param mode       'add' | 'lum' | 'mask' (see the shader)
   * @param gain       brightness multiplier; above 1 the bloom pass makes it glow
   */
  constructor(scene, texture, cols, rows, { mode = 'add', gain = 1, capacity = 64, order = 4 } = {}) {
    this.enabled = !!texture;
    this.yo = 0; // ground height under the current effect
    this.cols = cols; this.rows = rows; this.frames = cols * rows;
    this.capacity = capacity;
    this.items = Array.from({ length: capacity }, () => ({ life: 0 }));
    this.cursor = 0;
    if (!this.enabled) return;
    texture.wrapS = THREE.RepeatWrapping;
    this.pos = new Float32Array(capacity * 12);
    this.uv = new Float32Array(capacity * 8);
    this.col = new Float32Array(capacity * 16);
    const index = [];
    for (let i = 0; i < capacity; i++) { const a = i * 4; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const geometry = new THREE.BufferGeometry();
    const dynamic = (array, n) => new THREE.BufferAttribute(array, n).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', dynamic(this.pos, 3));
    geometry.setAttribute('uv', dynamic(this.uv, 2));
    geometry.setAttribute('aColor', dynamic(this.col, 4));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { map: { value: texture }, uMode: { value: mode === 'add' ? 0 : mode === 'lum' ? 1 : 2 }, uGain: { value: gain } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: mode === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    scene.add(this.mesh);
  }

  /**
   * A camera-facing sprite.
   * @param o { x, y, z, size, life, grow, rot, spin, vx, vy, vz, r, g, b, a, frame, delay }
   *          frame: fixed frame index (a random variant) instead of playing the sheet
   */
  spawn(o) {
    if (!this.enabled) return;
    const item = this.items[this.cursor = (this.cursor + 1) % this.capacity];
    Object.assign(item, {
      axis: false, x: o.x, y: o.y + this.yo, z: o.z, size: o.size, grow: o.grow || 0, rot: o.rot ?? Math.random() * 6.283, spin: o.spin || 0,
      vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, r: o.r ?? 1, g: o.g ?? 1, b: o.b ?? 1, a: o.a ?? 1,
      life: o.life, max: o.life, frame: o.frame ?? -1, delay: o.delay || 0, fade: o.fade ?? 0.25,
    });
  }

  /**
   * A sprite stretched from (x, y, z) along (dx, dy, dz) for `length` metres, `width` wide.
   * `flip` reverses the image so its right-hand edge sits at the start point; `tile` repeats it.
   */
  line(o) {
    if (!this.enabled) return;
    const item = this.items[this.cursor = (this.cursor + 1) % this.capacity];
    Object.assign(item, {
      axis: true, x: o.x, y: o.y + this.yo, z: o.z, dx: o.dx, dy: o.dy || 0, dz: o.dz, length: o.length, size: o.width, grow: 0,
      r: o.r ?? 1, g: o.g ?? 1, b: o.b ?? 1, a: o.a ?? 1, life: o.life, max: o.life, frame: o.frame ?? Math.floor(Math.random() * this.frames),
      flip: !!o.flip, tile: o.tile || 1, delay: 0, fade: o.fade ?? 0.5, vx: 0, vy: 0, vz: 0, spin: 0,
    });
  }

  update(dt, camera) {
    if (!this.enabled) return;
    const { pos, uv, col, cols, rows, frames } = this;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    this.items.forEach((s, i) => {
      const o = i * 12;
      if (s.life <= 0) { if (pos[o] !== 0 || pos[o + 9] !== 0) pos.fill(0, o, o + 12); return; }
      if (s.delay > 0) { s.delay -= dt; pos.fill(0, o, o + 12); return; }
      s.life -= dt;
      const t = 1 - Math.max(0, s.life) / s.max; // 0 → 1 over the sprite's life
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const frame = s.frame >= 0 ? s.frame : Math.min(frames - 1, Math.floor(t * frames));
      const cu = (frame % cols) / cols, cv = 1 - (Math.floor(frame / cols) + 1) / rows;
      let u0 = cu, u1 = cu + 1 / cols;
      const v0 = cv, v1 = cv + 1 / rows;

      if (s.axis) {
        dir.set(s.dx, s.dy, s.dz).normalize();
        view.set(camera.position.x - s.x, camera.position.y - s.y, camera.position.z - s.z);
        side.crossVectors(dir, view).normalize().multiplyScalar(s.size / 2);
        const ex = s.x + dir.x * s.length, ey = s.y + dir.y * s.length, ez = s.z + dir.z * s.length;
        pos[o] = s.x - side.x; pos[o + 1] = s.y - side.y; pos[o + 2] = s.z - side.z;
        pos[o + 3] = s.x + side.x; pos[o + 4] = s.y + side.y; pos[o + 5] = s.z + side.z;
        pos[o + 6] = ex - side.x; pos[o + 7] = ey - side.y; pos[o + 8] = ez - side.z;
        pos[o + 9] = ex + side.x; pos[o + 10] = ey + side.y; pos[o + 11] = ez + side.z;
        if (s.tile > 1) { u0 = 0; u1 = s.tile; }
        if (s.flip) { const swap = u0; u0 = u1; u1 = swap; }
        uv.set([u0, v0, u0, v1, u1, v0, u1, v1], i * 8);
      } else {
        s.rot += s.spin * dt;
        const half = (s.size * (1 + s.grow * t)) / 2, c = Math.cos(s.rot) * half, n = Math.sin(s.rot) * half;
        // Rotated right/up half-vectors.
        const rx = right.x * c + up.x * n, ry = right.y * c + up.y * n, rz = right.z * c + up.z * n;
        const ux = up.x * c - right.x * n, uy = up.y * c - right.y * n, uz = up.z * c - right.z * n;
        pos[o] = s.x - rx - ux; pos[o + 1] = s.y - ry - uy; pos[o + 2] = s.z - rz - uz;
        pos[o + 3] = s.x - rx + ux; pos[o + 4] = s.y - ry + uy; pos[o + 5] = s.z - rz + uz;
        pos[o + 6] = s.x + rx - ux; pos[o + 7] = s.y + ry - uy; pos[o + 8] = s.z + rz - uz;
        pos[o + 9] = s.x + rx + ux; pos[o + 10] = s.y + ry + uy; pos[o + 11] = s.z + rz + uz;
        uv.set([u0, v0, u0, v1, u1, v0, u1, v1], i * 8);
      }
      // Fade out over the last part of the life (sheets that already fade to black need little).
      const alpha = s.a * (s.fade > 0 ? Math.min(1, (1 - t) / s.fade) : 1);
      for (let v = 0; v < 4; v++) { const k = i * 16 + v * 4; col[k] = s.r; col[k + 1] = s.g; col[k + 2] = s.b; col[k + 3] = alpha; }
    });
    const a = this.mesh.geometry.attributes;
    a.position.needsUpdate = a.uv.needsUpdate = a.aColor.needsUpdate = true;
  }
}
