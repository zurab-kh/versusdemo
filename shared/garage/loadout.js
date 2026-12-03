/**
 * The garage: what a driver brings to the grid before any in-race upgrade.
 * A loadout is a chassis, a primary gun and a handful of starting tuning points.
 * Names and descriptions live in the client locales; this file is the rule book shared by
 * the server (authority) and the client (prediction, garage UI).
 */

/** Chassis classes. `body` indexes the car meshes in the renderer. */
export const CHASSIS = Object.freeze({
  // `pod` is the height of the roof rocket pod each body carries (where rockets leave from).
  interceptor: { body: 0, pod: 1.55, speed: 1.06, accel: 1.1, turn: 1.08, grip: 1.05, hp: 85, armor: 1, ram: 0.8, nitro: 1.1 },
  brawler: { body: 1, pod: 2.45, speed: 1, accel: 1, turn: 1, grip: 1, hp: 105, armor: 1, ram: 1, nitro: 1 },
  juggernaut: { body: 2, pod: 2.75, speed: 0.95, accel: 0.92, turn: 0.93, grip: 1.1, hp: 140, armor: 0.92, ram: 1.6, nitro: 0.9 },
});
export const CHASSIS_IDS = Object.keys(CHASSIS);

/**
 * Primary guns (all hitscan, fired with FIRE).
 * pellets: rays per trigger pull · pierce: passes through cars · splash: blast at the impact.
 * heat/cool/overheat: barrel heat per shot, cooling per second, lock-out seconds when it boils over.
 * falloff: share of damage left at maximum range · knock: shove given to whoever is hit.
 * charge: seconds the trigger must be held before the shot breaks.
 */
export const GUNS = Object.freeze({
  vulcan: { damage: 3.9, interval: 0.1, range: 78, cone: 0.2, spread: 0.035, pellets: 1, heat: 0.03, cool: 0.4, overheat: 1.7 },
  scatter: { damage: 4.4, interval: 0.78, range: 38, cone: 0.34, spread: 0.15, pellets: 7, falloff: 0.55, knock: 1.6 },
  rail: { damage: 40, interval: 1.0, range: 150, cone: 0.13, spread: 0.004, pellets: 1, pierce: true, charge: 0.4, knock: 3 },
  cannon: { damage: 13, interval: 0.42, range: 96, cone: 0.17, spread: 0.02, pellets: 1, splash: 5.5, splashDamage: 6, knock: 2.2 },
});
export const GUN_IDS = Object.keys(GUNS);

/**
 * Every car races with the Vulcan. The other guns come from weapon crates on the track and
 * replace it for a few seconds: the laser (id 'rail'), the scattergun and the autocannon.
 */
export const STOCK_GUN = 'vulcan';
export const BUFF_GUNS = Object.freeze(['rail', 'scatter', 'cannon']);
export const BUFF_TIME = Object.freeze({ rail: 10, scatter: 12, cannon: 12 });

/** Starting tuning: spend TUNE_POINTS across these tracks, at most TUNE_MAX in one. */
export const TUNING = Object.freeze(['engine', 'armor', 'firepower', 'nitro']);
export const TUNE_POINTS = 4;
export const TUNE_MAX = 3;
export const TUNE_EFFECT = Object.freeze({ speed: 0.025, accel: 0.05, hp: 12, damage: 0.07, nitro: 0.15 });

export const DEFAULT_LOADOUT = Object.freeze({ ch: 'brawler', gun: 'vulcan', tu: Object.freeze([1, 1, 1, 1]) });

/** The gun a car is firing right now: its pick-up while one is active, the Vulcan otherwise. */
export const activeGun = (car) => (car.buff && car.buff.time > 0 ? car.buff.gun : STOCK_GUN);

/** Clamp anything a client sends into a legal loadout. */
export function sanitizeLoadout(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const ch = CHASSIS[source.ch] ? source.ch : DEFAULT_LOADOUT.ch;
  const gun = STOCK_GUN; // guns are no longer chosen in the garage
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
  return { ch: CHASSIS_IDS[Math.floor(rng() * CHASSIS_IDS.length)], gun: STOCK_GUN, tu };
}
