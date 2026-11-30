import { EV } from '../../../shared/protocol.js';
import { xpToNext } from '../../../shared/progression/xp.js';
import { UPGRADES, rollChoices, tierOf } from '../../../shared/progression/upgrades.js';
import { computeStats } from '../../../shared/progression/stats.js';

export function grantXp(world, car, amount) {
  if (amount <= 0 || car.finished) return;
  car.xp += amount * car.stats.xpMult;
  while (car.xp >= xpToNext(car.level)) {
    car.xp -= xpToNext(car.level);
    car.level += 1;
    car.pending += 1;
    world.emit(EV.LEVEL, car.id, car.level);
  }
  offerChoices(world, car);
}

/** Present the next set of upgrade cards if the driver has unspent level-ups. */
export function offerChoices(world, car) {
  if (car.choices || car.pending <= 0) return;
  const picks = rollChoices(car.up, world.rng);
  if (!picks.length) { car.pending = 0; return; }
  car.choices = picks;
}

export function applyChoice(world, car, index) {
  if (!car.choices) return false;
  const id = car.choices[index];
  if (!id || tierOf(car.up, id) >= UPGRADES[id].max) return false;

  const before = car.stats.maxHp;
  car.up[id] = tierOf(car.up, id) + 1;
  car.stats = computeStats(car.up, car.loadout);
  if (car.alive) car.hp = Math.min(car.stats.maxHp, car.hp + (car.stats.maxHp - before));
  if (id === 'shield') car.shield = car.stats.shieldMax;

  car.choices = null;
  car.pending -= 1;
  world.emit(EV.UPGRADE, car.id, id, car.up[id]);
  offerChoices(world, car);
  return true;
}
