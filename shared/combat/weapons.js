/** Weapon tuning. Tier-indexed arrays use index = tier - 1. */
export const WEAPONS = Object.freeze({
  rocket: {
    // Flight: leaves the roof pod climbing at launchPitch, accelerates from launchSpeed to speed,
    // coasts for boost seconds (the climb), then turns at up to `turn` rad/s onto the target in 3D.
    speed: 92, turn: 3.2, life: 4.2, radius: 8,
    launchSpeed: 40, launchPitch: 0.5, boost: 0.38, accel: 140,
    lockRange: 140, lockCone: 0.55,
    // Every car carries the basic launcher (index 0); the Hellfire upgrade adds three tiers.
    damage: [32, 44, 57, 72],
    cooldown: [7, 5, 3.8, 2.8],
  },
  mine: {
    armTime: 0.7, trigger: 4.2, radius: 8, life: 30, maxActive: 3,
    damage: [48, 62, 78],
    cooldown: [5, 4, 3],
  },
  tesla: {
    range: 24,
    damage: [9, 14, 20],
    interval: [1.6, 1.4, 1.2],
  },
  ram: { minSpeed: 14, damagePerSpeed: 0.55 },
  // Crates cycle through three kinds: repair, nitro refill + surge, and a weapon (laser, scattergun
  // or autocannon for a few seconds, see BUFF_TIME).
  pickup: { heal: 40, respawn: 10, radius: 3.6, kinds: ['repair', 'nitro', 'weapon'] },
});
