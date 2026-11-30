/** Wire message types. Client → server (C) and server → client (S). */
export const C = Object.freeze({
  HELLO: 'hello',
  INPUT: 'in',
  PICK: 'pick',
  BET: 'bet',
  START: 'start',
  PING: 'ping',
});

export const S = Object.freeze({
  WELCOME: 'welcome',
  SNAPSHOT: 'snap',
  ROSTER: 'roster',
  RESULTS: 'results',
  PONG: 'pong',
  ERROR: 'error',
});

/** Gameplay events batched into snapshots (first array element is the kind). */
export const EV = Object.freeze({
  SHOT: 'shot',       // [kind, shooterId, x1, z1, x2, z2, hitId]
  ZAP: 'zap',         // [kind, fromId, toId]
  BOOM: 'boom',       // [kind, x, z, size]
  KILL: 'kill',       // [kind, killerId, victimId, weapon]
  HIT: 'hit',         // [kind, victimId, amount, attackerId]
  PICKUP: 'pickup',   // [kind, carId, pickupIndex]
  LEVEL: 'level',     // [kind, carId, level]
  UPGRADE: 'upg',     // [kind, carId, upgradeId, tier]
  LAP: 'lap',         // [kind, carId, lap]
  FINISH: 'finish',   // [kind, carId, place]
  RAM: 'ram',         // [kind, x, z, force]
});
