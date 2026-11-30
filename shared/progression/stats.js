import { tierOf } from './upgrades.js';

/** Derive every gameplay number of a car from its owned upgrade tiers. */
export function computeStats(owned = {}) {
  const t = (id) => tierOf(owned, id);
  return {
    // Handling
    maxSpeed: 52 * (1 + 0.06 * t('turbo')),
    accel: 30 * (1 + 0.09 * t('turbo')),
    brake: 70,
    maxReverse: 16,
    turn: 2.5 * (1 + 0.08 * t('slicks')),
    grip: 7 * (1 + 0.25 * t('slicks')),
    nitroDuration: 2.2 * (1 + 0.4 * t('nitro')),
    nitroRegen: 0.085 * (1 + 0.35 * t('nitro')),
    // Survivability
    maxHp: 100 + 30 * t('plating'),
    damageTaken: 1 - 0.12 * t('reactive'),
    shieldMax: t('shield') ? 25 + 20 * t('shield') : 0,
    regen: 2.5 * t('nanobots'),
    // Offence
    mgDamage: 3.6 * (1 + 0.25 * t('mg_damage')),
    mgInterval: 0.11 / (1 + 0.22 * t('mg_rate')),
    rocketTier: 1 + t('rockets'),
    mineTier: t('mines'),
    teslaTier: t('tesla'),
    ramMult: 1 + 1.2 * t('ram'),
    ramSelf: 1 - 0.4 * t('ram'),
    // Economy
    xpMult: 1 + 0.15 * t('salvager'),
    killHeal: 0.2 * t('salvager'),
  };
}
