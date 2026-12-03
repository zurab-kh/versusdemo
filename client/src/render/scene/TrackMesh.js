import * as THREE from 'three';
import { RAMP } from '@shared/constants.js';
import { fenceTexture, hazardTexture, checkerTexture, chevronTexture, glowTexture, kerbTexture, laneTexture, puddleTexture } from '../textures.js';
import { ribbon, span } from './ribbon.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Marker-light and street-lamp colour per zone: [left, right]. Sodium, tungsten and LED whites. */
const ZONE_NEON = {
  downtown: [0xffe6c4, 0xffe6c4],
  tunnel: [0xffb35c, 0xffb35c],
  harbor: [0xffc880, 0xdfeaff],
  coast: [0xfff2dc, 0xfff2dc],
  hills: [0xdfeaff, 0xdfeaff],
};
const neonOf = (track, k, side) => new THREE.Color((ZONE_NEON[track.zoneAt(k).id] || ZONE_NEON.downtown)[side === 1 ? 0 : 1]);

/** Road surface, lane paint, glowing barriers, light pylons, boost strips and the start gate. */
export function buildTrackMesh(scene, track, assets) {
  const asphalt = assets.tiled('asphalt', 1);
  // Rain-slick asphalt: a second UV set lays a puddle mask over the world, so wet patches
  // mirror the sunset while the rest stays a damp sheen.
  const worldUv = [];
  const roadGeometry = ribbon(track, ({ x, y, z, nx, nz, hw, dist }, pos, uv) => {
    pos.push(x + nx * hw, y, z + nz * hw, x - nx * hw, y, z - nz * hw);
    uv.push(-hw / 14, dist / 14, hw / 14, dist / 14);
    worldUv.push((x + nx * hw) / 95, (z + nz * hw) / 95, (x - nx * hw) / 95, (z - nz * hw) / 95);
  });
  roadGeometry.setAttribute('uv1', new THREE.Float32BufferAttribute(worldUv, 2));
  const wet = puddleTexture();
  wet.channel = 1;
  const road = new THREE.Mesh(
    roadGeometry,
    new THREE.MeshStandardMaterial({ map: asphalt, color: asphalt ? 0xb4b4b4 : 0x15161f, roughness: 1, roughnessMap: wet, metalness: 0.03, envMapIntensity: 1.0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
  );
  road.receiveShadow = true;
  scene.add(road);

  // Red-and-white kerbs just inside both barriers: the classic racing-circuit frame.
  const kerbMap = kerbTexture();
  for (const side of [1, -1]) {
    const kerb = new THREE.Mesh(
      ribbon(track, ({ x, y, z, nx, nz, hw, dist }, pos, uv) => {
        const a = (hw - 0.15) * side, b = (hw - 1.9) * side;
        pos.push(x + nx * a, y + 0.035, z + nz * a, x + nx * b, y + 0.035, z + nz * b);
        uv.push(0, dist / 9, 1, dist / 9);
      }),
      new THREE.MeshStandardMaterial({ map: kerbMap, roughness: 0.75, metalness: 0, envMapIntensity: 0.2, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    );
    kerb.receiveShadow = true;
    scene.add(kerb);
  }

  const paint = new THREE.Mesh(
    ribbon(track, ({ x, y, z, nx, nz, hw, dist }, pos, uv) => {
      pos.push(x + nx * hw, y + 0.025, z + nz * hw, x - nx * hw, y + 0.025, z - nz * hw);
      uv.push(0, dist / 26, 1, dist / 26);
    }),
    new THREE.MeshBasicMaterial({ map: laneTexture(), transparent: true, depthWrite: false, opacity: 0.85, side: THREE.DoubleSide }),
  );
  paint.renderOrder = 1;
  scene.add(paint);

  const barrierMap = assets.tiled('barrier', 1);
  for (const side of [1, -1]) {
    const wall = new THREE.Mesh(
      ribbon(track, ({ k, s, x, y, z, nx, nz, hw }, pos, uv, col) => {
        const ox = x + nx * hw * side, oz = z + nz * hw * side;
        // A row of marker lights along the top of the barrier.
        pos.push(ox, y + 1.24, oz, ox, y + 1.36, oz);
        const c = neonOf(track, k, side), lit = Math.floor(s / 2) % 3 === 0 ? 0.9 : 0.05;
        col.push(c.r * lit, c.g * lit, c.b * lit, c.r * lit, c.g * lit, c.b * lit);
      }),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    scene.add(wall);
    // The barrier itself: precast concrete with a painted band, lit like the rest of the world.
    const barrier = new THREE.Mesh(
      ribbon(track, ({ x, y, z, nx, nz, hw, dist }, pos, uv) => {
        const ox = x + nx * hw * side, oz = z + nz * hw * side;
        // Reaches well below the road so the terrain edge never shows under it on hills.
        pos.push(ox, y - 1.3, oz, ox, y + 1.25, oz);
        uv.push(dist / 11, -0.65, dist / 11, 1);
      }),
      new THREE.MeshStandardMaterial({ map: barrierMap, color: barrierMap ? 0xd8d8d8 : 0x8a8a8a, roughness: 0.9, metalness: 0, envMapIntensity: 0.3, side: THREE.DoubleSide }),
    );
    barrier.receiveShadow = true;
    scene.add(barrier);
  }

  // Light pylons outside the tunnel and the palm-lined coast.
  const every = 14, max = Math.floor(track.n / every) * 2;
  // Street lamps: a tapered pole on a footing, an arm reaching out over the road and a housing
  // whose glass glows. Local +X points away from the road; the lamp hangs 2.4 m inward.
  const lampFrame = mergeGeometries([
    new THREE.CylinderGeometry(0.22, 0.26, 0.5, 10).translate(0, 0.25, 0),
    new THREE.CylinderGeometry(0.08, 0.13, 8.1, 10).translate(0, 4.05, 0),
    new THREE.BoxGeometry(2.7, 0.09, 0.09).rotateZ(-0.06).translate(-1.3, 7.95, 0),
    new THREE.BoxGeometry(0.95, 0.16, 0.4).translate(-2.45, 7.88, 0),
  ]);
  const pylons = new THREE.InstancedMesh(lampFrame, new THREE.MeshStandardMaterial({ color: 0x40444b, roughness: 0.45, metalness: 0.75 }), max);
  pylons.castShadow = true;
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 0.03, 0.3).translate(-2.45, 7.79, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.3, 1.9) }), max);
  // Each lamp throws a soft cone and a pool of its colour onto the wet road.
  const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), opacity: 0.2, ...additive }), max);
  // The cone is brightest at the lamp and fades to nothing at the road (vertex colours).
  const coneGeometry = new THREE.CylinderGeometry(0.25, 3.6, 6.8, 18, 1, true).translate(0, -3.4, 0);
  const coneFade = [];
  for (let v = 0; v < coneGeometry.attributes.position.count; v++) { const f = coneGeometry.attributes.position.getY(v) > -1 ? 1 : 0; coneFade.push(f, f, f); }
  coneGeometry.setAttribute('color', new THREE.Float32BufferAttribute(coneFade, 3));
  const cones = new THREE.InstancedMesh(coneGeometry, new THREE.MeshBasicMaterial({ opacity: 0.028, vertexColors: true, side: THREE.DoubleSide, ...additive }), max);
  pools.renderOrder = 2; cones.renderOrder = 3;
  const flatQ = new THREE.Quaternion();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let n = 0;
  for (let i = 0; i < track.n - every + 1; i += every) {
    const zone = track.zoneAt(i).id;
    // City: lamps everywhere but the tunnel and the beach. Countryside: only along the start meadow.
    if (zone === 'tunnel' || zone === 'coast' || (track.kind === 'nature' && zone !== 'meadow')) continue;
    const gy = track.elev[i];
    for (const side of [1, -1]) {
      const nx = -track.tz[i] * side, nz = track.tx[i] * side, hw = track.hw[i];
      q.setFromAxisAngle(up, -Math.atan2(nz, nx));
      p.set(track.px[i] + nx * (hw + 1.2), gy, track.pz[i] + nz * (hw + 1.2));
      pylons.setMatrixAt(n, m.compose(p, q, one));
      lamps.setMatrixAt(n, m.compose(p, q, one));
      lamps.setColorAt(n, neonOf(track, i, side));
      const glow = neonOf(track, i, side).lerp(new THREE.Color(0xffffff), 0.25);
      p.set(track.px[i] + nx * (hw - 2.6), gy + 0.06, track.pz[i] + nz * (hw - 2.6));
      pools.setMatrixAt(n, m.compose(p, flatQ, one)); pools.setColorAt(n, glow);
      p.y = 6.9;
      cones.setMatrixAt(n, m.compose(p.set(track.px[i] + nx * (hw - 0.6), gy + 6.9, track.pz[i] + nz * (hw - 0.6)), flatQ, one)); cones.setColorAt(n, glow);
      n++;
    }
  }
  pylons.count = lamps.count = pools.count = cones.count = n;
  for (const mesh of [pylons, lamps, pools, cones]) mesh.computeBoundingSphere();
  // The volumetric cones read as hard glass pyramids up close, so only the pools are drawn.
  scene.add(pylons, lamps, pools);

  // Boost strips: glowing chevrons that pulse (see `update`).
  const chevrons = chevronTexture();
  const boostMaterial = new THREE.MeshBasicMaterial({ map: chevrons, color: 0x39f0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const index of track.boosts) {
    const at = track.pointAt(index);
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(14, 11).rotateX(-Math.PI / 2), boostMaterial);
    pad.position.set(at.x, track.elev[track.wrap(index)] + 0.05, at.z);
    // Tilt with the road's grade.
    pad.rotation.order = 'YZX';
    pad.rotation.z = Math.atan2(track.elev[track.wrap(index + 1)] - track.elev[track.wrap(index - 1)], track.spacing * 2);
    pad.rotation.y = -at.h;
    pad.renderOrder = 2;
    scene.add(pad);
  }

  // Catch fencing above the barriers on the street and canyon sections, as on a real street
  // circuit: steel posts every 6 m carrying a diamond mesh that fades into a haze at distance.
  const mesh = fenceTexture();
  const fenceMaterial = new THREE.MeshStandardMaterial({ map: mesh, color: 0xc4c8ce, roughness: 0.5, metalness: 0.6, alphaTest: 0.35, side: THREE.DoubleSide });
  const postGeometry = new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6).translate(0, 2.95, 0);
  const posts = [];
  for (const zone of track.zones) {
    if (zone.id !== 'downtown' && zone.id !== 'harbor' && zone.id !== 'hills') continue;
    const { from, count } = span(zone, 3);
    if (count < 4) continue;
    for (const side of [1, -1]) {
      scene.add(new THREE.Mesh(ribbon(track, ({ x, y, z, nx, nz, hw, dist }, pos, uv) => {
        const ox = x + nx * (hw + 0.12) * side, oz = z + nz * (hw + 0.12) * side;
        pos.push(ox, y + 1.25, oz, ox, y + 4.6, oz);
        uv.push(dist / 1.3, 0, dist / 1.3, 3.35 / 1.3);
      }, from, count), fenceMaterial));
      for (let s = from; s < from + count; s += 3) {
        const k = track.wrap(s), hw = track.hw[k];
        posts.push(new THREE.Matrix4().makeTranslation(track.px[k] - track.tz[k] * (hw + 0.12) * side, track.elev[k], track.pz[k] + track.tx[k] * (hw + 0.12) * side));
      }
    }
  }
  const fencePosts = new THREE.InstancedMesh(postGeometry, pylons.material, Math.max(1, posts.length));
  posts.forEach((matrix, i) => fencePosts.setMatrixAt(i, matrix));
  fencePosts.count = posts.length;
  fencePosts.computeBoundingSphere();
  scene.add(fencePosts);

  // Jump ramps: steel wedges with hazard striping, lip at the sample the physics launches from.
  const hazard = hazardTexture();
  const rampTop = new THREE.MeshStandardMaterial({ map: hazard, roughness: 0.55, metalness: 0.6, envMapIntensity: 0.8 });
  const rampSide = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.6, metalness: 0.7 });
  for (const index of track.jumps) {
    const at = track.pointAt(index), w = track.hw[index] - 2.2, L = RAMP.length, H = RAMP.height;
    const ramp = new THREE.Group();
    ramp.position.set(at.x, track.elev[track.wrap(index)], at.z);
    ramp.rotation.y = -at.h;
    // Local space: x runs along the road, the lip is at x = 0.
    const slope = new THREE.BufferGeometry();
    slope.setAttribute('position', new THREE.Float32BufferAttribute([-L, 0.02, -w, -L, 0.02, w, 0, H, w, -L, 0.02, -w, 0, H, w, 0, H, -w], 3));
    slope.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 4, 0, 4, 1, 0, 0, 4, 1, 0, 1], 2));
    slope.computeVertexNormals();
    const deck = new THREE.Mesh(slope, rampTop);
    deck.receiveShadow = true;
    const sides = new THREE.BufferGeometry();
    sides.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -w, 0, 0, w, 0, H, w, 0, 0, -w, 0, H, w, 0, H, -w,      // drop face under the lip
      -L, 0, w, 0, 0, w, 0, H, w, -L, 0, -w, 0, H, -w, 0, 0, -w,    // cheeks
    ], 3));
    sides.computeVertexNormals();
    const skirt = new THREE.Mesh(sides, rampSide);
    rampSide.side = THREE.DoubleSide;
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.12, w * 2), new THREE.MeshBasicMaterial({ color: 0xffb000 }));
    lip.position.set(-0.12, H + 0.02, 0);
    ramp.add(deck, skirt, lip);
    scene.add(ramp);
  }

  // Start / finish gate with the league banner.
  const start = track.pointAt(0), hw0 = track.hw[0];
  const gate = new THREE.Group();
  gate.position.set(start.x, track.elev[0], start.z);
  gate.rotation.y = -start.h;
  const dark = new THREE.MeshStandardMaterial({ color: 0x15182c, roughness: 0.5, metalness: 0.6 });
  for (const sgn of [1, -1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 13, 1.4).translate(0, 6.5, 0), dark);
    pillar.position.z = sgn * (hw0 + 1.2);
    gate.add(pillar);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, hw0 * 2 + 4), dark);
  beam.position.y = 12.4;
  const banner = assets.texture('billboardWreckline');
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(hw0 * 2 + 1, (hw0 * 2 + 1) * 0.3), new THREE.MeshBasicMaterial({ map: banner || checkerTexture(16, 1), color: 0xbdbdbd, side: THREE.DoubleSide }));
  if (banner) { sign.geometry = new THREE.PlaneGeometry(21.5, 12); }
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(-0.85, banner ? 18.6 : 10, 0);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, hw0 * 2 + 4), new THREE.MeshBasicMaterial({ color: 0xc79a1e }));
  strip.position.y = 11.5;
  const line = new THREE.Mesh(new THREE.PlaneGeometry(3.2, hw0 * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: checkerTexture(2, 16), color: 0x777777 }));
  line.position.y = 0.04;
  gate.add(beam, sign, strip, line);
  scene.add(gate);

  return {
    update(time) { chevrons.offset.x = -time * 1.6; boostMaterial.opacity = 0.55 + Math.sin(time * 6) * 0.2; },
  };
}
