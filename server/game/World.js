import { LAPS } from '../../shared/constants.js';
import { movementSystem } from './systems/movement.js';
import { collisionSystem } from './systems/collisions.js';
import { weaponSystem } from './systems/weapons.js';
import { projectileSystem } from './systems/projectiles.js';
import { survivalSystem } from './systems/survival.js';
import { pickupSystem } from './systems/pickups.js';
import { raceSystem, rankCars } from './systems/race.js';
import { botSystem } from './ai/BotBrain.js';
import { resetCarForMatch } from './entities.js';

/**
 * Authoritative simulation of one match: cars, projectiles, pickups and the event queue.
 * Systems are plain functions run in a fixed order every tick.
 */
export class World {
  constructor(track, rng) {
    this.track = track;
    this.rng = rng;
    this.cars = new Map();
    this.rockets = [];
    this.mines = [];
    this.pickups = track.pickups.map((index) => ({ index, ...track.pointAt(index), timer: 0, taken: 0 }));
    this.events = [];
    this.time = 0;
    this.racing = false;
    this.finishers = 0;
    this.firstFinishAt = 0;
    this.nextEntityId = 1;
  }

  addCar(car) { this.cars.set(car.id, car); }
  removeCar(id) { this.cars.delete(id); }
  emit(...event) { this.events.push(event); }
  drainEvents() { const e = this.events; this.events = []; return e; }

  /** Line everyone up behind the start line and wipe match state. */
  resetToGrid() {
    const { track } = this;
    let slot = 0;
    for (const car of this.cars.values()) {
      resetCarForMatch(car);
      const index = track.n - 6 - Math.floor(slot / 2) * 5;
      const p = track.pointAt(index, slot % 2 ? -5 : 5);
      car.x = p.x; car.z = p.z; car.h = p.h; car.y = track.elev[track.wrap(index)]; car.vy = 0;
      car.ti = car.prevTi = track.wrap(index);
      car.progress = index - track.n;
      slot++;
    }
    this.rockets.length = 0;
    this.mines.length = 0;
    for (const p of this.pickups) { p.timer = 0; p.taken = 0; }
    this.time = 0;
    this.finishers = 0;
    this.firstFinishAt = 0;
    this.racing = false;
    rankCars(this);
  }

  tick(dt) {
    if (!this.racing) {
      // Keep acknowledging inputs so clients do not accumulate a prediction backlog.
      for (const car of this.cars.values()) {
        if (car.queue.length) { car.ack = car.queue[car.queue.length - 1].q; car.queue.length = 0; }
      }
      return;
    }
    this.time += dt;
    botSystem(this, dt);
    movementSystem(this, dt);
    collisionSystem(this, dt);
    weaponSystem(this, dt);
    projectileSystem(this, dt);
    pickupSystem(this, dt);
    survivalSystem(this, dt);
    raceSystem(this, dt);
  }

  get totalProgress() { return LAPS * this.track.n; }
}
