import * as THREE from 'three';

/**
 * Builds a strip that follows the track: `build` is called once per sample and pushes two
 * vertices (plus optional uv / colour) for that cross-section.
 * `from`/`count` select a stretch of the lap; a full lap closes on itself.
 */
export function ribbon(track, build, from = 0, count = track.n) {
  const pos = [], uv = [], col = [], idx = [];
  const closed = count >= track.n;
  const steps = closed ? track.n : count;
  for (let s = 0; s <= steps; s++) {
    if (!closed && s === steps) break;
    const k = track.wrap(from + s);
    build({ k, s, y: track.elev ? track.elev[k] : 0, x: track.px[k], z: track.pz[k], nx: -track.tz[k], nz: track.tx[k], hw: track.hw[k], dist: (from + s) * track.spacing }, pos, uv, col);
  }
  const rows = pos.length / 6;
  for (let r = 0; r < rows - 1; r++) { const a = r * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv.length) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (col.length) geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  return geometry;
}

/** Zone span as { from, count } in samples. */
export const span = (zone, trim = 0) => ({ from: zone.start + trim, count: zone.end - zone.start - trim * 2 });
