import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rockGeometry } from './Terrain.js';

// ── Deterministic noise (every player sees the same hills) ─────────────────────────────────
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x, z, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1;
  for (let o = 0; o < octaves; o++) { sum += valueNoise(x * f, z * f) * amp; f *= 2.03; amp *= 0.5; }
  return sum; // 0..~1
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The countryside around a nature circuit: rolling hills that meet the road at its own height,
 * mountains on the horizon, a lake beside the start straight, pine and broadleaf woods, boulders.
 * Everything is generated from the track and fixed seeds.
 *
 * @param common  sky, lights and helpers already built by Environment.js (returned, extended)
 */
export function buildNatureLand(scene, track, assets, common) {
  const near = { index: 0, lateral: 0, nx: 0, nz: 0 };
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  // The lake lies south of the start straight (outside the loop), its shore just past the barrier.
  const lake = { x: (track.px[0] + track.px[track.wrap(Math.floor(track.n * 0.1))]) / 2, z: maxZ + 210, rx: 360, rz: 175, level: -1.6 };
  const inLake = (x, z) => ((x - lake.x) / lake.rx) ** 2 + ((z - lake.z) / lake.rz) ** 2;

  /** Ground height anywhere: road level near the track, natural hills further out. */
  function groundAt(x, z) {
    const e = track.heightAt(x, z, near);
    const off = Math.abs(near.lateral) - track.hw[near.index];
    // Natural landform: rolling hills, a bowl that climbs into mountains away from the circuit.
    const r = Math.hypot(x - cx, (z - cz) * 1.15);
    let h = 4 + (fbm(x / 260, z / 260) - 0.45) * 46 + (fbm(x / 70 + 9, z / 70 - 4, 3) - 0.5) * 7;
    // Mountains only far out, so the sky stays open above the valley.
    h += Math.max(0, r - 1150) ** 1.22 * 0.05;
    const l = inLake(x, z);
    if (l < 1.6) h = h * smooth(0.55, 1.6, l) + (lake.level - 6) * (1 - smooth(0.55, 1.6, l));
    // Shoulders: dead level with the road at the barrier, blending out into the hills.
    const t = smooth(7, 95, off);
    return (e - 1.1) * (1 - t) + h * t;
  }

  // ── Terrain mesh ─────────────────────────────────────────────────────────────────────────
  const size = Math.max(maxX - minX, maxZ - minZ) + 2600, seg = 280;
  const geometry = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
    pos.setXYZ(i, x, groundAt(x, z), z);
  }
  geometry.computeVertexNormals();
  const grass = assets.tiled('grass', size / 22), rock = assets.tiled('cliff', size / 30);
  const terrainMaterial = new THREE.MeshStandardMaterial({ map: grass, color: 0xc2c8a6, roughness: 0.96, metalness: 0, envMapIntensity: 0.25 });
  // Steep ground shows rock instead of grass (blend by the surface normal).
  terrainMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.rockMap = { value: rock };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSteep;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvSteep = 1.0 - normal.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D rockMap;\nvarying float vSteep;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 rockCol = texture2D(rockMap, vMapUv * 1.37).rgb;
        float steep = smoothstep(0.16, 0.34, vSteep);
        diffuseColor.rgb = mix(diffuseColor.rgb, rockCol * 1.05, steep);`);
  };
  const terrain = new THREE.Mesh(geometry, terrainMaterial);
  terrain.receiveShadow = true;
  scene.add(terrain);

  // ── Lake ─────────────────────────────────────────────────────────────────────────────────
  const ripples = rippleNormalMap();
  ripples.repeat.set(26, 13);
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x1b3540, roughness: 0.07, metalness: 0.1, envMapIntensity: 1.5, normalMap: ripples, normalScale: new THREE.Vector2(0.35, 0.35) }),
  );
  water.scale.set(lake.rx * 1.25, 1, lake.rz * 1.25);
  water.position.set(lake.x, lake.level, lake.z);
  scene.add(water);

  // ── Woods: pines and broadleaf trees, instanced per tile so each tile can be culled ────────
  // Two levels of detail: full trees near the camera, a single cone or blob further out.
  const shapes = { pine: [pineGeometry(), pineFar()], broad: [broadleafGeometry(), broadleafFar()] };
  const treeMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true, envMapIntensity: 0.35 });
  const TILE = 260, tiles = new Map();
  const tint = new THREE.Color();
  const put = (kind, x, z, scale, yaw, shade) => {
    const key = kind + ':' + Math.floor(x / TILE) + ':' + Math.floor(z / TILE);
    if (!tiles.has(key)) tiles.set(key, { kind, matrices: [], colors: [] });
    const tile = tiles.get(key);
    tile.matrices.push(new THREE.Matrix4().compose(new THREE.Vector3(x, groundAt(x, z) - 0.2, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(scale, scale * (0.9 + shade * 0.3), scale)));
    // Gentle per-tree variation in hue and darkness: real woods are never one green.
    tile.colors.push(tint.setHSL(0.18 + shade * 0.1, 0.18 + shade * 0.12, 0.62 + shade * 0.3).clone());
  };
  const reach = 760;
  for (let x = minX - reach; x < maxX + reach; x += 9.5) {
    for (let z = minZ - reach; z < maxZ + reach; z += 9.5) {
      const jx = x + (hash(x, z) - 0.5) * 10, jz = z + (hash(z, x) - 0.5) * 10;
      const density = fbm(jx / 180 + 3, jz / 180 - 7, 3);
      if (density < 0.44) continue;
      if (inLake(jx, jz) < 1.25) continue;
      track.heightAt(jx, jz, near);
      const off = Math.abs(near.lateral) - track.hw[near.index];
      if (off < 14) continue;
      // Thin out right at the roadside so the circuit reads clearly.
      if (off < 30 && hash(jx * 3, jz) < 0.6) continue;
      const shade = hash(jx * 7, jz * 3);
      const broadleaf = fbm(jx / 400 - 2, jz / 400 + 5, 2) > 0.52 || shade > 0.86;
      put(broadleaf ? 'broad' : 'pine', jx, jz, (broadleaf ? 1.1 : 1) * (0.85 + hash(jz, jx * 5) * 0.75), hash(jx, jz * 9) * 6.28, shade);
    }
  }
  const woods = [];
  for (const tile of tiles.values()) {
    const [near, far] = shapes[tile.kind].map((geometry) => {
      const mesh = new THREE.InstancedMesh(geometry, treeMaterial, tile.matrices.length);
      tile.matrices.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, tile.colors[i]); });
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      return mesh;
    });
    const centre = near.boundingSphere.center;
    woods.push({ near, far, x: centre.x, z: centre.z, lod: -1 });
  }
  /** Swap each tile between detailed and simple trees; only nearby tiles cast shadows. */
  const updateWoods = (camera) => {
    if (!camera) return;
    for (const w of woods) {
      const d = Math.hypot(w.x - camera.position.x, w.z - camera.position.z);
      const lod = d < 380 ? 0 : 1;
      if (lod === w.lod) continue;
      w.lod = lod;
      w.near.visible = lod === 0; w.far.visible = lod === 1;
      w.near.castShadow = lod === 0;
    }
  };

  // ── Boulders in the grass ────────────────────────────────────────────────────────────────
  const stone = new THREE.MeshStandardMaterial({ map: assets.tiled('cliff', 2), color: 0xb7aca0, roughness: 0.95, flatShading: true, envMapIntensity: 0.25 });
  const variants = [rockGeometry(7), rockGeometry(19)];
  const boulders = variants.map(() => []);
  for (let k = 0; k < 520; k++) {
    const i = Math.floor(hash(k, 3) * track.n), side = hash(k, 9) < 0.5 ? 1 : -1;
    const lat = track.hw[i] + 10 + hash(k, 17) * 150;
    const x = track.px[i] - track.tz[i] * side * lat, z = track.pz[i] + track.tx[i] * side * lat;
    if (inLake(x, z) < 1.1) continue;
    const s = 1.2 + hash(k, 23) ** 3 * 9;
    boulders[k % 2].push(new THREE.Matrix4().compose(new THREE.Vector3(x, groundAt(x, z) + s * 0.12, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(hash(k, 1) - 0.5, hash(k, 2) * 6.28, hash(k, 4) - 0.5)), new THREE.Vector3(s, s * 0.7, s * 1.1)));
  }
  variants.forEach((g, v) => {
    const mesh = new THREE.InstancedMesh(g, stone, boulders[v].length);
    boulders[v].forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
  });

  return {
    ...common,
    center: new THREE.Vector3(cx, 0, cz),
    shoreZ: null, islands: [], roofs: [],
    groundAt,
    lake,
    update(time, camera) { ripples.offset.set(time * 0.012, time * 0.007); updateWoods(camera); },
  };
}

/** A conifer: trunk and four stacked cones, coloured by vertex, 1 unit ≈ 1 m (about 10 m tall). */
function pineGeometry() {
  const parts = [];
  const colour = (g, r, gr, b) => {
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = gr; c[i + 2] = b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  parts.push(colour(new THREE.CylinderGeometry(0.16, 0.3, 3.2, 6, 1, true).translate(0, 1.6, 0), 0.32, 0.22, 0.15));
  [[2.5, 4.2, 3.4, 0.16], [2.0, 3.7, 5.3, 0.18], [1.45, 3.1, 7.0, 0.2], [0.8, 2.4, 8.6, 0.22]].forEach(([r, h, y, g]) => {
    parts.push(colour(new THREE.ConeGeometry(r, h, 9, 1, true).translate(0, y, 0), 0.05 + g * 0.1, 0.13 + g * 0.35, 0.07));
  });
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

/** A broadleaf tree: trunk and three lumpy crowns. */
function broadleafGeometry() {
  const parts = [];
  const colour = (g, r, gr, b) => {
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = gr; c[i + 2] = b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  parts.push(colour(new THREE.CylinderGeometry(0.22, 0.38, 4.2, 6, 1, true).translate(0, 2.1, 0), 0.34, 0.25, 0.17));
  [[0, 6.2, 0, 3.1], [1.6, 5.2, 0.8, 2.3], [-1.3, 5.4, -0.9, 2.4]].forEach(([x, y, z, r], k) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = 0.85 + ((Math.sin(i * 12.9898 + k * 7.1) * 43758.5453) % 1 + 1) % 1 * 0.3;
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.85, p.getZ(i) * s);
    }
    parts.push(colour(g.translate(x, y, z), 0.16, 0.27 + k * 0.03, 0.09));
  });
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

/** Distant conifer: one open cone in the same silhouette and colour. */
function pineFar() {
  const g = new THREE.ConeGeometry(2.4, 8.4, 6, 1, true).translate(0, 4.9, 0).toNonIndexed();
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = 0.068; c[i + 1] = 0.195; c[i + 2] = 0.07; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** Distant broadleaf: one low-poly crown. */
function broadleafFar() {
  const g = new THREE.IcosahedronGeometry(3.4, 0).scale(1, 0.85, 1).translate(0, 5.8, 0);
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = 0.16; c[i + 1] = 0.29; c[i + 2] = 0.09; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** A small tiling normal map of soft ripples for the lake. */
function rippleNormalMap() {
  const n = 128, data = new Uint8Array(n * n * 4);
  const h = (x, y) => Math.sin(x * 0.29 + Math.sin(y * 0.13) * 2) * 0.5 + Math.sin(y * 0.41 + x * 0.07) * 0.5;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
    const len = Math.hypot(dx, dy, 2), o = (y * n + x) * 4;
    data[o] = (-dx / len * 0.5 + 0.5) * 255; data[o + 1] = (-dy / len * 0.5 + 0.5) * 255; data[o + 2] = (2 / len * 0.5 + 0.5) * 255; data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}
