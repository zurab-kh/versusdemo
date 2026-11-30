import { EV } from '../../../shared/protocol.js';
import { WEAPONS } from '../../../shared/combat/weapons.js';
import { XP } from '../../../shared/progression/xp.js';
import { grantXp } from './progression.js';

/** Repair pads on the racing line: drive through to patch the hull. */
export function pickupSystem(world, dt) {
  const cfg = WEAPONS.pickup;
  world.pickups.forEach((pad, index) => {
    if (pad.timer > 0) { pad.timer -= dt; return; }
    for (const car of world.cars.values()) {
      if (!car.alive || car.finished) continue;
      if (Math.hypot(car.x - pad.x, car.z - pad.z) > cfg.radius) continue;
      if (car.hp >= car.stats.maxHp && car.nitro >= 1) continue;
      car.hp = Math.min(car.stats.maxHp, car.hp + cfg.heal);
      car.nitro = 1;
      pad.timer = cfg.respawn;
      grantXp(world, car, XP.pickup);
      world.emit(EV.PICKUP, car.id, index);
      break;
    }
  });
}
