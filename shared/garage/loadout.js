/**
 * The garage: what a driver brings to the grid before any in-race upgrade.
 * A loadout is a chassis, a primary gun and a handful of starting tuning points.
 * Names and descriptions live in the client locales; this file is the rule book shared by
 * the server (authority) and the client (prediction, garage UI).
 */

/** Chassis classes. `body` indexes the car meshes in the renderer. */
export const CHASSIS = Object.freeze({
  interceptor: { body: 0, speed: 1.06, accel: 1.1, turn: 1.08, grip: 1.05, hp: 85, armor: 1, ram: 0.8, nitro: 1.1 },
  brawler: { body: 1, speed: 1, accel: 1, turn: 1, grip: 1, hp: 105, armor: 1, ram: 1, nitro: 1 },
  juggernaut: { body: 2, speed: 0.95, accel: 0.92, turn: 0.93, grip: 1.1, hp: 140, armor: 0.92, ram: 1.6, nitro: 0.9 },
});
export const CHASSIS_IDS = Object.keys(CHASSIS);

/**
 * Primary guns (all hitscan, fired with FIRE).
 * pellets: rays per trigger pull · pierce: passes through cars · splash: blast at the impact.
 */
export const GUNS = Object.freeze({
  vulcan: { damage: 3.6, interval: 0.11, range: 78, cone: 0.2, spread: 0.035, pellets: 1 },
  scatter: { damage: 3.5, interval: 0.78, range: 36, cone: 0.34, spread: 0.15, pellets: 7 },
  rail: { damage: 36, interval: 1.25, range: 150, cone: 0.13, spread: 0.004, pellets: 1, pierce: true },
  cannon: { damage: 13, interval: 0.42, range: 96, cone: 0.17, spread: 0.02, pellets: 1, splash: 5.5, splashDamage: 6 },
});
export const GUN_IDS = Object.keys(GUNS);

/** Starting tuning: spend TUNE_POINTS across these tracks, at most TUNE_MAX in one. */
export const TUNING = Object.freeze(['engine', 'armor', 'firepower', 'nitro']);
export const TUNE_POINTS = 4;
export const TUNE_MAX = 3;
export const TUNE_EFFECT = Object.freeze({ speed: 0.025, accel: 0.05, hp: 12, damage: 0.07, nitro: 0.15 });

export const DEFAULT_LOADOUT = Object.freeze({ ch: 'brawler', gun: 'vulcan', tu: Object.freeze([1, 1, 1, 1]) });

/** Clamp anything a client sends into a legal loadout. */
export function sanitizeLoadout(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const ch = CHASSIS[source.ch] ? source.ch : DEFAULT_LOADOUT.ch;
  const gun = GUNS[source.gun] ? source.gun : DEFAULT_LOADOUT.gun;
  const tu = [0, 0, 0, 0];
  let left = TUNE_POINTS;
  if (Array.isArray(source.tu)) {
    for (let i = 0; i < TUNING.length; i++) {
      const want = Math.max(0, Math.min(TUNE_MAX, Math.floor(Number(source.tu[i]) || 0), left));
      tu[i] = want;
      left -= want;
    }
  }
  return { ch, gun, tu };
}

/** A legal random loadout for bots. */
export function randomLoadout(rng) {
  const tu = [0, 0, 0, 0];
  for (let p = 0; p < TUNE_POINTS; p++) {
    let i = Math.floor(rng() * TUNING.length);
    while (tu[i] >= TUNE_MAX) i = (i + 1) % TUNING.length;
    tu[i]++;
  }
  return { ch: CHASSIS_IDS[Math.floor(rng() * CHASSIS_IDS.length)], gun: GUN_IDS[Math.floor(rng() * GUN_IDS.length)], tu };
}
