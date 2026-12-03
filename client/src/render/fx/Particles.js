import * as THREE from 'three';

const VERT = `
attribute vec4 aColor; attribute float aSize; attribute float aRot;
varying vec4 vColor; varying float vRot; uniform float uScale;
void main(){
  vColor = aColor; vRot = aRot;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(1.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
// Three looks share one shader: a procedural soft dot (sparks), a sprite drawn on black
// (additive fire) and a greyscale mask tinted by the particle colour (alpha-blended smoke).
const FRAG = `
varying vec4 vColor; varying float vRot;
uniform sampler2D map; uniform int uMode; uniform float uGain;
void main(){
  vec2 p = gl_PointCoord - 0.5;
  if (uMode == 0) {
    float a = smoothstep(0.5, 0.0, length(p));
    // A hot core inside a soft halo; the gain pushes it into HDR so bloom makes it glow.
    a = a * a * 0.6 + smoothstep(0.22, 0.0, length(p)) * 0.9;
    gl_FragColor = vec4(vColor.rgb * a * vColor.a * uGain, a * vColor.a);
    return;
  }
  float c = cos(vRot), s = sin(vRot);
  vec2 uv = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
  vec4 t = texture2D(map, uv);
  if (uMode == 1) gl_FragColor = vec4(t.rgb * vColor.rgb * vColor.a * uGain, 1.0);
  else gl_FragColor = vec4(vColor.rgb, t.r * vColor.a * 0.62);
}`;

/**
 * Pooled GPU point sprites. One instance per look:
 *   mode 'dot'   – additive soft dots for sparks, glints and trails
 *   mode 'fire'  – additive textured puffs (fireballs, flames)
 *   mode 'smoke' – alpha-blended textured puffs that grow and drift
 */
export class Particles {
  /** @param gain brightness multiplier for the additive looks (values above 1 bloom) */
  constructor(scene, { capacity = 3500, mode = 'dot', texture = null, gain = 1 } = {}) {
    this.capacity = capacity;
    this.cursor = 0;
    const f = (n) => new Float32Array(capacity * n);
    this.pos = f(3); this.col = f(4); this.size = f(1); this.rot = f(1);
    this.vel = f(3); this.life = f(1); this.maxLife = f(1); this.baseSize = f(1);
    this.drag = f(1); this.gravity = f(1); this.rgb = f(3); this.grow = f(1); this.spin = f(1);
    /** Ground height under the current effect (set by Effects.at); each particle keeps its own floor. */
    this.yo = 0;
    this.floor = f(1);
    this.smoke = mode === 'smoke';

    const g = new THREE.BufferGeometry();
    const dyn = (array, n) => new THREE.BufferAttribute(array, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', dyn(this.pos, 3));
    g.setAttribute('aColor', dyn(this.col, 4));
    g.setAttribute('aSize', dyn(this.size, 1));
    g.setAttribute('aRot', dyn(this.rot, 1));
    const textured = mode !== 'dot' && texture;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uScale: { value: 600 }, uGain: { value: gain }, map: { value: texture }, uMode: { value: !textured ? 0 : mode === 'fire' ? 1 : 2 } },
      transparent: true, depthWrite: false,
      blending: this.smoke && textured ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = this.smoke ? 3 : 4;
    scene.add(this.points);
  }

  /** grow: size multiplier gained over the lifetime; spin: radians per second. */
  spawn(x, y, z, vx, vy, vz, life, size, r, g, b, drag = 1, gravity = 0, grow = 0, spin = 0) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.capacity;
    this.awake = true;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y + this.yo; this.pos[i * 3 + 2] = z;
    this.floor[i] = this.yo + 0.05;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.rgb[i * 3] = r; this.rgb[i * 3 + 1] = g; this.rgb[i * 3 + 2] = b;
    this.drag[i] = drag; this.gravity[i] = gravity; this.grow[i] = grow; this.spin[i] = spin;
    this.rot[i] = Math.random() * 6.283;
  }

  /** Radial burst helper. */
  burst(x, y, z, count, speed, life, size, r, g, b, up = 0.6) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * up, s = speed * (0.3 + Math.random() * 0.7);
      this.spawn(x, y, z, Math.cos(a) * s, e * s + 2, Math.sin(a) * s, life * (0.5 + Math.random() * 0.5), size * (0.6 + Math.random() * 0.8), r, g, b, 2.2, 9);
    }
  }

  update(dt) {
    // Nothing alive and nothing spawned since the last empty frame: skip the loop and the upload.
    if (!this.awake) return;
    const { pos, vel, col, size, rot, life, maxLife, baseSize, rgb, drag, gravity, grow, spin, smoke } = this;
    let alive = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (life[i] <= 0) { if (size[i] !== 0) size[i] = 0; continue; }
      alive++;
      life[i] -= dt;
      const k = Math.max(0, life[i] / maxLife[i]);
      const damp = Math.exp(-drag[i] * dt);
      vel[i * 3] *= damp; vel[i * 3 + 2] *= damp;
      vel[i * 3 + 1] = vel[i * 3 + 1] * damp - gravity[i] * dt;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if (pos[i * 3 + 1] < this.floor[i]) { pos[i * 3 + 1] = this.floor[i]; vel[i * 3 + 1] *= -0.35; }
      col[i * 4] = rgb[i * 3]; col[i * 4 + 1] = rgb[i * 3 + 1]; col[i * 4 + 2] = rgb[i * 3 + 2];
      // Smoke eases in and lingers; everything else just burns out.
      col[i * 4 + 3] = smoke ? Math.min(1, (1 - k) * 8) * k : k;
      size[i] = grow[i] ? baseSize[i] * (1 + grow[i] * (1 - k)) : baseSize[i] * (0.4 + 0.6 * k);
      rot[i] += spin[i] * dt;
    }
    if (!alive) this.awake = false;
    this.points.visible = alive > 0;
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aRot.needsUpdate = true;
  }

  setViewport(height) { this.material.uniforms.uScale.value = height * 0.9; }
}
