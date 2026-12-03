import * as THREE from 'three';

/**
 * A procedural engine flame: a tapered, open cone drawn with additive light. The shader adds a
 * white-hot core, a coloured sheath that fades at the silhouette (so it reads as a volume, not a
 * card), shock diamonds along the jet and a fast scrolling flicker. One material per colour scheme
 * is shared by every flame; only `time` changes per frame.
 *
 * The cone points along +X from the nozzle (x = 0) to the tip (x = 1); scale it to length/radius.
 */
const vertex = /* glsl */ `
  uniform float time;
  varying float vT;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  varying float vSeed;
  void main() {
    vT = position.x;
    vec3 p = position;
    // The jet wobbles a little toward the tip, as hot gas does.
    float wob = sin(time * 41.0 + p.x * 9.0) * 0.06 + sin(time * 23.0 - p.x * 5.0) * 0.05;
    p.y += wob * p.x; p.z += wob * 0.7 * p.x;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
    vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    vViewDir = normalize(-mv.xyz);
    vSeed = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.71;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragment = /* glsl */ `
  uniform float time;
  uniform vec3 core;
  uniform vec3 mid;
  uniform vec3 edge;
  uniform float diamonds;
  uniform float gain;
  varying float vT;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  varying float vSeed;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
  void main() {
    float t = clamp(vT, 0.0, 1.0);
    // Facing ratio: bright through the middle of the jet, transparent at its silhouette.
    float facing = abs(dot(normalize(vNormalV), normalize(vViewDir)));
    float body = pow(facing, 1.6);
    float centre = pow(facing, 9.0);
    float flicker = 0.75 + 0.5 * noise(t * 7.0 - time * 38.0 + vSeed * 13.0);
    float fade = pow(1.0 - t, 1.35);
    // Shock diamonds: bright knots spaced down the jet, strongest near the nozzle.
    float knots = pow(0.5 + 0.5 * cos(t * diamonds * 6.2832 - time * 2.0), 6.0) * (1.0 - t) * 0.9;
    vec3 colour = mix(edge, mid, body);
    colour = mix(colour, core, clamp(centre * (1.0 - t * 1.4) + knots * centre, 0.0, 1.0));
    float a = body * fade * flicker + knots * centre * 0.8;
    // The very end of the nozzle is never transparent: hot metal and the throat of the flame.
    a += smoothstep(0.06, 0.0, t) * 0.35;
    gl_FragColor = vec4(colour * a * gain, 1.0);
  }
`;

export class Thrusters {
  /**
   * @param scene  where the flames live
   * @param scheme {core, mid, edge, diamonds, gain}
   * @param capacity  most flames drawn at once
   */
  constructor(scene, scheme, capacity = 32, glowMap = null) {
    const geometry = new THREE.CylinderGeometry(0.22, 1, 1, 18, 10, true).rotateZ(Math.PI / 2).translate(0.5, 0, 0);
    // CylinderGeometry after the rotation runs from +0.5 (top radius) to -0.5; flip so the wide end
    // (radius 1) sits at the nozzle, x = 0, and the narrow tip at x = 1.
    geometry.scale(-1, 1, 1).translate(1, 0, 0);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        core: { value: new THREE.Color(...scheme.core) },
        mid: { value: new THREE.Color(...scheme.mid) },
        edge: { value: new THREE.Color(...scheme.edge) },
        diamonds: { value: scheme.diamonds ?? 3.5 },
        gain: { value: scheme.gain ?? 2.4 },
      },
      vertexShader: vertex, fragmentShader: fragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.count = 0;
    scene.add(this.mesh);
    // A soft bloom-feeding glow sprite at every nozzle.
    this.glow = null;
    if (glowMap) {
      const g = new THREE.BufferGeometry();
      this.glowPos = new Float32Array(capacity * 3);
      this.glowSize = new Float32Array(capacity);
      g.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('size', new THREE.BufferAttribute(this.glowSize, 1).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.ShaderMaterial({
        uniforms: { map: { value: glowMap }, colour: { value: new THREE.Color(...scheme.mid).multiplyScalar(scheme.glow ?? 2.2) }, scale: { value: 600 } },
        vertexShader: `attribute float size; uniform float scale; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / max(1.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform sampler2D map; uniform vec3 colour; void main(){ float a = texture2D(map, gl_PointCoord).a; gl_FragColor = vec4(colour * a, 1.0); }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      this.glow = new THREE.Points(g, m);
      this.glow.frustumCulled = false;
      this.glow.renderOrder = 6;
      scene.add(this.glow);
    }
    this.capacity = capacity;
    this.matrix = new THREE.Matrix4();
    this.quat = new THREE.Quaternion();
    this.dir = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.pos = new THREE.Vector3();
    this.unitX = new THREE.Vector3(1, 0, 0);
  }

  setViewport(height) { if (this.glow) this.glow.material.uniforms.scale.value = height * 0.9; }

  /** Start a frame: forget last frame's flames. */
  begin(time) { this.mesh.count = 0; this.material.uniforms.time.value = time; }

  /** One flame at (x, y, z) blowing along (dx, dy, dz), `length` long and `radius` wide at the nozzle. */
  add(x, y, z, dx, dy, dz, length, radius, glow = radius * 4) {
    const i = this.mesh.count;
    if (i >= this.capacity) return;
    this.dir.set(dx, dy, dz).normalize();
    this.quat.setFromUnitVectors(this.unitX, this.dir);
    this.scale.set(length, radius, radius);
    this.matrix.compose(this.pos.set(x, y, z), this.quat, this.scale);
    this.mesh.setMatrixAt(i, this.matrix);
    if (this.glow) {
      this.glowPos[i * 3] = x; this.glowPos[i * 3 + 1] = y; this.glowPos[i * 3 + 2] = z;
      this.glowSize[i] = glow;
    }
    this.mesh.count = i + 1;
  }

  end() {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.glow) {
      const g = this.glow.geometry;
      g.setDrawRange(0, this.mesh.count);
      g.attributes.position.needsUpdate = true; g.attributes.size.needsUpdate = true;
    }
  }
}

/** Cold blue nitro afterburner with clear shock diamonds. */
export const NITRO = { core: [0.55, 0.85, 1], mid: [0.08, 0.42, 1], edge: [0.28, 0.04, 0.85], diamonds: 3.2, gain: 1.25, glow: 0.7 };
/** Solid-fuel rocket motor: white core in a short orange tongue. */
export const MOTOR = { core: [1, 0.97, 0.85], mid: [1, 0.55, 0.15], edge: [0.9, 0.18, 0.04], diamonds: 2, gain: 2.8, glow: 2 };
