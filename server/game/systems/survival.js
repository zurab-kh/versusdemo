import { TIMING } from '../../../shared/constants.js';

/** Regeneration, spawn protection and respawning wrecked cars back on the racing line. */
export function survivalSystem(world, dt) {
  for (const car of world.cars.values()) {
    if (!car.alive) {
      car.respawn -= dt;
      if (car.respawn <= 0) respawn(world, car);
      continue;
    }
    car.protect = Math.max(0, car.protect - dt);
    if (car.stats.regen && car.hp < car.stats.maxHp) car.hp = Math.min(car.stats.maxHp, car.hp + car.stats.regen * dt);
    if (car.stats.shieldMax) {
      car.shieldDelay = Math.max(0, car.shieldDelay - dt);
      if (car.shieldDelay <= 0 && car.shield < car.stats.shieldMax) {
        car.shield = Math.min(car.stats.shieldMax, car.shield + car.stats.shieldMax * 0.25 * dt);
      }
    }
  }
}

function respawn(world, car) {
  const lane = ((car.id % 3) - 1) * 5;
  const p = world.track.pointAt(car.ti, lane);
  car.x = p.x; car.z = p.z; car.h = p.h; car.y = world.track.heightAt(p.x, p.z); car.vy = 0;
  car.vx = Math.cos(p.h) * 12; car.vz = Math.sin(p.h) * 12;
  car.alive = true;
  car.hp = car.stats.maxHp;
  car.shield = car.stats.shieldMax;
  car.protect = TIMING.spawnProtect;
  car.nitro = Math.max(car.nitro, 0.5);
  car.queue.length = 0;
}
