import { EV } from '../../../shared/protocol.js';
import { WEAPONS } from '../../../shared/combat/weapons.js';
import { CAR_RADIUS } from '../../../shared/constants.js';
import { clamp, wrapAngle } from '../../../shared/math.js';
import { applyDamage } from './damage.js';

const near = { index: 0, lateral: 0, nx: 0, nz: 0 };

/** Radial damage with linear falloff; the owner is spared so mines/rockets are not self-traps. */
export function explode(world, x, z, radius, damage, ownerId, weapon) {
  const owner = world.cars.get(ownerId) || null;
  world.emit(EV.BOOM, x, z, 1);
  for (const car of world.cars.values()) {
    if (car.id === ownerId || !car.alive) continue;
    const dist = Math.hypot(car.x - x, car.z - z);
    if (dist > radius) continue;
    applyDamage(world, car, damage * (1 - 0.6 * (dist / radius)), owner, weapon);
  }
}

export function projectileSystem(world, dt) {
  const { rocket: R, mine: M } = WEAPONS;

  for (let i = world.rockets.length - 1; i >= 0; i--) {
    const r = world.rockets[i];
    r.life -= dt;
    const target = world.cars.get(r.target);
    if (target && target.alive) {
      const want = Math.atan2(target.z - r.z, target.x - r.x);
      r.h += clamp(wrapAngle(want - r.h), -R.turn * dt, R.turn * dt);
    }
    r.x += Math.cos(r.h) * R.speed * dt;
    r.z += Math.sin(r.h) * R.speed * dt;

    world.track.nearest(r.x, r.z, r.ti, near);
    r.ti = near.index;
    let detonate = r.life <= 0 || Math.abs(near.lateral) > world.track.hw[near.index];
    if (!detonate) {
      for (const car of world.cars.values()) {
        if (car.id === r.owner || !car.alive) continue;
        if (Math.hypot(car.x - r.x, car.z - r.z) < CAR_RADIUS + 0.8) { detonate = true; break; }
      }
    }
    if (detonate) {
      explode(world, r.x, r.z, R.radius, R.damage[r.tier - 1] * (r.damageScale || 1), r.owner, 'rocket');
      world.rockets.splice(i, 1);
    }
  }

  for (let i = world.mines.length - 1; i >= 0; i--) {
    const m = world.mines[i];
    m.life -= dt;
    m.arm = Math.max(0, m.arm - dt);
    let detonate = false;
    if (m.arm <= 0) {
      for (const car of world.cars.values()) {
        if (car.id === m.owner || !car.alive || car.finished) continue;
        if (Math.hypot(car.x - m.x, car.z - m.z) < M.trigger) { detonate = true; break; }
      }
    }
    if (detonate) explode(world, m.x, m.z, M.radius, M.damage[m.tier - 1], m.owner, 'mine');
    if (detonate || m.life <= 0) world.mines.splice(i, 1);
  }
}
