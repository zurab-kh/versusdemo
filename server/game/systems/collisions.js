import { CAR_RADIUS, TIMING } from '../../../shared/constants.js';
import { EV } from '../../../shared/protocol.js';
import { WEAPONS } from '../../../shared/combat/weapons.js';
import { applyDamage } from './damage.js';

/** Car-vs-car bumping with ram damage, plus hard wall impacts recorded by the movement step. */
export function collisionSystem(world, dt) {
  const cars = [...world.cars.values()].filter((c) => c.alive);
  for (const car of cars) {
    car.cd.ram = Math.max(0, car.cd.ram - dt);
    if (car.pendingWallDamage) {
      applyDamage(world, car, car.pendingWallDamage, null, 'wall');
      car.pendingWallDamage = 0;
    }
  }

  const min = CAR_RADIUS * 2;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-6) continue;

      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, push = (min - d) / 2;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;

      const aApproach = a.vx * nx + a.vz * nz;
      const bApproach = -(b.vx * nx + b.vz * nz);
      const closing = aApproach + bApproach;
      if (closing <= 0) continue;

      const impulse = closing * 0.65;
      a.vx -= nx * impulse; a.vz -= nz * impulse;
      b.vx += nx * impulse; b.vz += nz * impulse;

      if (world.time >= TIMING.weaponsHot && closing > WEAPONS.ram.minSpeed && a.cd.ram <= 0 && b.cd.ram <= 0 && a.alive && b.alive) {
        a.cd.ram = b.cd.ram = 0.5;
        const base = (closing - WEAPONS.ram.minSpeed) * WEAPONS.ram.damagePerSpeed;
        const aShare = Math.max(0, aApproach) / closing, bShare = Math.max(0, bApproach) / closing;
        world.emit(EV.RAM, (a.x + b.x) / 2, (a.z + b.z) / 2, Math.min(1, closing / 60));
        applyDamage(world, b, base * a.stats.ramMult * b.stats.ramSelf * (0.35 + aShare), a, 'ram');
        applyDamage(world, a, base * b.stats.ramMult * a.stats.ramSelf * (0.35 + bShare), b, 'ram');
      }
    }
  }
}
