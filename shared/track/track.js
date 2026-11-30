/**
 * Circuit geometry. The track is a closed centreline resampled at an even spacing;
 * both the server simulation and the client renderer are built from the same samples.
 */
import { CIRCUITS, DEFAULT_CIRCUIT } from './circuits.js';

const SPACING = 2;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function densify(points) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
    for (let s = 0; s < 40; s++) {
      const t = s / 40;
      out.push([catmullRom(p0[0], p1[0], p2[0], p3[0], t), catmullRom(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  return out;
}

export function buildTrack(circuit) {
  const dense = densify(circuit.points.map(([x, z]) => [x * circuit.scale, z * circuit.scale]));
  const cumulative = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1], b = dense[i % dense.length];
    cumulative.push(cumulative[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cumulative[dense.length];
  const n = Math.round(length / SPACING);
  const px = new Float32Array(n), pz = new Float32Array(n), tx = new Float32Array(n), tz = new Float32Array(n);

  let seg = 0;
  for (let i = 0; i < n; i++) {
    const d = (i / n) * length;
    while (cumulative[seg + 1] < d) seg++;
    const a = dense[seg], b = dense[(seg + 1) % dense.length];
    const t = (d - cumulative[seg]) / (cumulative[seg + 1] - cumulative[seg] || 1);
    px[i] = a[0] + (b[0] - a[0]) * t;
    pz[i] = a[1] + (b[1] - a[1]) * t;
  }
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    const dx = px[b] - px[a], dz = pz[b] - pz[a];
    const len = Math.hypot(dx, dz) || 1;
    tx[i] = dx / len;
    tz[i] = dz / len;
  }

  // Per-sample road half-width from the zone table, smoothed so walls never step.
  const zones = (circuit.zones || [{ id: 'main', from: 0, to: 1, halfWidth: circuit.halfWidth }])
    .map((z) => ({ ...z, start: Math.floor(z.from * n), end: Math.floor(z.to * n) }));
  const zoneIndexOf = (i) => { const k = zones.findIndex((z) => i >= z.start && i < z.end); return k < 0 ? 0 : k; };
  let hw = new Float32Array(n);
  for (let i = 0; i < n; i++) hw[i] = zones[zoneIndexOf(i)].halfWidth;
  for (let pass = 0; pass < 14; pass++) {
    const next = new Float32Array(n);
    for (let i = 0; i < n; i++) next[i] = (hw[(i - 1 + n) % n] + hw[i] * 2 + hw[(i + 1) % n]) / 4;
    hw = next;
  }

  const track = {
    id: circuit.id,
    name: circuit.name,
    n, px, pz, tx, tz, hw,
    length,
    spacing: length / n,
    /** Widest half-width; use `hw[index]` for the road at a given sample. */
    halfWidth: Math.max(...zones.map((z) => z.halfWidth)),
    zones,
    zoneAt: (index) => zones[zoneIndexOf(((index % n) + n) % n)],
    pickups: circuit.pickups.map((f) => Math.floor(f * n) % n),
    boosts: (circuit.boosts || []).map((f) => Math.floor(f * n) % n),
    jumps: (circuit.jumps || []).map((f) => Math.floor(f * n) % n),

    wrap: (i) => ((i % n) + n) % n,

    /** Signed shortest index distance from a to b along the loop. */
    delta(a, b) {
      let d = b - a;
      if (d > n / 2) d -= n;
      else if (d < -n / 2) d += n;
      return d;
    },

    /**
     * Nearest centreline sample. With a hint only a local window is scanned, which keeps the
     * query cheap and stops a car from "teleporting" its progress across the infield.
     * Result is written into `out` to avoid per-tick allocations.
     */
    nearest(x, z, hint, out) {
      let best = -1, bestD = Infinity;
      if (hint >= 0) {
        for (let k = -8; k <= 8; k++) {
          const i = track.wrap(hint + k);
          const dx = x - px[i], dz = z - pz[i];
          const d = dx * dx + dz * dz;
          if (d < bestD) { bestD = d; best = i; }
        }
      } else {
        for (let i = 0; i < n; i++) {
          const dx = x - px[i], dz = z - pz[i];
          const d = dx * dx + dz * dz;
          if (d < bestD) { bestD = d; best = i; }
        }
      }
      const dx = x - px[best], dz = z - pz[best];
      out.index = best;
      // Left-hand normal of the tangent.
      out.nx = -tz[best];
      out.nz = tx[best];
      out.lateral = dx * out.nx + dz * out.nz;
      return out;
    },

    /** True when (index, lateral) is on a boost strip. */
    onBoost(index, lateral) {
      if (Math.abs(lateral) > 5.5) return false;
      for (const b of track.boosts) if (Math.abs(track.delta(b, index)) <= 3) return true;
      return false;
    },

    /** True at the lip of a jump ramp: a car crossing it fast enough takes off. */
    onRamp(index) {
      for (const j of track.jumps) { const d = track.delta(j, index); if (d >= 0 && d <= 1) return true; }
      return false;
    },

    /** World position for a sample index and a lateral offset from the centreline. */
    pointAt(index, lateral = 0) {
      const i = track.wrap(index);
      return { x: px[i] - tz[i] * lateral, z: pz[i] + tx[i] * lateral, h: Math.atan2(tz[i], tx[i]) };
    },
  };
  return track;
}

let cached = null;
export function getTrack(id = DEFAULT_CIRCUIT) {
  if (!cached || cached.id !== id) cached = buildTrack(CIRCUITS[id]);
  return cached;
}
