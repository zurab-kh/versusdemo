import { tierOf } from './upgrades.js';
import { CHASSIS, DEFAULT_LOADOUT, GUNS, TUNE_EFFECT } from '../garage/loadout.js';

/**
 * Derive every gameplay number of a car from its garage loadout (chassis, gun, starting
 * tuning) and the upgrade tiers it has earned during the race.
 */
export function computeStats(owned = {}, loadout = DEFAULT_LOADOUT) {
  const t = (id) => tierOf(owned, id);
  const chassis = CHASSIS[loadout.ch] || CHASSIS.brawler;
  const gun = GUNS[loadout.gun] || GUNS.vulcan;
  const [engine, armor, firepower, nitro] = loadout.tu || DEFAULT_LOADOUT.tu;
  return {
    // Handling
    maxSpeed: 52 * chassis.speed * (1 + TUNE_EFFECT.speed * engine) * (1 + 0.06 * t('turbo')),
    accel: 30 * chassis.accel * (1 + TUNE_EFFECT.accel * engine) * (1 + 0.09 * t('turbo')),
    brake: 70,
    maxReverse: 16,
    turn: 2.5 * chassis.turn * (1 + 0.08 * t('slicks')),
    grip: 7 * chassis.grip * (1 + 0.25 * t('slicks')),
    nitroDuration: 2.2 * chassis.nitro * (1 + TUNE_EFFECT.nitro * nitro) * (1 + 0.4 * t('nitro')),
    nitroRegen: 0.085 * (1 + TUNE_EFFECT.nitro * nitro) * (1 + 0.35 * t('nitro')),
    // Survivability
    maxHp: chassis.hp + TUNE_EFFECT.hp * armor + 30 * t('plating'),
    damageTaken: chassis.armor * (1 - 0.12 * t('reactive')),
    shieldMax: t('shield') ? 25 + 20 * t('shield') : 0,
    regen: 2.5 * t('nanobots'),
    // Offence
    gun: 'vulcan',
    // Multipliers from tuning and upgrades; they apply to whichever gun the car is holding.
    gunDamageMult: (1 + TUNE_EFFECT.damage * firepower) * (1 + 0.25 * t('mg_damage')),
    gunRateMult: 1 + 0.22 * t('mg_rate'),
    gunDamage: gun.damage * (1 + TUNE_EFFECT.damage * firepower) * (1 + 0.25 * t('mg_damage')),
    gunInterval: gun.interval / (1 + 0.22 * t('mg_rate')),
    // No launcher until the first rocket upgrade; tiers 2..4 index the rocket tables.
    rocketTier: t('rockets') ? 1 + t('rockets') : 0,
    mineTier: t('mines'),
    teslaTier: t('tesla'),
    ramMult: chassis.ram * (1 + 1.2 * t('ram')),
    ramSelf: 1 - 0.4 * t('ram'),
    // Economy
    xpMult: 1 + 0.15 * t('salvager'),
    killHeal: 0.2 * t('salvager'),
  };
}
