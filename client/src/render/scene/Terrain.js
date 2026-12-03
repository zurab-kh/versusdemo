import * as THREE from 'three';

function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** A faceted boulder: an icosphere pushed around by a few random lobes, 1 unit across. */
export function rockGeometry(seed) {
  const rand = seeded(seed);
  const lobes = Array.from({ length: 7 }, () => ({ dir: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), gain: (rand() - 0.35) * 0.5, tight: 1.5 + rand() * 3 }));
  const base = new THREE.IcosahedronGeometry(0.5, 3);
  const pos = base.attributes.position, v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); n.copy(v).normalize();
    let push = 1;
    for (const lobe of lobes) push += lobe.gain * Math.pow(Math.max(0, n.dot(lobe.dir)), lobe.tight);
    // Strata: a slight terracing so big rocks read as layered stone.
    push += Math.sin(n.y * 14) * 0.025;
    v.copy(n).multiplyScalar(0.5 * push);
    v.y *= 0.82;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  const geometry = base.toNonIndexed();
  geometry.computeVertexNormals();
  return geometry;
}

/** A mountain: a wide cone whose rings are jittered into ridges, with a pale summit. */
function mountainGeometry(seed, radius, height) {
  const rand = seeded(seed);
  const geometry = new THREE.ConeGeometry(radius, height, 14, 6, true);
  const pos = geometry.attributes.position, colors = [];
  const ridge = Array.from({ length: 15 }, () => 0.72 + rand() * 0.5);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const t = (y + height / 2) / height;                   // 0 at the foot, 1 at the summit
    const sector = Math.round(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 14) % 14;
    const k = t > 0.98 ? 1 : ridge[sector] * (0.9 + rand() * 0.2);
    pos.setXYZ(i, x * k, y + (t > 0.05 && t < 0.98 ? (rand() - 0.5) * height * 0.07 : 0), z * k);
    const shade = 0.34 + t * 0.42;
    colors.push(shade * 1.02, shade * 0.95, shade * 0.9);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  flat.translate(0, height / 2, 0);
  return flat;
}

/**
 * Natural scenery: a mountain range behind the city, a rock canyon with arches along the
 * switchbacks, and boulders on the shore. Everything is generated from seeds, so every
 * player sees the same landscape.
 */
export function buildTerrain(scene, track, assets, world) {
  const rand = seeded(977);
  const stone = assets.tiled('cliff', 2);
  const rockMaterial = new THREE.MeshStandardMaterial({ map: stone, color: 0xb3a394, roughness: 0.95, metalness: 0, envMapIntensity: 0.25, flatShading: true });
  const variants = [rockGeometry(11), rockGeometry(29), rockGeometry(53)];
  const placed = variants.map(() => []);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const rock = (x, y, z, sx, sy, sz, yaw = rand() * 6.28) => {
    q.setFromEuler(e.set((rand() - 0.5) * 0.5, yaw, (rand() - 0.5) * 0.5));
    placed[Math.floor(rand() * variants.length)].push(m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)).clone());
  };
  const beside = (index, side, lateral) => {
    const i = track.wrap(index);
    // Rocks sit on the landscape: the terrain height there when there is one, else the road's.
    const x = track.px[i] - track.tz[i] * side * lateral, z = track.pz[i] + track.tx[i] * side * lateral;
    return { x, z, y: world?.groundAt ? world.groundAt(x, z) : track.elev[i] };
  };

  // ── Canyon along the switchbacks ──────────────────────────────────────────
  for (const zone of track.zones.filter((z) => z.id === 'hills' || z.id === 'canyon')) {
    for (let i = zone.start + 4; i < zone.end - 4; i += 5) {
      for (const side of [1, -1]) {
        const hw = track.hw[track.wrap(i)];
        // Rubble at the foot of the wall, then the wall itself, then the shoulders behind it.
        if (rand() < 0.7) { const s = 3 + rand() * 4; const p = beside(i, side, hw + 4 + rand() * 4); rock(p.x, p.y + s * 0.2, p.z, s, s * 0.8, s); }
        const wall = 20 + rand() * 16, p = beside(i + Math.floor(rand() * 3), side, hw + 16 + rand() * 8);
        rock(p.x, p.y + wall * 0.28, p.z, wall, wall * (0.9 + rand() * 0.8), wall);
        if (rand() < 0.6) { const big = 38 + rand() * 30, b = beside(i, side, hw + 46 + rand() * 30); rock(b.x, b.y + big * 0.3, b.z, big, big * (0.8 + rand() * 0.7), big); }
      }
    }
    // Stone arches spanning the road.
    for (const f of [0.3, 0.72]) {
      const i = Math.floor(zone.start + (zone.end - zone.start) * f), hw = track.hw[track.wrap(i)];
      const heading = Math.atan2(track.tz[track.wrap(i)], track.tx[track.wrap(i)]);
      const base = track.elev[track.wrap(i)];
      for (const side of [1, -1]) { const p = beside(i, side, hw + 7); rock(p.x, base + 8, p.z, 13, 30, 13); }
      const c = beside(i, 1, 0);
      rock(c.x, base + 21, c.z, 11, 9, hw * 2 + 30, -heading);
    }
  }

  // ── Boulders where the beach meets the water ──────────────────────────────
  if (world && world.shoreZ != null) {
    for (let k = 0; k < 46; k++) {
      const s = 4 + rand() * 9;
      rock(world.center.x - 760 + rand() * 1520, s * 0.15 - 0.5, world.shoreZ + 4 + rand() * 60, s, s * 0.7, s);
    }
  }

  variants.forEach((geometry, v) => {
    if (!placed[v].length) return;
    const mesh = new THREE.InstancedMesh(geometry, rockMaterial, placed[v].length);
    placed[v].forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.computeBoundingSphere();
    mesh.castShadow = false; mesh.receiveShadow = true;
    scene.add(mesh);
  });

  // ── Mountain range on the landward horizon ────────────────────────────────
  if (world) {
    const range = new THREE.MeshStandardMaterial({ map: assets.tiled('cliff', 6, 3), vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.15, flatShading: true, side: THREE.DoubleSide });
    for (let k = 0; k < 17; k++) {
      // From due west round the north to due east: the sea side stays open.
      const a = Math.PI + (k / 16) * Math.PI + (rand() - 0.5) * 0.12;
      const dist = 1250 + rand() * 520, height = 300 + rand() * 330, radius = height * (1.0 + rand() * 0.5);
      const peak = new THREE.Mesh(mountainGeometry(100 + k, radius, height), range);
      peak.position.set(world.center.x + Math.cos(a) * dist * 1.25, -20, world.center.z + Math.sin(a) * dist);
      peak.rotation.y = rand() * 6.28;
      scene.add(peak);
    }
  }
}
