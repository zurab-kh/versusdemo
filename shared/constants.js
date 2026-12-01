/** Core tuning shared by the authoritative server and the predicting client. */
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const SNAPSHOT_RATE = 30;
export const ROSTER_RATE = 5;

export const MAX_CARS = 8;
export const BOT_FILL = 6;
export const LAPS = 2;

export const CAR_RADIUS = 2.1;
/** Jump ramps: length and lip height in metres, and the pull that brings cars back down. */
export const RAMP = Object.freeze({ length: 10, height: 1.1, gravity: 30, minSpeed: 20 });
export const WALL_MARGIN = 1.7;

export const PHASE = Object.freeze({
  LOBBY: 'lobby',
  COUNTDOWN: 'countdown',
  RACE: 'race',
  RESULTS: 'results',
});

export const TIMING = Object.freeze({
  lobby: 40,
  countdown: 4,
  raceLimit: 420,
  afterFirstFinish: 40,
  results: 14,
  respawn: 2.5,
  spawnProtect: 2.5,
  /** Seconds after the start before any weapon (or ram damage) works: the pack gets clear first. */
  weaponsHot: 6,
});

/** Bit flags packed into the client input message. */
export const INPUT = Object.freeze({ FIRE: 1, NITRO: 2, HANDBRAKE: 4, ROCKET: 8, MINE: 16 });

/** Bit flags packed into the per-car snapshot record. */
export const CAR_FLAG = Object.freeze({ ALIVE: 1, PROTECTED: 2, NITRO: 4, FINISHED: 8, FIRING: 16, CHARGING: 32, LASER: 64 });

/** Factory paints: racing blue, rosso, yellow, green, violet, orange, teal, pearl white. */
export const CAR_COLORS = ['#2f7fe0', '#d4202f', '#f2b90c', '#35a55a', '#7a4fd0', '#ee6a1f', '#16a7a2', '#eceef2'];

export const DEMO_START_BALANCE = 1000;
/** Buy-in tables for the demo prize pool and the house rake taken from every pot. */
export const BUY_INS = [50, 100, 250, 500];
export const DEFAULT_BUY_IN = 100;
export const HOUSE_RAKE = 0.1;
