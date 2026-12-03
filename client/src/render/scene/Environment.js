import * as THREE from 'three';
import { ribbon, span } from './ribbon.js';
import { litWindowsMask } from '../textures.js';
import { buildNatureLand } from './NatureLand.js';

/** Render the sky dome into a cube map once and pre-filter it for image-based lighting. */
function bakeSky(skyMesh, renderer) {
  if (!skyMesh) return null;
  const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const probe = new THREE.CubeCamera(1, 6000, target);
  const stage = new THREE.Scene();
  stage.add(new THREE.Mesh(skyMesh.geometry, skyMesh.material));
  probe.update(renderer, stage);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const map = pmrem.fromCubemap(target.texture).texture;
  target.dispose(); pmrem.dispose();
  return map;
}

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// The photographed panorama covers the half of the sky around the sun at its true proportions;
// the half behind the camera reuses its sun-free stretches with a soft cross-fade, so there is
// one sun and no visible seam. `sunAngle` is the azimuth of the panorama's centre.
const SKY_FRAG = `
varying vec3 vDir;
uniform sampler2D map;
uniform float sunAngle;
const float PI = 3.14159265;
vec3 pano(float u, float v){ return texture2D(map, vec2(u, v)).rgb; }
void main(){
  vec3 d = normalize(vDir);
  float a = atan(d.z, d.x) - sunAngle;
  a = atan(sin(a), cos(a));
  float elev = asin(clamp(d.y, -1.0, 1.0)) / (PI * 0.5);
  float v = clamp(0.085 + elev * 1.1, 0.0, 0.995);
  vec3 col;
  if (abs(a) <= PI * 0.5) {
    col = pano(a / PI + 0.5, v);
  } else {
    float s = a > 0.0 ? (a - PI * 0.5) / PI : 1.0 - (-a - PI * 0.5) / PI;
    col = mix(pano(1.0 - 0.55 * s, v), pano(0.1 * (1.0 - s), v), smoothstep(0.5, 0.95, s));
  }
  col = mix(vec3(0.43, 0.38, 0.4), col, smoothstep(-0.05, 0.0, elev));
  gl_FragColor = vec4(col, 1.0);
}`;

const WATER_VERT = `varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const WATER_FRAG = `
varying vec3 vWorld;
uniform float time; uniform vec3 sunDir; uniform vec3 eye; uniform float shoreZ;
void main(){
  vec3 view = normalize(vWorld - eye);
  float dist = length(vWorld.xz - eye.xz);
  float ripple = sin(vWorld.x * 0.11 + time * 1.3) * sin(vWorld.z * 0.07 - time * 0.9) + sin((vWorld.x + vWorld.z) * 0.31 + time * 2.1) * 0.5;
  vec3 n = normalize(vec3(ripple * 0.09, 1.0, ripple * 0.07));
  vec3 r = reflect(view, n);
  float sun = pow(max(dot(r, normalize(sunDir)), 0.0), 60.0);
  float fres = pow(1.0 - max(dot(-view, n), 0.0), 3.0);
  // Green-grey shallows fade into deep blue; the evening sky tints grazing angles.
  float out_ = max(0.0, vWorld.z - shoreZ);
  vec3 shallow = vec3(0.07, 0.33, 0.38), deep = vec3(0.02, 0.09, 0.19), sky = vec3(0.92, 0.66, 0.5);
  vec3 col = mix(shallow, deep, smoothstep(0.0, 260.0, out_));
  col = mix(col, sky, fres * 0.7) + vec3(1.0, 0.72, 0.45) * sun * 2.2 + vec3(0.5, 0.9, 0.9) * max(ripple, 0.0) * 0.07;
  // Foam: two soft bands that breathe in and out along the beach.
  float foam = smoothstep(9.0, 0.0, abs(out_ - 5.0 - sin(time * 0.9 + vWorld.x * 0.05) * 4.0)) * (0.55 + 0.45 * sin(vWorld.x * 0.7 + time * 2.0));
  foam += smoothstep(5.0, 0.0, abs(out_ - 20.0 - sin(time * 0.7 + vWorld.x * 0.03 + 2.0) * 6.0)) * 0.35;
  col = mix(col, vec3(1.0), clamp(foam, 0.0, 0.85));
  col = mix(col, vec3(0.72, 0.6, 0.55), smoothstep(700.0, 2300.0, dist));
  gl_FragColor = vec4(col, 1.0);
}`;

function box(target, x, z, w, d, h, yaw, tile) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const corner = (lx, lz) => [x + lx * c - lz * s, z + lx * s + lz * c];
  const p = [corner(-w / 2, -d / 2), corner(w / 2, -d / 2), corner(w / 2, d / 2), corner(-w / 2, d / 2)];
  const sides = [[p[0], p[1], w], [p[1], p[2], d], [p[2], p[3], w], [p[3], p[0], d]];
  for (const [a, b, len] of sides) {
    const base = target.pos.length / 3;
    target.pos.push(a[0], 0, a[1], b[0], 0, b[1], b[0], h, b[1], a[0], h, a[1]);
    const u = Math.max(1, Math.round(len / tile)), v = Math.max(1, Math.round(h / tile));
    target.uv.push(0, 0, u, 0, u, v, 0, v);
    target.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const base = target.roofPos.length / 3;
  target.roofPos.push(p[0][0], h, p[0][1], p[1][0], h, p[1][1], p[2][0], h, p[2][1], p[3][0], h, p[3][1]);
  target.roofIdx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

/** Sky, sun light, ground, ocean and the city around the circuit. */
export function buildEnvironment(scene, track, assets) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const coast = track.zones.find((z) => z.id === 'coast');
  // The ocean lies beyond the coastal highway, on the +Z side of the map.
  const shoreZ = maxZ + 62;

  scene.background = new THREE.Color(0x6e6166);
  // Evening haze in the colour of the horizon.
  scene.fog = new THREE.FogExp2(0xb59a8e, 0.00085);

  const sunAngle = Math.PI * 0.58;
  const sunDir = new THREE.Vector3(Math.cos(sunAngle), 0.34, Math.sin(sunAngle)).normalize();
  const skyMap = assets.texture('sky');
  let skyMesh = null;
  if (skyMap) {
    skyMap.wrapS = skyMap.wrapT = THREE.ClampToEdgeWrapping;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(2600, 48, 24),
      new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: { map: { value: skyMap }, sunAngle: { value: sunAngle + Math.PI * 0.31 } }, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    sky.position.set(cx, -30, cz);
    sky.renderOrder = -10;
    scene.add(sky);
    skyMesh = sky;
  }

  // Golden hour: a warm key light, a rich sky fill and a cool rim from behind.
  const hemi = new THREE.HemisphereLight(0xbfd0ea, 0x6b5a4c, 1.15);
  scene.add(hemi);
  const haze = new THREE.Color(0xb59a8e), gloom = new THREE.Color(0x0b0a09);
  const sun = new THREE.DirectionalLight(0xffc48e, 3.6);
  sun.position.copy(sunDir).multiplyScalar(400);
  // The shadow camera is a small box that Renderer keeps centred on the action.
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 10, far: 600 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0x9fc0e8, 0.45);
  fill.position.set(-sunDir.x * 300, 220, -sunDir.z * 300);
  scene.add(fill);

  // Sky, light and helpers every circuit shares; a nature circuit builds its own land from here.
  const common = {
    center: new THREE.Vector3(cx, 0, cz),
    sunDir, sun, fill,
    sunVisual: new THREE.Vector3(Math.cos(sunAngle), 0.075, Math.sin(sunAngle)).normalize(),
    bakeEnvironment: (renderer) => bakeSky(skyMesh, renderer),
    setDaylight(k) {
      hemi.intensity = 0.16 + 0.99 * k;
      sun.intensity = 3.6 * k;
      fill.intensity = 0.45 * k;
      scene.fog.color.copy(gloom).lerp(haze, k);
    },
  };
  if (track.kind === 'nature') {
    // Clearer air in the countryside: the hills and mountains should read far away.
    scene.fog.density = 0.00052;
    scene.fog.color.set(0xa7a49f);
    haze.set(0xa7a49f);
    return buildNatureLand(scene, track, assets, common);
  }

  const ground = new THREE.Mesh(
    // Subdivided: one giant quad interpolates depth too coarsely and bleeds through the road.
    new THREE.PlaneGeometry(7000, 7000, 56, 56).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: assets.tiled('grass', 120), color: 0x9aa58c, roughness: 0.95, metalness: 0, envMapIntensity: 0.15 }),
  );
  ground.position.set(cx, -0.35, cz);
  ground.receiveShadow = true;
  scene.add(ground);

  // Paved aprons around the built-up stretches; everywhere else the track runs through grass.
  const paving = new THREE.MeshStandardMaterial({ map: assets.tiled('dock', 1), color: 0xa8a6a4, roughness: 0.8, metalness: 0.1, envMapIntensity: 0.3, side: THREE.DoubleSide });
  for (const zone of track.zones) {
    if (zone.id !== 'downtown' && zone.id !== 'harbor' && zone.id !== 'tunnel') continue;
    const { from, count } = span(zone, -6);
    const apron = new THREE.Mesh(ribbon(track, ({ x, z, nx, nz, hw }, pos, uv) => {
      const w = hw + (zone.id === 'harbor' ? 85 : 55);
      pos.push(x + nx * w, -0.22, z + nz * w, x - nx * w, -0.22, z - nz * w);
      uv.push((x + nx * w) / 40, (z + nz * w) / 40, (x - nx * w) / 40, (z - nz * w) / 40);
    }, from, count), paving);
    apron.receiveShadow = true;
    scene.add(apron);
  }

  // Beach between the coastal highway and the water.
  const sandMap = assets.tiled('sand', 1);
  if (coast) {
    const { from, count } = span(coast, -30);
    const beach = new THREE.Mesh(
      ribbon(track, ({ x, z, nx, nz, hw }, pos, uv) => {
        const side = nz >= 0 ? 1 : -1;
        const ex = x + nx * (hw + 0.6) * side, ez = z + nz * (hw + 0.6) * side;
        pos.push(ex, -0.12, ez, ex, -0.12, shoreZ + 8);
        uv.push(ex / 34, ez / 34, ex / 34, (shoreZ + 8) / 34);
      }, from, count),
      new THREE.MeshStandardMaterial({ map: sandMap, color: 0xdcd2c4, roughness: 0.95, side: THREE.DoubleSide }),
    );
    scene.add(beach);
  }

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(9000, 4200, 48, 24).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({ vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, uniforms: { time: { value: 0 }, sunDir: { value: sunDir }, eye: { value: new THREE.Vector3() }, shoreZ: { value: shoreZ } }, fog: false }),
  );
  water.position.set(cx, -0.2, shoreZ + 2100);
  scene.add(water);

  // City blocks: every tower is a box in one merged mesh per facade, so the skyline costs
  // a handful of draw calls. Towers never stand on the road, the beach or the water.
  const near = {};
  const roofs = [];
  const towers = [];
  const kinds = [
    { pos: [], uv: [], idx: [], roofPos: [], roofIdx: [], map: 'facadeA' },
    { pos: [], uv: [], idx: [], roofPos: [], roofIdx: [], map: 'facadeB' },
  ];
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const step = 46;
  for (let gx = minX - 420; gx < maxX + 420; gx += step) {
    for (let gz = minZ - 420; gz < shoreZ - 40; gz += step) {
      const x = gx + (rand() - 0.5) * 18, z = gz + (rand() - 0.5) * 18;
      track.nearest(x, z, -1, near);
      const i = near.index, dist = Math.hypot(x - track.px[i], z - track.pz[i]);
      const zone = track.zoneAt(i).id;
      const clearance = track.hw[i] + (zone === 'coast' ? 46 : zone === 'harbor' ? 60 : 24);
      if (dist < clearance) continue;
      if (zone === 'harbor' && dist < 170 && rand() < 0.75) continue;
      if (zone === 'hills' && dist < 175) continue; // the canyon is rock, not city
      if (zone === 'coast' && near.nz * (z - track.pz[i]) > 0 && dist < 400) continue; // keep the sea view open
      if (rand() < 0.16) continue;
      const downtown = zone === 'downtown' || zone === 'tunnel';
      const w = 22 + rand() * 16, d = 22 + rand() * 16;
      const tall = downtown ? 60 + rand() * 120 : 22 + rand() * 46;
      const h = tall * (dist < 90 ? 0.75 : 1) + (rand() < 0.07 ? 90 : 0);
      const yaw = (rand() - 0.5) * 0.5;
      box(kinds[rand() < (downtown ? 0.7 : 0.3) ? 0 : 1], x, z, w, d, h, yaw, 22);
      towers.push({ x, z, w, d, h, yaw, units: Math.floor(rand() * 4), seed: rand() });
      if (h > 55 && dist < 190) roofs.push({ x, z, h, toX: track.px[i] - x, toZ: track.pz[i] - z, index: i });
    }
  }
  const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2b30, roughness: 0.9, side: THREE.DoubleSide });
  // Every tower gets a cornice band at the top and a few plant rooms or AC units on the roof,
  // so the skyline has real silhouettes instead of clean-cut boxes. Two instanced draws in all.
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const crownMaterial = new THREE.MeshStandardMaterial({ color: 0x55575c, roughness: 0.85, metalness: 0.1 });
  const plantMaterial = new THREE.MeshStandardMaterial({ color: 0x8a8c90, roughness: 0.7, metalness: 0.3 });
  const crowns = new THREE.InstancedMesh(unit, crownMaterial, towers.length);
  const plant = new THREE.InstancedMesh(unit, plantMaterial, towers.length * 3);
  const mtx = new THREE.Matrix4(), rot = new THREE.Quaternion(), at = new THREE.Vector3(), size = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  let units = 0;
  towers.forEach((t, i) => {
    rot.setFromAxisAngle(Y, -t.yaw);
    crowns.setMatrixAt(i, mtx.compose(at.set(t.x, t.h - 0.2, t.z), rot, size.set(t.w + 0.9, 1.4, t.d + 0.9)));
    for (let k = 0; k < Math.min(3, t.units); k++) {
      const f = (t.seed * 7 + k * 0.37) % 1, g = (t.seed * 13 + k * 0.61) % 1;
      const lx = (f - 0.5) * t.w * 0.6, lz = (g - 0.5) * t.d * 0.6;
      at.set(t.x + lx * Math.cos(t.yaw) - lz * Math.sin(t.yaw), t.h, t.z + lx * Math.sin(t.yaw) + lz * Math.cos(t.yaw));
      plant.setMatrixAt(units++, mtx.compose(at, rot, size.set(3 + f * 5, 2 + g * 3.5, 3 + g * 4)));
    }
  });
  plant.count = units;
  crowns.computeBoundingSphere(); plant.computeBoundingSphere();
  scene.add(crowns, plant);
  // Glass curtain wall for the towers, weathered concrete for the housing blocks.
  const surface = { facadeA: { roughness: 0.2, metalness: 0.55, envMapIntensity: 1.1 }, facadeB: { roughness: 0.85, metalness: 0, envMapIntensity: 0.3 } };
  for (const kind of kinds) {
    if (!kind.pos.length) continue;
    const walls = new THREE.BufferGeometry();
    walls.setAttribute('position', new THREE.Float32BufferAttribute(kind.pos, 3));
    walls.setAttribute('uv', new THREE.Float32BufferAttribute(kind.uv, 2));
    walls.setIndex(kind.idx);
    const map = assets.tiled(kind.map, 1);
    walls.computeVertexNormals();
    // Lit by the sun and sky like everything else; only the occupied windows give off light.
    const glow = map ? litWindowsMask(map) : null;
    scene.add(new THREE.Mesh(walls, new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : 0x3a3d48, emissiveMap: glow, emissive: glow ? 0xffe2b8 : 0x000000, emissiveIntensity: 1.5, side: THREE.DoubleSide, ...surface[kind.map] })));
    const roofs = new THREE.BufferGeometry();
    roofs.setAttribute('position', new THREE.Float32BufferAttribute(kind.roofPos, 3));
    roofs.setIndex(kind.roofIdx);
    roofs.computeVertexNormals();
    scene.add(new THREE.Mesh(roofs, roofMaterial));
  }

  // Offshore islands: tapered cliffs wrapped in the generated rock texture, grass on top.
  const cliffMap = assets.tiled('cliff', 1);
  const island = seededIslands(cx, shoreZ);
  const cliffMaterial = new THREE.MeshStandardMaterial({ map: cliffMap, color: 0xf2e6e0, roughness: 0.9, metalness: 0, envMapIntensity: 0.2 });
  const capMaterial = new THREE.MeshStandardMaterial({ map: assets.tiled('grass', 1), color: 0xcfe0b8, roughness: 0.95 });
  for (const { x, z, radius, height } of island) {
    const body = new THREE.CylinderGeometry(radius * 0.72, radius, height, 18, 3, true);
    const p = body.attributes.position, uv = body.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      // Break the silhouette so no two islands look like the same cylinder.
      const wobble = 1 + 0.16 * Math.sin(p.getY(i) * 0.09 + Math.atan2(p.getZ(i), p.getX(i)) * 3 + x);
      p.setX(i, p.getX(i) * wobble); p.setZ(i, p.getZ(i) * wobble);
      uv.setXY(i, uv.getX(i) * Math.max(2, Math.round(radius / 22)), uv.getY(i) * Math.max(1, Math.round(height / 45)));
    }
    body.computeVertexNormals();
    const cliff = new THREE.Mesh(body, cliffMaterial);
    cliff.position.set(x, height / 2 - 2, z);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.8, 18).rotateX(-Math.PI / 2), capMaterial);
    cap.material.map?.repeat.set(4, 4);
    cap.position.set(x, height - 2.05, z);
    scene.add(cliff, cap);
  }

  return {
    center: new THREE.Vector3(cx, 0, cz),
    shoreZ, sunDir, sun, fill, islands: island,
    /** Tall towers close to the road: places for rooftop signs and searchlights. */
    roofs,
    /** Where the painted sun sits in the sky (lower than the key light, which is raised for shadows). */
    sunVisual: new THREE.Vector3(Math.cos(sunAngle), 0.075, Math.sin(sunAngle)).normalize(),
    /**
     * Image-based lighting from the game's own sky: the dome is rendered into a cube map once,
     * so paint, glass and wet asphalt reflect the actual sunset instead of a studio box.
     */
    bakeEnvironment(renderer) {
      if (!skyMesh) return null;
      const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      const probe = new THREE.CubeCamera(1, 6000, target);
      const stage = new THREE.Scene();
      const dome = new THREE.Mesh(skyMesh.geometry, skyMesh.material);
      stage.add(dome);
      probe.update(renderer, stage);
      const pmrem = new THREE.PMREMGenerator(renderer);
      const map = pmrem.fromCubemap(target.texture).texture;
      target.dispose(); pmrem.dispose();
      return map;
    },
    /** 1 = open air at dusk, 0 = deep inside the tunnel. */
    setDaylight(k) {
      hemi.intensity = 0.16 + 0.99 * k;
      sun.intensity = 3.6 * k;
      fill.intensity = 0.45 * k;
      scene.fog.color.copy(gloom).lerp(haze, k);
    },
    update(time, camera) {
      water.material.uniforms.time.value = time;
      water.material.uniforms.eye.value.copy(camera.position);
    },
  };
}

/** Deterministic island layout in the bay, so every player sees the same horizon. */
function seededIslands(cx, shoreZ) {
  let seed = 4242;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const islands = [];
  for (let i = 0; i < 9; i++) {
    islands.push({
      x: cx - 900 + i * 220 + (rand() - 0.5) * 120,
      z: shoreZ + 190 + rand() * 520,
      radius: 38 + rand() * 60,
      height: 40 + rand() * 95,
    });
  }
  return islands;
}
