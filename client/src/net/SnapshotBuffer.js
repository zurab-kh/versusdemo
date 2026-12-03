import { TICK_RATE } from '@shared/constants.js';
import { lerp, lerpAngle } from '@shared/math.js';

const MAX_EXTRAPOLATION = 0.12;

/**
 * Keeps the last few server snapshots and samples remote entities slightly in the past,
 * so movement between 20 Hz updates is perfectly smooth.
 */
export class SnapshotBuffer {
  constructor() {
    this.snaps = [];
    this.offset = null; // server time − local time
    /** How far in the past remote entities are drawn; raised for slower transports. */
    this.delay = 0.1;
  }

  push(snap, nowSeconds) {
    const time = snap.k / TICK_RATE;
    const cars = new Map();
    for (const c of snap.c) cars.set(c[0], c);
    const rockets = new Map();
    for (const r of snap.r) rockets.set(r[0], r);
    this.snaps.push({ time, cars, rockets });
    if (this.snaps.length > 20) this.snaps.shift();

    // Lock the clock to the snapshots that arrived with the least delay. Averaging arrival
    // times would let every late or bunched-up delivery tug the timeline, which shows up as
    // rivals stuttering; a late packet now simply waits in the buffer.
    const target = time - nowSeconds;
    if (this.offset === null || Math.abs(target - this.offset) > 0.5 || target > this.offset) this.offset = target;
    else this.offset -= 0.0004;
  }

  reset() { this.snaps.length = 0; this.offset = null; }

  /** Calls visit(id, x, z, h) for every car with an interpolated transform. */
  sampleCars(nowSeconds, visit) { this.sample('cars', nowSeconds, visit, true, 10); }
  /** Rockets carry height (6) and pitch (7) as well: they fly real arcs. */
  sampleRockets(nowSeconds, visit) { this.sample('rockets', nowSeconds, visit, false, 6); }

  sample(kind, nowSeconds, visit, extrapolate, yIndex) {
    const snaps = this.snaps;
    if (!snaps.length) return;
    const renderTime = nowSeconds + this.offset - this.delay;

    let i = snaps.length - 1;
    while (i > 0 && snaps[i - 1].time > renderTime) i--;
    const b = snaps[i], a = snaps[Math.max(0, i - 1)];
    const span = b.time - a.time;
    const alpha = span > 0 ? Math.max(0, Math.min(1, (renderTime - a.time) / span)) : 1;
    const ahead = Math.max(0, Math.min(MAX_EXTRAPOLATION, renderTime - b.time));

    for (const [id, rb] of b[kind]) {
      const ra = a[kind].get(id);
      if (!ra || Math.abs(rb[1] - ra[1]) + Math.abs(rb[2] - ra[2]) > 40) { visit(id, rb[1], rb[2], rb[3], rb[yIndex] || 0, rb); continue; }
      let x = lerp(ra[1], rb[1], alpha), z = lerp(ra[2], rb[2], alpha);
      if (extrapolate && ahead > 0) { x += rb[4] * ahead; z += rb[5] * ahead; }
      visit(id, x, z, lerpAngle(ra[3], rb[3], alpha), lerp(ra[yIndex] || 0, rb[yIndex] || 0, alpha), rb, ra, alpha);
    }
  }
}
