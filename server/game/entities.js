import { createCarBody } from '../../shared/physics/car.js';
import { computeStats } from '../../shared/progression/stats.js';
import { DEFAULT_LOADOUT, sanitizeLoadout } from '../../shared/garage/loadout.js';

/** A car is a physics body plus combat, progression and race bookkeeping. */
export function createCar({ id, name, color, bot = false, skill = 1, loadout = DEFAULT_LOADOUT }) {
  const car = {
    ...createCarBody(),
    id, name, color, bot, skill,
    loadout: sanitizeLoadout(loadout),
    // Networking (human drivers only)
    queue: [], ack: 0, lastQ: 0, budget: 0, idle: 0,
    input: { th: 0, st: 0, f: 0 },
    // Combat
    hp: 100, shield: 0, shieldDelay: 0,
    alive: true, respawn: 0, protect: 0, firing: false,
    cd: { mg: 0, rocket: 0, mine: 0, tesla: 0, ram: 0 },
    lastHitBy: 0, lastHitAt: -99, overcharge: 0, streak: 0, heat: 0, overheat: 0, charge: 0, charging: false,
    buff: { gun: '', time: 0 },
    lock: { id: 0, progress: 0, lost: 0 }, lockedBy: { id: 0, progress: 0 },
    // Progression
    up: {}, stats: computeStats({}, sanitizeLoadout(loadout)),
    xp: 0, level: 1, pending: 0, choices: null,
    kills: 0, deaths: 0, damage: 0,
    // Race
    progress: 0, prevTi: 0, lapsDone: 0, place: 0,
    finished: false, finishTime: 0,
    // Bot scratch state
    ai: { lane: 0, laneTimer: 0, pickTimer: 0 },
  };
  return car;
}

/** Reset everything that belongs to a single match, keeping identity. */
export function resetCarForMatch(car) {
  car.up = {};
  car.stats = computeStats(car.up, car.loadout);
  car.hp = car.stats.maxHp;
  car.overcharge = 0; car.streak = 0; car.buff = { gun: '', time: 0 }; car.charging = false;
  car.lock = { id: 0, progress: 0, lost: 0 }; car.lockedBy = { id: 0, progress: 0 };
  car.shield = 0; car.shieldDelay = 0;
  car.alive = true; car.respawn = 0; car.protect = 0; car.firing = false;
  car.cd.mg = car.cd.rocket = car.cd.mine = car.cd.tesla = car.cd.ram = 0;
  car.lastHitBy = 0; car.lastHitAt = -99;
  car.xp = 0; car.level = 1; car.pending = 0; car.choices = null;
  car.kills = 0; car.deaths = 0; car.damage = 0;
  car.lapsDone = 0; car.place = 0; car.finished = false; car.finishTime = 0;
  car.vx = car.vz = 0; car.nitro = 1; car.pad = 0; car.drift = 0; car.y = 0; car.vy = 0; car.nitroLock = 0; car.heat = 0; car.overheat = 0; car.charge = 0; car.wallHit = 0; car.boosting = false;
  car.queue.length = 0; car.budget = 0; car.idle = 0;
  car.input.th = car.input.st = car.input.f = 0;
}
