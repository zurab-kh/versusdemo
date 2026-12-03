import { INPUT } from '../../../shared/constants.js';
import { GUNS, activeGun } from '../../../shared/garage/loadout.js';
import { clamp, wrapAngle } from '../../../shared/math.js';
import { findTarget } from '../systems/weapons.js';
import { applyChoice } from '../systems/progression.js';

/**
 * Racing-line follower with opportunistic combat. Bots drive the same car model as humans
 * through the same input structure; `skill` only scales how hard they push the throttle.
 * Finished human cars are parked on this autopilot as well.
 */
export function botSystem(world, dt) {
  const { track } = world;
  // Pace reference: the best-placed human. Bots behind them push harder, bots far ahead ease
  // off a touch, so the pack stays a fight instead of stringing out.
  let lead = null;
  for (const car of world.cars.values()) if (!car.bot && !car.finished && (!lead || car.progress > lead.progress)) lead = car;
  for (const car of world.cars.values()) {
    if (!(car.bot || car.finished) || !car.alive) continue;
    const ai = car.ai;
    const speed = Math.hypot(car.vx, car.vz);

    ai.laneTimer -= dt;
    if (ai.laneTimer <= 0) {
      ai.laneTimer = 1.5 + world.rng() * 3;
      ai.lane = (world.rng() - 0.5) * (track.hw[car.ti] * 1.1);
    }

    const reach = car.ti + 5 + Math.floor(speed * 0.32);
    const room = track.hw[track.wrap(reach)] - 3;
    const ahead = track.pointAt(reach, clamp(ai.lane, -room, room));
    const far = track.pointAt(car.ti + 14 + Math.floor(speed * 0.6), ai.lane);
    const diff = wrapAngle(Math.atan2(ahead.z - car.z, ahead.x - car.x) - car.h);
    const bend = Math.abs(wrapAngle(far.h - car.h));

    const input = car.input;
    input.st = clamp(diff * 2.4, -1, 1);
    const gap = lead && car.bot ? lead.progress - car.progress : 0; // samples behind the human (2 m each)
    const chase = clamp(gap / 220, -0.05, 0.12);
    if (chase > 0.02) car.nitro = Math.min(1, car.nitro + dt * 0.12 * (chase / 0.12));
    const cornerLimit = car.stats.maxSpeed * clamp(1.12 - bend * 0.5, 0.5, 1.02) * (car.finished ? 0.6 : car.skill + chase);
    input.th = speed > cornerLimit + 3 ? -0.7 : speed > cornerLimit ? 0 : 1;

    let flags = 0;
    if (!car.finished) {
      // Burn nitro down the straights; anyone chasing uses it more freely.
      if (bend < (chase > 0.03 ? 0.3 : 0.16) && Math.abs(diff) < 0.12 && car.nitro > (ai.burning ? 0.05 : 0.7)) { flags |= INPUT.NITRO; ai.burning = true; } else ai.burning = false;
      const gun = GUNS[activeGun(car)];
      // Rotary guns are fired in bursts so they do not sit overheated.
      if (car.heat > 0.85) ai.cooling = true; else if (car.heat < 0.3) ai.cooling = false;
      if (!ai.cooling && findTarget(world, car, gun.range * 0.9, gun.cone * 1.2)) flags |= INPUT.FIRE;
      ai.rocketWait = (ai.rocketWait ?? 2 + world.rng() * 4) - dt;
      // Bots fire only with a full lock (and not on every reload), like a careful player.
      if (car.stats.rocketTier && ai.rocketWait <= 0 && car.lock.progress >= 1) { flags |= INPUT.ROCKET; ai.rocketWait = 2 + world.rng() * 4; }
      if (car.stats.mineTier && chasedBy(world, car)) flags |= INPUT.MINE;

      if (car.choices) {
        ai.pickTimer += dt;
        if (ai.pickTimer > 1.2) { ai.pickTimer = 0; applyChoice(world, car, Math.floor(world.rng() * car.choices.length)); }
      }
    }
    input.f = flags;
  }
}

function chasedBy(world, car) {
  for (const other of world.cars.values()) {
    if (other === car || !other.alive) continue;
    const dx = other.x - car.x, dz = other.z - car.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 22 || dist < 4) continue;
    if (Math.abs(wrapAngle(Math.atan2(dz, dx) - car.h)) > 2.4) return true;
  }
  return false;
}
