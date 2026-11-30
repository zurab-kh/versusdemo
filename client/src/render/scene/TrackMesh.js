import * as THREE from 'three';
import { checkerTexture, chevronTexture, kerbTexture, laneTexture } from '../textures.js';
import { ribbon } from './ribbon.js';

/** Barrier neon per zone: [left, right]. */
const ZONE_NEON = {
  downtown: [0x22e1ff, 0xff3d81],
  tunnel: [0xffa23d, 0xffa23d],
  harbor: [0xffd23f, 0x22e1ff],
  coast: [0xff3d81, 0x7cff5b],
  hills: [0xb06bff, 0x22e1ff],
};
const neonOf = (track, k, side) => new THREE.Color((ZONE_NEON[track.zoneAt(k).id] || ZONE_NEON.downtown)[side === 1 ? 0 : 1]);

/** Road surface, lane paint, glowing barriers, light pylons, boost strips and the start gate. */
export function buildTrackMesh(scene, track, assets) {
  const asphalt = assets.tiled('asphalt', 1);
  const road = new THREE.Mesh(
    ribbon(track, ({ x, z, nx, nz, hw, dist }, pos, uv) => {
      pos.push(x + nx * hw, 0, z + nz * hw, x - nx * hw, 0, z - nz * hw);
      uv.push(-hw / 14, dist / 14, hw / 14, dist / 14);
    }),
    new THREE.MeshStandardMaterial({ map: asphalt, color: asphalt ? 0xa9a9b8 : 0x15161f, roughness: 0.66, metalness: 0.2, envMapIntensity: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
  );
  road.receiveShadow = true;
  scene.add(road);

  // Red-and-white kerbs just inside both barriers: the classic racing-circuit frame.
  const kerbMap = kerbTexture();
  for (const side of [1, -1]) {
    const kerb = new THREE.Mesh(
      ribbon(track, ({ x, z, nx, nz, hw, dist }, pos, uv) => {
        const a = (hw - 0.15) * side, b = (hw - 1.9) * side;
        pos.push(x + nx * a, 0.035, z + nz * a, x + nx * b, 0.035, z + nz * b);
        uv.push(0, dist / 9, 1, dist / 9);
      }),
      new THREE.MeshStandardMaterial({ map: kerbMap, roughness: 0.75, metalness: 0, envMapIntensity: 0.2, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    );
    kerb.receiveShadow = true;
    scene.add(kerb);
  }

  const paint = new THREE.Mesh(
    ribbon(track, ({ x, z, nx, nz, hw, dist }, pos, uv) => {
      pos.push(x + nx * hw, 0.025, z + nz * hw, x - nx * hw, 0.025, z - nz * hw);
      uv.push(0, dist / 26, 1, dist / 26);
    }),
    new THREE.MeshBasicMaterial({ map: laneTexture(), transparent: true, depthWrite: false, opacity: 0.85, side: THREE.DoubleSide }),
  );
  paint.renderOrder = 1;
  scene.add(paint);

  for (const side of [1, -1]) {
    const wall = new THREE.Mesh(
      ribbon(track, ({ k, s, x, z, nx, nz, hw }, pos, uv, col) => {
        const ox = x + nx * hw * side, oz = z + nz * hw * side;
        pos.push(ox, -0.4, oz, ox, 1.3, oz);
        const c = neonOf(track, k, side), lit = Math.floor(s / 3) % 2 === 0 ? 1 : 0.22;
        col.push(c.r * lit * 0.16, c.g * lit * 0.16, c.b * lit * 0.16, c.r * lit * 0.75, c.g * lit * 0.75, c.b * lit * 0.75);
      }),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    scene.add(wall);
  }

  // Light pylons outside the tunnel and the palm-lined coast.
  const every = 14, max = Math.floor(track.n / every) * 2;
  const pylons = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 7, 0.35).translate(0, 3.5, 0), new THREE.MeshBasicMaterial({ color: 0x191b30 }), max);
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.3, 0.6), new THREE.MeshBasicMaterial(), max);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let n = 0;
  for (let i = 0; i < track.n - every + 1; i += every) {
    const zone = track.zoneAt(i).id;
    if (zone === 'tunnel' || zone === 'coast') continue;
    for (const side of [1, -1]) {
      const nx = -track.tz[i] * side, nz = track.tx[i] * side, hw = track.hw[i];
      q.setFromAxisAngle(up, -Math.atan2(nz, nx));
      p.set(track.px[i] + nx * (hw + 1.2), 0, track.pz[i] + nz * (hw + 1.2));
      pylons.setMatrixAt(n, m.compose(p, q, one));
      p.set(track.px[i] + nx * (hw + 0.1), 7, track.pz[i] + nz * (hw + 0.1));
      lamps.setMatrixAt(n, m.compose(p, q, one));
      lamps.setColorAt(n, neonOf(track, i, side).multiplyScalar(0.8));
      n++;
    }
  }
  pylons.count = lamps.count = n;
  pylons.computeBoundingSphere(); lamps.computeBoundingSphere();
  scene.add(pylons, lamps);

  // Boost strips: glowing chevrons that pulse (see `update`).
  const chevrons = chevronTexture();
  const boostMaterial = new THREE.MeshBasicMaterial({ map: chevrons, color: 0x39f0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const index of track.boosts) {
    const at = track.pointAt(index);
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(14, 11).rotateX(-Math.PI / 2), boostMaterial);
    pad.position.set(at.x, 0.05, at.z);
    pad.rotation.y = -at.h;
    pad.renderOrder = 2;
    scene.add(pad);
  }

  // Start / finish gate with the league banner.
  const start = track.pointAt(0), hw0 = track.hw[0];
  const gate = new THREE.Group();
  gate.position.set(start.x, 0, start.z);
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
