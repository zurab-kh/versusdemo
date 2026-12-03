/**
 * Arcade car model, stepped identically on the server (authoritative) and on the client
 * (prediction). Only depends on its arguments, so replaying inputs is deterministic.
 */
import { INPUT, RAMP, WALL_MARGIN } from '../constants.js';
import { clamp } from '../math.js';

const near = { index: 0, lateral: 0, nx: 0, nz: 0 };

export function createCarBody() {
  return { x: 0, z: 0, h: 0, vx: 0, vz: 0, nitro: 1, ti: 0, pad: 0, drift: 0, y: 0, vy: 0, nitroLock: 0, boosting: false, wallHit: 0, driftKick: 0 };
}

export function copyCarBody(from, to) {
  to.x = from.x; to.z = from.z; to.h = from.h;
  to.vx = from.vx; to.vz = from.vz;
  to.nitro = from.nitro; to.ti = from.ti; to.pad = from.pad; to.drift = from.drift; to.y = from.y; to.vy = from.vy; to.nitroLock = from.nitroLock;
  return to;
}

/**
 * @param body   mutable physics state
 * @param input  { th: -1..1 throttle, st: -1..1 steer, f: INPUT bit flags }
 * @param stats  derived from upgrades (see progression/stats.js)
 */
export function stepCar(body, input, stats, dt, track) {
  const fx = Math.cos(body.h), fz = Math.sin(body.h);
  let vf = body.vx * fx + body.vz * fz;
  let vr = -body.vx * fz + body.vz * fx;

  // Off a ramp or a crest the car is a projectile: no drive, no brakes, barely any steering.
  const groundBefore = track.groundY(body.ti, (body.x - track.px[body.ti]) * track.tx[body.ti] + (body.z - track.pz[body.ti]) * track.tz[body.ti]);
  const air = body.y > groundBefore + 0.05;
  const throttle = air ? 0 : input.th;

  const wantsNitro = (input.f & INPUT.NITRO) !== 0 && input.th > 0 && !air;
  // Run the tank dry and the system locks out until it has refilled completely.
  if (body.nitro <= 0.001) body.nitroLock = 1;
  else if (body.nitro >= 0.999) body.nitroLock = 0;
  body.boosting = wantsNitro && !body.nitroLock && body.nitro > 0;
  if (body.boosting) body.nitro = Math.max(0, body.nitro - dt / stats.nitroDuration);
  else body.nitro = Math.min(1, body.nitro + dt * stats.nitroRegen * (body.nitroLock ? 1.7 : 1));

  // Boost strips give a short surge that stacks with nitro.
  body.pad = Math.max(0, body.pad - dt);
  const surge = body.pad > 0;
  const top = stats.maxSpeed * (body.boosting ? 1.28 : 1) * (surge ? 1.32 : 1);
  const accel = stats.accel * (body.boosting ? 1.9 : 1) * (surge ? 2.4 : 1);

  if (throttle > 0) {
    vf += accel * throttle * Math.max(0, 1 - vf / top) * dt;
  } else if (throttle < 0) {
    if (vf > 0.5) vf = Math.max(0, vf + stats.brake * throttle * dt);
    else vf += stats.accel * 0.6 * throttle * Math.max(0, 1 + vf / stats.maxReverse) * dt;
  } else {
    vf -= vf * (air ? 0.04 : 0.35) * dt;
  }
  if (vf > top && !air) vf -= (vf - top) * 2.2 * dt;
  // Hills: gravity along the slope speeds the car up downhill and slows it uphill.
  if (!air) {
    const i = body.ti, j = track.wrap(i + 1), slope = (track.elev[j] - track.elev[i]) / track.spacing;
    const along = fx * track.tx[i] + fz * track.tz[i]; // +1 driving with the lap, −1 against it
    vf -= RAMP.gravity * 0.55 * slope * along * dt;
  }

  const handbrake = (input.f & INPUT.HANDBRAKE) !== 0 && !air;
  if (handbrake) vf -= vf * 0.5 * dt;
  // Drift boost: holding a slide on the handbrake builds charge; letting go fires a surge.
  body.driftKick = 0;
  if (handbrake) {
    if (Math.abs(vr) > 5 && vf > 16) body.drift = Math.min(1, body.drift + dt * 0.75);
    else body.drift = Math.max(0, body.drift - dt * 0.6);
  } else if (body.drift > 0) {
    if (body.drift > 0.3) { body.pad = Math.max(body.pad, 0.35 + body.drift * 0.9); body.driftKick = body.drift; }
    body.drift = 0;
  }
  vr *= Math.exp(-(air ? 0 : handbrake ? stats.grip * 0.38 : stats.grip) * dt);

  const speedRatio = clamp(Math.abs(vf) / stats.maxSpeed, 0, 1.3);
  const authority = clamp(Math.abs(vf) / 9, 0, 1) * (1 - 0.48 * Math.min(1, speedRatio)) * (handbrake ? 1.45 : 1) * (air ? 0.12 : 1);
  body.h += input.st * stats.turn * authority * Math.sign(vf || 1) * dt;

  const nfx = Math.cos(body.h), nfz = Math.sin(body.h);
  if (handbrake) {
    // On the handbrake the rear lets go: momentum keeps its direction while the nose swings
    // round, so the car genuinely slides until grip pulls it straight again.
    const wx = fx * vf - fz * vr, wz = fz * vf + fx * vr;
    vf = wx * nfx + wz * nfz;
    vr = -wx * nfz + wz * nfx;
  }
  body.vx = nfx * vf - nfz * vr;
  body.vz = nfz * vf + nfx * vr;
  body.x += body.vx * dt;
  body.z += body.vz * dt;

  // Barrier: keep the car inside the corridor and bleed off the outward velocity.
  body.wallHit = 0;
  track.nearest(body.x, body.z, body.ti, near);
  body.ti = near.index;
  if (!air && track.onBoost(near.index, near.lateral)) body.pad = 1.3;
  // Jump ramps: leave the lip with enough pace and the car flies; gravity brings it back.
  const ground = track.groundY(near.index, (body.x - track.px[near.index]) * track.tx[near.index] + (body.z - track.pz[near.index]) * track.tz[near.index]);
  if (air) {
    body.vy -= RAMP.gravity * dt;
    body.y += body.vy * dt;
    if (body.y <= ground) { body.y = ground; body.vy = 0; }
  } else if (vf > RAMP.minSpeed && track.onRamp(near.index)) {
    body.y = ground + RAMP.height;
    body.vy = Math.min(15, 4 + vf * 0.2);
  } else {
    // On the road: follow the surface, unless it falls away faster than gravity can pull the
    // car down after it. Then the car keeps its upward speed and flies: crests become jumps.
    const follow = (ground - body.y) / dt, free = body.vy - RAMP.gravity * dt;
    if (follow < free - 1.5) { body.vy = free; body.y += free * dt; }
    else { body.vy = follow; body.y = ground; }
  }
  const limit = track.hw[near.index] - WALL_MARGIN;
  if (Math.abs(near.lateral) > limit) {
    const side = Math.sign(near.lateral);
    const over = Math.abs(near.lateral) - limit;
    body.x -= near.nx * over * side;
    body.z -= near.nz * over * side;
    const vn = (body.vx * near.nx + body.vz * near.nz) * side;
    if (vn > 0) {
      body.vx -= near.nx * vn * side * 1.25;
      body.vz -= near.nz * vn * side * 1.25;
      body.wallHit = vn;
    }
    body.vx *= 0.994;
    body.vz *= 0.994;
  }
}

export const speedOf = (body) => Math.hypot(body.vx, body.vz);
