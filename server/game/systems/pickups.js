import { EV } from '../../../shared/protocol.js';
import { WEAPONS } from '../../../shared/combat/weapons.js';
import { XP } from '../../../shared/progression/xp.js';
import { grantXp } from './progression.js';
import { BUFF_GUNS, BUFF_TIME, GUN_IDS } from '../../../shared/garage/loadout.js';

/** The kind of crate currently sitting on a pad (it changes every time one is taken). */
export const crateKind = (pad, index) => (index + pad.taken) % WEAPONS.pickup.kinds.length;

/**
 * Crates on the racing line. Each pad cycles through three kinds: a repair kit, a nitro
 * canister (full tank plus an instant surge) and a weapon crate (a laser, scattergun or autocannon
 * that replaces the Vulcan for a few seconds).
 */
export function pickupSystem(world, dt) {
  const cfg = WEAPONS.pickup;
  world.pickups.forEach((pad, index) => {
    if (pad.timer > 0) { pad.timer -= dt; return; }
    for (const car of world.cars.values()) {
      if (!car.alive || car.finished) continue;
      if (Math.hypot(car.x - pad.x, car.z - pad.z) > cfg.radius) continue;
      const kind = crateKind(pad, index);
      if (kind === 0) car.hp = Math.min(car.stats.maxHp, car.hp + cfg.heal);
      else if (kind === 1) { car.nitro = 1; car.pad = Math.max(car.pad, 1.1); }
      let gunIndex = -1;
      if (kind === 2) {
        const gun = BUFF_GUNS[Math.floor((index + pad.taken) / cfg.kinds.length) % BUFF_GUNS.length];
        car.buff = { gun, time: BUFF_TIME[gun] };
        car.charge = 0; car.heat = 0; car.overheat = 0; car.cd.mg = 0;
        gunIndex = GUN_IDS.indexOf(gun);
      }
      pad.timer = cfg.respawn;
      pad.taken += 1;
      grantXp(world, car, XP.pickup);
      world.emit(EV.PICKUP, car.id, index, kind, gunIndex);
      break;
    }
  });
}
