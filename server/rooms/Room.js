import { BOT_FILL, CAR_COLORS, DT, MAX_CARS, PHASE, ROSTER_RATE, SNAPSHOT_RATE, TICK_RATE, TIMING } from '../../shared/constants.js';
import { C, S } from '../../shared/protocol.js';
import { clamp, createRng } from '../../shared/math.js';
import { getTrack } from '../../shared/track/track.js';
import { World } from '../game/World.js';
import { createCar } from '../game/entities.js';
import { rankCars } from '../game/systems/race.js';
import { applyChoice } from '../game/systems/progression.js';
import { DemoPool } from '../betting/DemoPool.js';
import { randomLoadout, sanitizeLoadout } from '../../shared/garage/loadout.js';
import { computeStats } from '../../shared/progression/stats.js';
import { encodeRoster, encodeSelf, encodeWorld } from '../net/snapshot.js';
import { BOT_NAMES } from '../game/botNames.js';

const SNAPSHOT_EVERY = TICK_RATE / SNAPSHOT_RATE;
const ROSTER_EVERY = TICK_RATE / ROSTER_RATE;

/**
 * One match room: owns the world, the lobby → countdown → race → results cycle,
 * bot filling, the demo betting market and all broadcasting to its players.
 * It has no Node.js dependencies, so the same class also runs inside a browser tab when a
 * player hosts the match (see client/src/net/SessionTransport.js).
 */
export class Room {
  /** @param options.botFill  seats topped up with bots (0 = humans only) */
  constructor(code, seed = Date.now(), { botFill = BOT_FILL, lobbySeconds = TIMING.lobby, testUpgrades = null } = {}) {
    this.lobbySeconds = lobbySeconds;
    /** Test servers only: upgrades every human car starts the race with (e.g. { rockets: 3 }). */
    this.testUpgrades = testUpgrades;
    this.code = code;
    this.botFill = Math.max(0, Math.min(MAX_CARS, botFill));
    this.rng = createRng(seed);
    this.world = new World(getTrack(), this.rng);
    this.pool = new DemoPool();
    this.players = new Map();
    this.phase = PHASE.LOBBY;
    this.timer = this.lobbySeconds;
    this.tickCount = 0;
    this.nextCarId = 1;
    this.lastResults = null;
    this.enterLobby();
  }

  get humanCount() { return this.players.size; }
  get isFull() { return this.players.size >= MAX_CARS; }
  /** The longest-seated player sets the table stake. */
  get owner() { return this.players.values().next().value || null; }

  // ── Membership ────────────────────────────────────────────────────────────

  join(player) {
    let car = null;
    if (this.phase === PHASE.LOBBY) {
      car = this.spawnCar({ name: player.name, bot: false });
      this.fillBots();
      this.world.resetToGrid();
      this.pool.setSeats(this.world.cars.size);
    } else {
      // Mid-match joiners take over a bot so they can play immediately.
      car = [...this.world.cars.values()].find((c) => c.bot && !c.finished) || null;
      if (car) { car.bot = false; car.name = player.name; car.queue.length = 0; car.ack = 0; car.lastQ = 0; }
      else if (this.world.cars.size < MAX_CARS) {
        car = this.spawnCar({ name: player.name, bot: false });
        const p = this.world.track.pointAt(this.world.track.n - 10, 0);
        Object.assign(car, { x: p.x, z: p.z, h: p.h, y: this.world.track.elev[this.world.track.wrap(this.world.track.n - 10)], vy: 0, ti: this.world.track.n - 10, prevTi: this.world.track.n - 10, progress: -10 });
      }
    }
    if (!car) return false;
    player.carId = car.id;
    this.players.set(player.id, player);
    // Joining a race in progress means buying into its pot.
    if (this.phase === PHASE.COUNTDOWN || this.phase === PHASE.RACE) this.pool.charge(player);
    player.send({ t: S.WELCOME, id: car.id, room: this.code, track: this.world.track.id, bal: player.balance });
    if (this.phase === PHASE.RESULTS && this.lastResults) player.send({ ...this.lastResults, slip: null, bal: player.balance });
    this.broadcastRoster();
    return true;
  }

  leave(player) {
    if (!this.players.delete(player.id)) return;
    const car = this.world.cars.get(player.carId);
    if (car) {
      if (this.phase === PHASE.LOBBY) {
        this.world.removeCar(car.id);
        this.fillBots();
        this.world.resetToGrid();
        this.pool.setSeats(this.world.cars.size);
      } else {
        car.bot = true;
        car.skill = 0.93;
      }
    }
    this.broadcastRoster();
  }

  spawnCar({ name, bot, skill = 1, loadout }) {
    const used = new Set([...this.world.cars.values()].map((c) => c.color));
    let color = 0;
    while (used.has(color) && color < CAR_COLORS.length - 1) color++;
    const car = createCar({ id: this.nextCarId++, name, color, bot, skill, loadout });
    this.world.addCar(car);
    return car;
  }

  fillBots() {
    const cars = () => [...this.world.cars.values()];
    const target = Math.min(MAX_CARS, Math.max(this.botFill, cars().filter((c) => !c.bot).length));
    while (this.world.cars.size > target) {
      const bot = cars().reverse().find((c) => c.bot);
      if (!bot) break;
      this.world.removeCar(bot.id);
    }
    while (this.world.cars.size < target) {
      const taken = new Set(cars().map((c) => c.name));
      const name = BOT_NAMES.find((n) => !taken.has(n)) || 'Bot ' + this.nextCarId;
      this.spawnCar({ name, bot: true, skill: 0.93 + this.rng() * 0.09, loadout: randomLoadout(this.rng) });
    }
  }

  // ── Messages ──────────────────────────────────────────────────────────────

  handle(player, msg) {
    const car = this.world.cars.get(player.carId);
    switch (msg.t) {
      case C.INPUT: {
        if (!car || car.bot || car.queue.length > 60) return;
        const q = msg.q | 0;
        if (q <= car.ack || q <= car.lastQ) return; // stale or duplicated (inputs may be resent)
        car.lastQ = q;
        car.queue.push({ q, th: clamp(Number(msg.th) || 0, -1, 1), st: clamp(Number(msg.st) || 0, -1, 1), f: (msg.f | 0) & 31 });
        break;
      }
      case C.PICK:
        if (car && this.phase === PHASE.RACE) applyChoice(this.world, car, msg.i | 0);
        break;
      case C.LOADOUT:
        // The garage is open until the lights go out.
        if (car && this.phase === PHASE.LOBBY) {
          car.loadout = sanitizeLoadout(msg);
          car.stats = computeStats(car.up, car.loadout);
          car.hp = car.stats.maxHp;
          this.broadcastRoster();
        }
        break;
      case C.BET: {
        // Table stake: one buy-in for everybody, chosen by the room owner in the lobby.
        const error = player !== this.owner ? 'not-owner' : this.phase !== PHASE.LOBBY ? 'closed' : this.pool.setBuyIn(Number(msg.amt));
        if (error) player.send({ t: S.ERROR, code: 'bet-' + error });
        this.broadcastRoster();
        break;
      }
      case C.START:
        if (this.phase === PHASE.LOBBY) this.enterCountdown();
        break;
      case C.PING:
        player.send({ t: S.PONG, c: msg.c });
        break;
    }
  }

  // ── Phases ────────────────────────────────────────────────────────────────

  enterLobby() {
    this.phase = PHASE.LOBBY;
    this.timer = this.lobbySeconds;
    // Keep only cars that still have a human driver; bots are re-rolled for every race.
    for (const car of [...this.world.cars.values()]) {
      const owned = [...this.players.values()].some((p) => p.carId === car.id);
      if (owned) car.bot = false;
      else this.world.removeCar(car.id);
    }
    this.fillBots();
    this.world.resetToGrid();
    this.pool.reset(this.world.cars.size);
  }

  enterCountdown() {
    this.phase = PHASE.COUNTDOWN;
    this.timer = TIMING.countdown;
    this.pool.collect([...this.players.values()], this.world.cars.size);
  }

  enterRace() {
    if (this.testUpgrades) {
      for (const car of this.world.cars.values()) if (!car.bot) { car.up = { ...this.testUpgrades }; car.stats = computeStats(car.up, car.loadout); }
    }
    this.phase = PHASE.RACE;
    this.timer = 0;
    this.world.racing = true;
  }

  enterResults() {
    this.phase = PHASE.RESULTS;
    this.timer = TIMING.results;
    this.world.racing = false;
    const order = rankCars(this.world);
    const winner = order[0];
    const staked = new Set([...this.players.values()].filter((p) => this.pool.staked(p)));
    const winningPlayer = [...this.players.values()].find((p) => p.carId === winner.id) || null;
    const pool = this.pool.settle(winningPlayer);
    this.lastResults = {
      t: S.RESULTS,
      winner: winner.id,
      pool,
      order: order.map((c) => ({
        id: c.id, name: c.name, color: c.color, bot: c.bot, place: c.place,
        time: c.finished ? Math.round(c.finishTime * 100) / 100 : null,
        kills: c.kills, deaths: c.deaths, lvl: c.level, dmg: Math.round(c.damage),
      })),
    };
    for (const player of this.players.values()) {
      const won = player === winningPlayer && staked.has(player);
      const slip = staked.has(player) ? { stake: pool.buyIn, won, net: won ? pool.prize - pool.buyIn : -pool.buyIn } : null;
      player.send({ ...this.lastResults, slip, bal: player.balance });
    }
  }

  raceIsOver() {
    const w = this.world;
    if (w.time > TIMING.raceLimit) return true;
    if (w.firstFinishAt && w.time - w.firstFinishAt > TIMING.afterFirstFinish) return true;
    const humans = [...w.cars.values()].filter((c) => !c.bot);
    if (humans.length && humans.every((c) => c.finished)) return w.time - w.firstFinishAt > 3;
    return [...w.cars.values()].every((c) => c.finished);
  }

  // ── Simulation loop ───────────────────────────────────────────────────────

  tick() {
    this.tickCount++;
    this.world.tick(DT);

    switch (this.phase) {
      case PHASE.LOBBY:
        if (this.humanCount > 0) this.timer -= DT;
        if (this.timer <= 0) this.enterCountdown();
        break;
      case PHASE.COUNTDOWN:
        this.timer -= DT;
        if (this.timer <= 0) this.enterRace();
        break;
      case PHASE.RACE:
        this.timer = this.world.time;
        if (this.raceIsOver()) this.enterResults();
        break;
      case PHASE.RESULTS:
        this.timer -= DT;
        if (this.timer <= 0) { this.enterLobby(); this.broadcastRoster(); }
        break;
    }

    if (this.tickCount % SNAPSHOT_EVERY === 0) this.broadcastSnapshot();
    if (this.tickCount % ROSTER_EVERY === 0) this.broadcastRoster();
  }

  broadcastSnapshot() {
    const shared = encodeWorld(this);
    shared.e = this.world.drainEvents();
    for (const player of this.players.values()) {
      shared.me = encodeSelf(this, player);
      player.send(shared);
    }
  }

  broadcastRoster() {
    const roster = JSON.stringify(encodeRoster(this));
    for (const player of this.players.values()) player.sendRaw(roster);
  }
}
