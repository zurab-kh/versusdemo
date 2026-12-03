import * as THREE from 'three';
import { ribbon, span } from './ribbon.js';

const UP = new THREE.Vector3(0, 1, 0);

/** Deterministic scatter so every client sees the same world. */
function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Transform for a prop beside the track: `lateral` metres from the centreline, on `side`. */
function beside(track, index, side, lateral, scale, yawOffset = 0, y = 0) {
  const i = track.wrap(index);
  const nx = -track.tz[i] * side, nz = track.tx[i] * side;
  const heading = Math.atan2(track.tz[i], track.tx[i]);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(track.px[i] + nx * lateral, y + (track.elev ? track.elev[i] : 0), track.pz[i] + nz * lateral),
    new THREE.Quaternion().setFromAxisAngle(UP, -heading + yawOffset),
    new THREE.Vector3(scale, scale, scale),
  );
}

/**
 * Zone dressing built from the generated models: container stacks and gantry cranes in the
 * harbor, palms, beach bars and loungers along the coast, tyre walls on the corners, boats,
 * a lighthouse and balloons around the bay, billboards downtown, and the tunnel structure.
 * Models are normalised to 1 unit on their longest side and centred, hence the y lifts.
 */
export function buildScenery(scene, track, assets, world) {
  const rand = seeded(20261130);
  const zone = (id) => track.zones.filter((z) => z.id === id);
  /**
   * Instanced props are split into chunks along the lap. One mesh for the whole circuit could
   * never be frustum-culled; chunks let the GPU skip everything that is behind or far off-screen.
   */
  const CHUNK = 70;
  const addChunked = (model, items) => {
    const chunks = new Map();
    for (const item of items) {
      const key = Math.floor(track.wrap(item.index) / CHUNK);
      if (!chunks.has(key)) chunks.set(key, []);
      chunks.get(key).push(item.matrix);
    }
    for (const matrices of chunks.values()) { const mesh = assets.instanced(model, matrices); if (mesh) scene.add(mesh); }
  };
  const place = (list, index, ...rest) => list.push({ index, matrix: beside(track, index, ...rest) });

  // The generated harbour models carry neon trim from the old look; the dusk city has none.
  for (const name of ['containers', 'crane']) {
    assets.models.get(name)?.traverse((node) => {
      if (!node.isMesh || !node.material.emissive) return;
      node.material.emissive.setRGB(0, 0, 0);
      node.material.emissiveMap = null;
      // The neon is painted into the colour texture itself: fold saturated pinks and violets
      // back to weathered steel, leave rust, blue and green paint alone.
      node.material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          float grey = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          float neon = smoothstep(0.01, 0.08, min(diffuseColor.r, diffuseColor.b) - diffuseColor.g);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey) * vec3(1.0, 0.93, 0.86) * 0.85, neon);
          diffuseColor.rgb = mix(vec3(grey), diffuseColor.rgb, 0.75);`);
      };
      node.material.needsUpdate = true;
    });
  }

  // ── Harbor: container canyons and cranes ──────────────────────────────────
  const containers = [], cranes = [];
  for (const z of zone('harbor')) {
    for (let i = z.start + 8; i < z.end - 8; i += 7) {
      for (const side of [1, -1]) {
        if (rand() < 0.2) continue;
        const scale = 15 + rand() * 4, hw = track.hw[track.wrap(i)];
        place(containers, i, side, hw + 7 + rand() * 4, scale, (rand() - 0.5) * 0.5, scale * 0.341);
        if (rand() < 0.45) place(containers, i + 3, side, hw + 24 + rand() * 8, scale * 1.2, Math.PI / 2 + (rand() - 0.5) * 0.4, scale * 1.2 * 0.341);
      }
    }
    for (let i = z.start + 30; i < z.end - 20; i += 62) {
      const side = rand() < 0.5 ? 1 : -1;
      place(cranes, i, side, track.hw[track.wrap(i)] + 52, 78, Math.PI / 2, 78 * 0.412);
    }
  }
  addChunked('containers', containers);
  addChunked('crane', cranes);

  // ── Coast and hills: palms ────────────────────────────────────────────────
  const palms = [];
  for (const z of zone('coast')) {
    for (let i = z.start + 4; i < z.end - 4; i += 6) {
      for (const side of [1, -1]) {
        const scale = 13 + rand() * 6;
        place(palms, i + Math.floor(rand() * 3), side, track.hw[track.wrap(i)] + 4 + rand() * 3, scale, rand() * 6.28, scale * 0.5);
      }
    }
  }
  for (const z of []) {
    for (let i = z.start + 6; i < z.end - 6; i += 11) {
      const side = rand() < 0.5 ? 1 : -1, scale = 11 + rand() * 6;
      place(palms, i, side, track.hw[track.wrap(i)] + 5 + rand() * 6, scale, rand() * 6.28, scale * 0.5);
    }
  }
  addChunked('palm', palms);

  // ── Trackside life: tyre walls, beach bars and loungers ────────────────────
  /** Stand `model` beside the track; `face` turns its front toward the road (model-specific). */
  const stand = (list, model, index, side, lateral, scale, face = 0) =>
    place(list, index, side, lateral, scale, face + (side === 1 ? Math.PI : 0), scale * assets.lift(model));
  const curvature = (i) => {
    const a = Math.atan2(track.tz[track.wrap(i - 4)], track.tx[track.wrap(i - 4)]), b = Math.atan2(track.tz[track.wrap(i + 4)], track.tx[track.wrap(i + 4)]);
    return Math.atan2(Math.sin(b - a), Math.cos(b - a));
  };

  // Tyre walls wrap the outside of every real corner.
  const tyres = [];
  for (let i = 0; i < track.n; i += 3) {
    const bend = curvature(i);
    if (Math.abs(bend) < 0.2 || track.zoneAt(i).id === 'tunnel') continue;
    stand(tyres, 'tyres', i, bend > 0 ? -1 : 1, track.hw[i] + 2.4, 5.4, FACE.tyres);
  }
  addChunked('tyres', tyres);

  const huts = [], loungers = [];
  for (const z of zone('coast')) {
    for (let i = z.start + 10; i < z.end - 10; i += 13) {
      const k = track.wrap(i), sea = track.tx[k] >= 0 ? 1 : -1; // the side whose normal points to +Z
      const hw = track.hw[k];
      if ((i - z.start) % 52 < 13) stand(huts, 'tiki', i, sea, hw + 17, 15, FACE.tiki);
      else stand(loungers, 'lounge', i, sea, hw + 12 + rand() * 9, 8.5, rand() * 6.28);
    }
  }
  addChunked('tiki', huts);
  addChunked('lounge', loungers);

  // ── Billboards facing oncoming traffic ────────────────────────────────────
  const frame = new THREE.MeshStandardMaterial({ color: 0x14162a, roughness: 0.5, metalness: 0.7 });
  const boards = [assets.texture('billboardKyneta'), assets.texture('billboardWreckline'), assets.texture('billboardNordgrip')];
  [0.06, 0.12, 0.165, 0.33, 0.47, 0.56, 0.69, 0.8, 0.88, 0.98].forEach((fraction, n) => {
    const map = boards[n % boards.length];
    if (!map) return;
    const index = Math.floor(fraction * track.n), side = n % 2 ? 1 : -1;
    const i = track.wrap(index), heading = Math.atan2(track.tz[i], track.tx[i]);
    const nx = -track.tz[i] * side, nz = track.tx[i] * side, lateral = track.hw[i] + 13;
    const group = new THREE.Group();
    group.position.set(track.px[i] + nx * lateral, track.elev[i], track.pz[i] + nz * lateral);
    // Face back down the track, angled in toward the road.
    group.rotation.y = -heading - Math.PI / 2 + side * 0.45;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(26, 14.5), new THREE.MeshBasicMaterial({ map, color: 0xc8c8c8, side: THREE.DoubleSide }));
    panel.position.y = 15;
    const back = new THREE.Mesh(new THREE.BoxGeometry(27, 15.5, 0.6), frame);
    back.position.set(0, 15, -0.4);
    group.add(panel, back);
    for (const x of [-9, 9]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8, 0.9).translate(0, 4, 0), frame);
      post.position.set(x, 0, -0.5);
      group.add(post);
    }
    scene.add(group);
  });

  // ── Tunnel: walls, roof and two running light strips ──────────────────────
  const concrete = new THREE.MeshStandardMaterial({ color: 0x23202e, roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide });
  const lining = new THREE.MeshStandardMaterial({ map: assets.tiled('dock', 1), color: 0x8d8798, roughness: 0.85, metalness: 0.15, side: THREE.DoubleSide });
  const HEIGHT = 9;
  for (const z of zone('tunnel')) {
    const { from, count } = span(z, 14);
    for (const side of [1, -1]) {
      scene.add(new THREE.Mesh(ribbon(track, ({ x, z: pz, nx, nz, hw, dist }, pos, uv) => {
        const ox = x + nx * (hw + 0.5) * side, oz = pz + nz * (hw + 0.5) * side;
        pos.push(ox, 1.3, oz, ox, HEIGHT, oz);
        uv.push(dist / 16, 0, dist / 16, 0.5);
      }, from, count), lining));
      // Ceiling light strip above each lane edge.
      scene.add(new THREE.Mesh(ribbon(track, ({ s, x, z: pz, nx, nz, hw }, pos, uv, col) => {
        const a = (hw * 0.45) * side, b = (hw * 0.45 + 0.9) * side;
        pos.push(x + nx * a, HEIGHT - 0.15, pz + nz * a, x + nx * b, HEIGHT - 0.15, pz + nz * b);
        const lit = Math.floor(s / 4) % 2 === 0 ? 1 : 0.15;
        col.push(1 * lit, 0.72 * lit, 0.4 * lit, 1 * lit, 0.72 * lit, 0.4 * lit);
      }, from, count), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    }
    scene.add(new THREE.Mesh(ribbon(track, ({ x, z: pz, nx, nz, hw }, pos) => {
      pos.push(x + nx * (hw + 0.5), HEIGHT, pz + nz * (hw + 0.5), x - nx * (hw + 0.5), HEIGHT, pz - nz * (hw + 0.5));
    }, from, count), concrete));

    // Portals at both mouths.
    for (const index of [from, from + count - 1]) {
      const at = track.pointAt(index), hw = track.hw[track.wrap(index)];
      const portal = new THREE.Group();
      portal.position.set(at.x, 0, at.z);
      portal.rotation.y = -at.h;
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(3, 5, hw * 2 + 9), concrete);
      lintel.position.y = HEIGHT + 2.5;
      const glow = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.35, hw * 2 + 1), new THREE.MeshBasicMaterial({ color: 0xffa23d }));
      glow.position.y = HEIGHT - 0.1;
      portal.add(lintel, glow);
      for (const sgn of [1, -1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(3, HEIGHT + 5, 4).translate(0, (HEIGHT + 5) / 2, 0), concrete);
        jamb.position.z = sgn * (hw + 2.5);
        portal.add(jamb);
      }
      scene.add(portal);
    }
  }

  // ── Sea and sky: boats at anchor, a lighthouse, drifting balloons ──────────
  const floaters = [];
  const float = (model, x, y, z, scale, yaw, bob, sway) => {
    const object = assets.model(model);
    if (!object) return;
    object.scale.setScalar(scale);
    object.position.set(x, y + scale * assets.lift(model), z);
    object.rotation.y = yaw;
    object.traverse((node) => { if (node.isMesh) node.castShadow = false; });
    scene.add(object);
    floaters.push({ object, baseY: object.position.y, bob, sway, phase: rand() * 6.28 });
  };
  if (world) {
    const cx = world.center.x;
    if (world.shoreZ != null) for (let i = 0; i < 7; i++) float('boat', cx - 620 + i * 190 + rand() * 80, -1.2, world.shoreZ + 45 + rand() * 120, 16 + rand() * 8, rand() * 6.28, 0.5, 0.05);
    const perch = world.islands?.[4];
    if (perch) float('lighthouse', perch.x, perch.height - 4, perch.z, 70, 0, 0, 0);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 6.28 + rand();
      float('balloon', cx + Math.cos(a) * (260 + rand() * 420), 95 + rand() * 110 + (world.groundAt ? world.groundAt(cx, world.center.z) : 0), world.center.z + Math.sin(a) * (220 + rand() * 300), 46 + rand() * 20, rand() * 6.28, 5, 0.03);
    }
  }

  return {
    update(time) {
      for (const f of floaters) {
        f.object.position.y = f.baseY + Math.sin(time * 0.6 + f.phase) * f.bob;
        f.object.rotation.z = Math.sin(time * 0.8 + f.phase) * f.sway;
      }
    },
  };
}

/** Yaw that turns each generated model's front toward the road (set from the model previews). */
const FACE = { tyres: Math.PI / 2, tiki: -Math.PI / 2 };
