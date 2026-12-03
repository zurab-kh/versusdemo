/**
 * Homing-rocket flight, shared by the server (authority) and the client (the predicted arc
 * drawn while a target is locked), so the preview is the path the rocket will actually fly.
 *
 * Phases: launch from the roof pod pitched up → climb while the nose eases over (the apex) →
 * guidance onto a lead point on the target → terminal dive with a sharper turn rate.
 */
import { WEAPONS } from './weapons.js';
import { clamp } from '../math.js';

const R = WEAPONS.rocket;

/** A fresh rocket leaving a pod at height `podY`. `side` −1/0/1 fans a twin launch apart. */
export function launchRocket(car, podY, side = 0) {
  const h = car.h + side * 0.22, c = Math.cos(R.launchPitch) * R.launchSpeed;
  return {
    age: 0,
    x: car.x - Math.cos(car.h) * 0.6 - Math.sin(car.h) * side * 0.45, y: podY,
    z: car.z - Math.sin(car.h) * 0.6 + Math.cos(car.h) * side * 0.45,
    // Inherit the car's own speed so a rocket fired at full pace does not fall behind its launcher.
    vx: Math.cos(h) * c + (car.vx || 0), vy: Math.sin(R.launchPitch) * R.launchSpeed, vz: Math.sin(h) * c + (car.vz || 0),
    h, pitch: R.launchPitch,
  };
}

/**
 * Where to aim: a lead point on a moving target, solved for the time the rocket needs to get
 * there (two refinement passes are plenty at these speeds). Writes into `out`.
 */
export function leadPoint(r, target, out) {
  let t = 0;
  for (let k = 0; k < 2; k++) {
    const px = target.x + (target.vx || 0) * t, pz = target.z + (target.vz || 0) * t;
    t = Math.min(1.2, Math.hypot(px - r.x, pz - r.z) / R.speed);
  }
  out.x = target.x + (target.vx || 0) * t;
  out.y = 1.0 + (target.y || 0);
  out.z = target.z + (target.vz || 0) * t;
  return out;
}

/** Advance one rocket by dt towards the aim point (ax, ay, az). */
export function stepRocket(r, ax, ay, az, dt) {
  r.age += dt;
  let speed = Math.hypot(r.vx, r.vy, r.vz) || 1;
  let dx = r.vx / speed, dy = r.vy / speed, dz = r.vz / speed;
  speed = Math.min(R.speed, speed + R.accel * dt);

  const range = Math.hypot(ax - r.x, az - r.z);
  // Climb: shorter for a close target so the rocket can still come down onto it.
  // The climb lasts longer for a far target and the nose comes over more gently, so the loft
  // below carries straight on from it: one smooth arc, not a hop and a second climb.
  const climb = clamp(range / 150, 0.12, R.boost);
  if (r.age < climb) {
    dy -= (range > 60 ? 0.55 : 1.15) * dt;
  } else {
    // Loft: a far target is approached from above, so long shots fly a high arc and dive in.
    const loft = range > 30 ? Math.min(9, (range - 30) * 0.13) : 0;
    let wx = ax - r.x, wy = ay + loft - r.y, wz = az - r.z;
    const dist = Math.hypot(wx, wy, wz) || 1;
    wx /= dist; wy /= dist; wz /= dist;
    // Cruise: hold at least 1.4 m until the last stretch so the rocket does not plough into the road.
    if (dist > 14 && r.y < ay + 0.4) wy = Math.max(wy, 0.12);
    const angle = Math.acos(clamp(dx * wx + dy * wy + dz * wz, -1, 1));
    const turn = R.turn * (dist < 35 ? 2.2 : 1) * dt;
    if (angle > 1e-4) {
      const k = Math.min(1, turn / angle);
      dx += (wx - dx) * k; dy += (wy - dy) * k; dz += (wz - dz) * k;
    }
  }
  const n = Math.hypot(dx, dy, dz) || 1;
  r.vx = (dx / n) * speed; r.vy = (dy / n) * speed; r.vz = (dz / n) * speed;
  r.x += r.vx * dt; r.y += r.vy * dt; r.z += r.vz * dt;
  r.h = Math.atan2(r.vz, r.vx);
  r.pitch = Math.asin(clamp(r.vy / speed, -1, 1));
}

/** Lock-on: seconds of steady aim needed per launcher tier (index = tier − 1). */
export const LOCK_TIME = Object.freeze([0.7, 0.6, 0.5, 0.42]);
/** A lock already held survives a wider cone and a little more range (hysteresis). */
export const LOCK_HOLD = Object.freeze({ cone: 1.45, range: 1.15, grace: 0.35 });
