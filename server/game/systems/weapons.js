import { INPUT, CAR_RADIUS, TIMING } from '../../../shared/constants.js';
import { EV } from '../../../shared/protocol.js';
import { WEAPONS } from '../../../shared/combat/weapons.js';
import { CHASSIS, GUNS, GUN_IDS, activeGun } from '../../../shared/garage/loadout.js';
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
    car.charging = false;
    if (car.buff.time > 0) { car.buff.time -= dt; if (car.buff.time <= 0) { car.charge = 0; car.heat = 0; } }
    if (!car.alive || car.finished || world.time < TIMING.weaponsHot) { cd.mg = Math.max(cd.mg, 0); car.heat = 0; car.charge = 0; continue; }

    const flags = car.input.f;
    const gun = GUNS[activeGun(car)];
    const trigger = (flags & INPUT.FIRE) !== 0 && car.overheat <= 0;
    // Barrel heat (rotary guns): sustained fire boils over and locks the gun out for a moment.
    if (car.overheat > 0) { car.overheat -= dt; if (car.overheat <= 0) car.heat = 0.25; }
    else if (!trigger) car.heat = Math.max(0, car.heat - (gun.cool || 1) * dt);
    if (trigger) {
      car.firing = true;
      // Charged guns: the shot only breaks after the trigger has been held long enough.
      if (gun.charge && cd.mg <= 0) { car.charge += dt; car.charging = true; }
      const ready = !gun.charge || car.charge >= gun.charge;
      while (cd.mg <= 0 && ready && car.overheat <= 0) {
        fireGun(world, car);
        cd.mg += gun.interval / car.stats.gunRateMult;
        car.charge = 0;
        if (gun.heat) {
          car.heat += gun.heat;
          if (car.heat >= 1) { car.heat = 1; car.overheat = gun.overheat; world.emit(EV.OVERHEAT, car.id); }
        }
        if (gun.charge) break;
      }
      if (cd.mg < 0 && !ready) cd.mg = 0;
    } else {
      car.charge = Math.max(0, car.charge - dt * 2);
      if (cd.mg < 0) cd.mg = 0;
    }

    if (flags & INPUT.ROCKET && car.stats.rocketTier && cd.rocket <= 0) fireRocket(world, car);
    if (flags & INPUT.MINE && car.stats.mineTier && cd.mine <= 0) dropMine(world, car);
    if (car.stats.teslaTier && cd.tesla <= 0) teslaPulse(world, car);
  }
}

/** One trigger pull of the car's primary gun: every pellet is its own ray. */
function fireGun(world, car) {
  const id = activeGun(car), gun = GUNS[id], gunIndex = GUN_IDS.indexOf(id);
  const target = findTarget(world, car, gun.range, gun.cone);
  const aim = target ? Math.atan2(target.z - car.z, target.x - car.x) : car.h;
  const ox = car.x + Math.cos(car.h) * 2.4, oz = car.z + Math.sin(car.h) * 2.4;
  const damage = gun.damage * car.stats.gunDamageMult;
  // Bots get a looser grouping so human drivers are not out-aimed by perfect tracking.
  const spread = gun.spread * (car.bot ? (gun.pellets > 1 ? 1.2 : 3) : 1);

  for (let p = 0; p < gun.pellets; p++) {
    const angle = aim + (world.rng() - 0.5) * 2 * spread;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const struck = [];
    let hit = null, hitT = gun.range;
    for (const other of world.cars.values()) {
      if (other === car || !other.alive) continue;
      const cx = other.x - ox, cz = other.z - oz;
      const t = cx * dx + cz * dz;
      if (t < 0 || t > gun.range + HIT_RADIUS) continue;
      const perp2 = cx * cx + cz * cz - t * t;
      if (perp2 > HIT_RADIUS * HIT_RADIUS) continue;
      const entry = Math.max(0, t - Math.sqrt(HIT_RADIUS * HIT_RADIUS - perp2));
      if (gun.pierce) struck.push(other);
      else if (entry < hitT) { hitT = entry; hit = other; }
    }
    if (!gun.pierce && hit) struck.push(hit);
    const ex = ox + dx * hitT, ez = oz + dz * hitT;
    world.emit(EV.SHOT, car.id, round2(ox), round2(oz), round2(ex), round2(ez), struck.length ? struck[0].id : 0, gunIndex);
    for (const victim of struck) {
      const dist = Math.hypot(victim.x - ox, victim.z - oz);
      const scale = gun.falloff ? 1 - (1 - gun.falloff) * Math.min(1, dist / gun.range) : 1;
      applyDamage(world, victim, damage * scale, car, id);
      // Heavy hits shove the target along the line of fire.
      if (gun.knock && victim.alive) { victim.vx += dx * gun.knock; victim.vz += dz * gun.knock; }
    }
    if (gun.splash && hit) {
      for (const other of world.cars.values()) {
        if (other === car || other === hit || !other.alive) continue;
        if (Math.hypot(other.x - ex, other.z - ez) < gun.splash) applyDamage(world, other, gun.splashDamage, car, id);
      }
    }
  }
}

function fireRocket(world, car) {
  const cfg = WEAPONS.rocket, tier = car.stats.rocketTier;
  car.cd.rocket = cfg.cooldown[tier - 1];
  const target = findTarget(world, car, cfg.lockRange, cfg.lockCone);
  // The top launcher tier fires a pair: one from each side, fanning out before they home in.
  const pods = tier >= cfg.damage.length ? [-1, 1] : [0];
  // Rockets leave the roof pod pitched up and climb before they turn onto the target.
  const podY = (CHASSIS[car.loadout.ch] || CHASSIS.brawler).pod + (car.y || 0);
  for (const side of pods) {
    const h = car.h + side * 0.22, c = Math.cos(cfg.launchPitch) * cfg.launchSpeed;
    world.rockets.push({
      id: world.nextEntityId++, owner: car.id, tier, age: 0,
      x: car.x - Math.cos(car.h) * 0.6 - Math.sin(car.h) * side * 0.45, y: podY, z: car.z - Math.sin(car.h) * 0.6 + Math.cos(car.h) * side * 0.45,
      // Inherit the car's own speed so a rocket fired at full pace does not fall behind its launcher.
      vx: Math.cos(h) * c + car.vx, vy: Math.sin(cfg.launchPitch) * cfg.launchSpeed, vz: Math.sin(h) * c + car.vz,
      h, pitch: cfg.launchPitch,
      life: cfg.life, target: target ? target.id : 0, ti: car.ti, damageScale: pods.length > 1 ? 0.62 : 1,
    });
  }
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
