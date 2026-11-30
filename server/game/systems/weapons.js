import { INPUT, CAR_RADIUS } from '../../../shared/constants.js';
import { EV } from '../../../shared/protocol.js';
import { WEAPONS } from '../../../shared/combat/weapons.js';
import { wrapAngle, round2 } from '../../../shared/math.js';
import { applyDamage } from './damage.js';

const HIT_RADIUS = CAR_RADIUS + 0.3;

/** Best enemy inside a forward cone, preferring the one closest to the crosshair. */
export function findTarget(world, car, range, cone) {
  let best = null, bestScore = Infinity;
  for (const other of world.cars.values()) {
    if (other === car || !other.alive || other.finished || other.protect > 0) continue;
    const dx = other.x - car.x, dz = other.z - car.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range || dist < 0.5) continue;
    const off = Math.abs(wrapAngle(Math.atan2(dz, dx) - car.h));
    if (off > cone) continue;
    const score = off * 60 + dist;
    if (score < bestScore) { bestScore = score; best = other; }
  }
  return best;
}

export function weaponSystem(world, dt) {
  for (const car of world.cars.values()) {
    const cd = car.cd;
    cd.mg -= dt; cd.rocket = Math.max(0, cd.rocket - dt); cd.mine = Math.max(0, cd.mine - dt); cd.tesla -= dt;
    car.firing = false;
    if (!car.alive || car.finished) { cd.mg = Math.max(cd.mg, 0); continue; }

    const flags = car.input.f;
    if (flags & INPUT.FIRE) {
      car.firing = true;
      while (cd.mg <= 0) { fireMachineGun(world, car); cd.mg += car.stats.mgInterval; }
    } else if (cd.mg < 0) cd.mg = 0;

    if (flags & INPUT.ROCKET && car.stats.rocketTier && cd.rocket <= 0) fireRocket(world, car);
    if (flags & INPUT.MINE && car.stats.mineTier && cd.mine <= 0) dropMine(world, car);
    if (car.stats.teslaTier && cd.tesla <= 0) teslaPulse(world, car);
  }
}

function fireMachineGun(world, car) {
  const { range, cone, spread } = WEAPONS.mg;
  const target = findTarget(world, car, range, cone);
  let angle = target ? Math.atan2(target.z - car.z, target.x - car.x) : car.h;
  // Bots get a looser grouping so human drivers are not out-aimed by perfect tracking.
  angle += (world.rng() - 0.5) * 2 * spread * (car.bot ? 3 : 1);
  const dx = Math.cos(angle), dz = Math.sin(angle);
  const ox = car.x + Math.cos(car.h) * 2.4, oz = car.z + Math.sin(car.h) * 2.4;

  let hit = null, hitT = range;
  for (const other of world.cars.values()) {
    if (other === car || !other.alive) continue;
    const cx = other.x - ox, cz = other.z - oz;
    const t = cx * dx + cz * dz;
    if (t < 0 || t > hitT + HIT_RADIUS) continue;
    const perp2 = cx * cx + cz * cz - t * t;
    if (perp2 > HIT_RADIUS * HIT_RADIUS) continue;
    const entry = t - Math.sqrt(HIT_RADIUS * HIT_RADIUS - perp2);
    if (entry < hitT) { hitT = Math.max(0, entry); hit = other; }
  }
  world.emit(EV.SHOT, car.id, round2(ox), round2(oz), round2(ox + dx * hitT), round2(oz + dz * hitT), hit ? hit.id : 0);
  if (hit) applyDamage(world, hit, car.stats.mgDamage, car, 'mg');
}

function fireRocket(world, car) {
  const cfg = WEAPONS.rocket, tier = car.stats.rocketTier;
  car.cd.rocket = cfg.cooldown[tier - 1];
  const target = findTarget(world, car, cfg.lockRange, cfg.lockCone);
  world.rockets.push({
    id: world.nextEntityId++, owner: car.id, tier,
    x: car.x + Math.cos(car.h) * 2.6, z: car.z + Math.sin(car.h) * 2.6, h: car.h,
    life: cfg.life, target: target ? target.id : 0, ti: car.ti,
  });
}

function dropMine(world, car) {
  const cfg = WEAPONS.mine, tier = car.stats.mineTier;
  const mine = world.mines.filter((m) => m.owner === car.id);
  if (mine.length >= cfg.maxActive) world.mines.splice(world.mines.indexOf(mine[0]), 1);
  car.cd.mine = cfg.cooldown[tier - 1];
  world.mines.push({
    id: world.nextEntityId++, owner: car.id, tier,
    x: car.x - Math.cos(car.h) * 3.4, z: car.z - Math.sin(car.h) * 3.4,
    arm: cfg.armTime, life: cfg.life,
  });
}

function teslaPulse(world, car) {
  const cfg = WEAPONS.tesla, tier = car.stats.teslaTier;
  const target = findTarget(world, car, cfg.range, Math.PI);
  if (!target) { car.cd.tesla = 0.2; return; }
  car.cd.tesla = cfg.interval[tier - 1];
  world.emit(EV.ZAP, car.id, target.id);
  applyDamage(world, target, cfg.damage[tier - 1], car, 'tesla');
}
