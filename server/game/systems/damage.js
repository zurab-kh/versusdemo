import { EV } from '../../../shared/protocol.js';
import { TIMING } from '../../../shared/constants.js';
import { XP } from '../../../shared/progression/xp.js';
import { grantXp } from './progression.js';

/** Single entry point for hurting a car: shield → armour → hull, XP and kill credit. */
export function applyDamage(world, target, amount, attacker, weapon) {
  if (!target.alive || target.protect > 0 || target.finished || amount <= 0) return 0;
  let dealt = amount * target.stats.damageTaken;
  // Bot-on-bot fire is softened so the pack does not turn every lap into a chain of explosions.
  if (attacker && attacker.bot && target.bot) dealt *= 0.55;

  target.shieldDelay = 4;
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, dealt);
    target.shield -= absorbed;
    dealt -= absorbed * 0.999;
  }
  const hull = Math.min(target.hp, dealt);
  target.hp -= hull;

  if (attacker && attacker.id !== target.id) {
    target.lastHitBy = attacker.id;
    target.lastHitAt = world.time;
    attacker.damage += hull;
    grantXp(world, attacker, hull * XP.perDamage);
  }
  world.emit(EV.HIT, target.id, Math.round(amount), attacker ? attacker.id : 0);

  if (target.hp <= 0.01) destroy(world, target, weapon);
  return hull;
}

function destroy(world, car, weapon) {
  car.alive = false;
  car.hp = 0;
  car.shield = 0;
  car.deaths += 1;
  const bounty = car.streak >= 2 ? car.streak * XP.bounty : 0;
  car.streak = 0;
  car.overcharge = 0;
  car.buff.time = 0; // a pick-up gun is lost with the car
  car.respawn = TIMING.respawn;
  car.vx = car.vz = 0;
  car.firing = false;
  world.emit(EV.BOOM, car.x, car.z, 2);

  const killer = world.time - car.lastHitAt < XP.assistWindow ? world.cars.get(car.lastHitBy) : null;
  if (killer) {
    killer.kills += 1;
    killer.streak += 1;
    if (killer.streak >= 2) world.emit(EV.STREAK, killer.id, killer.streak);
    grantXp(world, killer, XP.kill + bounty);
    if (killer.alive && killer.stats.killHeal) {
      killer.hp = Math.min(killer.stats.maxHp, killer.hp + killer.stats.maxHp * killer.stats.killHeal);
    }
  }
  world.emit(EV.KILL, killer ? killer.id : 0, car.id, weapon);
}
