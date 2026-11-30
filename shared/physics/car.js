/**
 * Arcade car model, stepped identically on the server (authoritative) and on the client
 * (prediction). Only depends on its arguments, so replaying inputs is deterministic.
 */
import { INPUT, WALL_MARGIN } from '../constants.js';
import { clamp } from '../math.js';

const near = { index: 0, lateral: 0, nx: 0, nz: 0 };

export function createCarBody() {
  return { x: 0, z: 0, h: 0, vx: 0, vz: 0, nitro: 1, ti: 0, pad: 0, boosting: false, wallHit: 0 };
}

export function copyCarBody(from, to) {
  to.x = from.x; to.z = from.z; to.h = from.h;
  to.vx = from.vx; to.vz = from.vz;
  to.nitro = from.nitro; to.ti = from.ti; to.pad = from.pad;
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

  const wantsNitro = (input.f & INPUT.NITRO) !== 0 && input.th > 0;
  body.boosting = wantsNitro && body.nitro > 0.02;
  if (body.boosting) body.nitro = Math.max(0, body.nitro - dt / stats.nitroDuration);
  else body.nitro = Math.min(1, body.nitro + dt * stats.nitroRegen);

  // Boost strips give a short surge that stacks with nitro.
  body.pad = Math.max(0, body.pad - dt);
  const surge = body.pad > 0;
  const top = stats.maxSpeed * (body.boosting ? 1.28 : 1) * (surge ? 1.32 : 1);
  const accel = stats.accel * (body.boosting ? 1.9 : 1) * (surge ? 2.4 : 1);

  if (input.th > 0) {
    vf += accel * input.th * Math.max(0, 1 - vf / top) * dt;
  } else if (input.th < 0) {
    if (vf > 0.5) vf = Math.max(0, vf + stats.brake * input.th * dt);
    else vf += stats.accel * 0.6 * input.th * Math.max(0, 1 + vf / stats.maxReverse) * dt;
  } else {
    vf -= vf * 0.35 * dt;
  }
  if (vf > top) vf -= (vf - top) * 2.2 * dt;

  const handbrake = (input.f & INPUT.HANDBRAKE) !== 0;
  if (handbrake) vf -= vf * 0.5 * dt;
  vr *= Math.exp(-(handbrake ? stats.grip * 0.22 : stats.grip) * dt);

  const speedRatio = clamp(Math.abs(vf) / stats.maxSpeed, 0, 1.3);
  const authority = clamp(Math.abs(vf) / 9, 0, 1) * (1 - 0.48 * Math.min(1, speedRatio)) * (handbrake ? 1.45 : 1);
  body.h += input.st * stats.turn * authority * Math.sign(vf || 1) * dt;

  const nfx = Math.cos(body.h), nfz = Math.sin(body.h);
  body.vx = nfx * vf - nfz * vr;
  body.vz = nfz * vf + nfx * vr;
  body.x += body.vx * dt;
  body.z += body.vz * dt;

  // Barrier: keep the car inside the corridor and bleed off the outward velocity.
  body.wallHit = 0;
  track.nearest(body.x, body.z, body.ti, near);
  body.ti = near.index;
  if (track.onBoost(near.index, near.lateral)) body.pad = 1.3;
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
