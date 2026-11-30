import { stepCar } from '../../../shared/physics/car.js';
import { EV } from '../../../shared/protocol.js';
import { XP } from '../../../shared/progression/xp.js';
import { grantXp } from './progression.js';

const COAST = { th: 0, st: 0, f: 0 };
// Headroom for clients on slow devices that deliver a burst of inputs once per long frame.
const MAX_STEPS_PER_TICK = 4;
const BUDGET_CAP = 20;

/**
 * Advances every car. Human cars consume their queued inputs one per simulation step so the
 * server replays exactly the sequence the client predicted; a step budget stops speed hacks.
 */
export function movementSystem(world, dt) {
  for (const car of world.cars.values()) {
    const driving = car.alive;
    if (car.bot || car.finished) {
      car.queue.length && (car.ack = car.queue[car.queue.length - 1].q, car.queue.length = 0);
      if (driving) step(world, car, car.input, dt);
      continue;
    }

    car.budget = Math.min(BUDGET_CAP, car.budget + 1);
    if (!driving) {
      if (car.queue.length) { car.ack = car.queue[car.queue.length - 1].q; car.queue.length = 0; }
      continue;
    }
    if (car.queue.length === 0) {
      // Tab hidden or connection stalled: coast instead of freezing mid-track.
      car.idle += dt;
      if (car.idle > 0.4) { car.input.f = 0; step(world, car, COAST, dt); car.budget -= 1; }
      continue;
    }
    car.idle = 0;
    let steps = Math.min(car.queue.length, Math.floor(car.budget), MAX_STEPS_PER_TICK);
    while (steps-- > 0) {
      const input = car.queue.shift();
      car.input = input;
      car.ack = input.q;
      car.budget -= 1;
      step(world, car, input, dt);
    }
    if (car.queue.length > 30) car.queue.splice(0, car.queue.length - 30);
  }
}

function step(world, car, input, dt) {
  stepCar(car, input, car.stats, dt, world.track);
  if (car.driftKick > 0) {
    world.emit(EV.DRIFT, car.id, Math.round(car.driftKick * 100) / 100);
    grantXp(world, car, XP.drift * car.driftKick);
  }
  if (car.wallHit > 22 && car.protect <= 0) {
    car.pendingWallDamage = (car.pendingWallDamage || 0) + (car.wallHit - 22) * 0.35;
  }
}
