import { LAPS } from '../../../shared/constants.js';
import { EV } from '../../../shared/protocol.js';
import { XP } from '../../../shared/progression/xp.js';
import { grantXp } from './progression.js';

/** Lap counting from centreline progress, finishing and live standings. */
export function raceSystem(world) {
  const { track } = world;
  for (const car of world.cars.values()) {
    const moved = track.delta(car.prevTi, car.ti);
    car.prevTi = car.ti;
    car.progress += moved;
    if (car.finished) continue;

    const laps = Math.floor(car.progress / track.n);
    if (laps > car.lapsDone) {
      car.lapsDone = laps;
      if (laps >= LAPS) {
        world.finishers += 1;
        if (world.finishers === 1) world.firstFinishAt = world.time;
        grantXp(world, car, XP.finishBase / world.finishers);
        car.finished = true;
        car.finishTime = world.time;
        car.protect = 9999;
        car.choices = null;
        world.emit(EV.FINISH, car.id, world.finishers);
      } else {
        grantXp(world, car, XP.lap);
        world.emit(EV.LAP, car.id, laps + 1);
      }
    }
  }
  rankCars(world);
}

export function rankCars(world) {
  const order = [...world.cars.values()].sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished) return a.finishTime - b.finishTime;
    return b.progress - a.progress;
  });
  order.forEach((car, i) => { car.place = i + 1; });
  return order;
}
