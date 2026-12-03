import { EV } from '../../../shared/protocol.js';
import { WEAPONS } from '../../../shared/combat/weapons.js';
import { CAR_RADIUS } from '../../../shared/constants.js';
import { clamp } from '../../../shared/math.js';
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
    r.age += dt;
    let speed = Math.hypot(r.vx, r.vy, r.vz) || 1;
    let dx = r.vx / speed, dy = r.vy / speed, dz = r.vz / speed;
    speed = Math.min(R.speed, speed + R.accel * dt);

    // Where it wants to go: the target's centre a beat ahead of where it is, otherwise the road ahead.
    const target = world.cars.get(r.target);
    let tx, ty, tz;
    if (target && target.alive) {
      const lead = Math.min(0.35, Math.hypot(target.x - r.x, target.z - r.z) / R.speed);
      tx = target.x + target.vx * lead; ty = 1.1 + (target.y || 0); tz = target.z + target.vz * lead;
    } else {
      const ahead = world.track.pointAt(r.ti + 40);
      tx = ahead.x; ty = 1.2; tz = ahead.z;
    }
    // A close target gets a shorter climb, so the rocket can still come down onto it.
    const range = Math.hypot(tx - r.x, tz - r.z);
    if (r.age < Math.min(R.boost, range / 120)) {
      // The climb: nose eases over towards level, which gives the arc its apex.
      dy -= 1.15 * dt;
    } else {
      // Homing: rotate the heading towards the aim point, at most `turn` radians this tick,
      // a little harder the closer it gets so the dive commits.
      let wx = tx - r.x, wy = ty - r.y, wz = tz - r.z;
      const dist = Math.hypot(wx, wy, wz) || 1;
      wx /= dist; wy /= dist; wz /= dist;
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

    world.track.nearest(r.x, r.z, r.ti, near);
    r.ti = near.index;
    // Barriers only stop a rocket flying low; a climbing one sails over them.
    let detonate = r.life <= 0 || r.y <= 0.25 || (r.y < 1.6 && Math.abs(near.lateral) > world.track.hw[near.index] + 0.5);
    if (!detonate) {
      for (const car of world.cars.values()) {
        if (car.id === r.owner || !car.alive) continue;
        if (Math.hypot(car.x - r.x, car.z - r.z) < CAR_RADIUS + 0.8 && Math.abs(r.y - (1.1 + (car.y || 0))) < 2.2) { detonate = true; break; }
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
