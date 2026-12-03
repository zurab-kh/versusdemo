import { CAR_FLAG } from '../../shared/constants.js';
import { S } from '../../shared/protocol.js';
import { round2 } from '../../shared/math.js';
import { xpToNext } from '../../shared/progression/xp.js';
import { crateKind } from '../game/systems/pickups.js';
import { activeGun } from '../../shared/garage/loadout.js';

/** Fast-changing world state shared by every client in the room (built once per send). */
export function encodeWorld(room) {
  const { world } = room;
  const cars = [];
  for (const c of world.cars.values()) {
    const flags = (c.alive ? CAR_FLAG.ALIVE : 0) | (c.protect > 0 ? CAR_FLAG.PROTECTED : 0)
      | (c.boosting ? CAR_FLAG.NITRO : 0) | (c.finished ? CAR_FLAG.FINISHED : 0) | (c.firing ? CAR_FLAG.FIRING : 0)
      | (c.charging ? CAR_FLAG.CHARGING : 0) | (activeGun(c) === 'rail' ? CAR_FLAG.LASER : 0);
    cars.push([c.id, round2(c.x), round2(c.z), round2(c.h), round2(c.vx), round2(c.vz),
      Math.ceil(c.hp), Math.ceil(c.shield), flags, Math.round(c.input.st * 10), round2(c.y)]);
  }
  let pads = 0;
  // Two bits of crate kind per pad, packed beside the availability mask.
  let kinds = 0;
  world.pickups.forEach((p, i) => { if (p.timer <= 0) pads |= 1 << i; kinds += crateKind(p, i) * 4 ** i; });
  return {
    t: S.SNAPSHOT,
    k: room.tickCount,
    ph: room.phase,
    tm: Math.round(room.timer * 10) / 10,
    rt: round2(world.time),
    c: cars,
    r: world.rockets.map((r) => [r.id, round2(r.x), round2(r.z), round2(r.h), r.target, r.owner, round2(r.y), round2(r.pitch)]),
    m: world.mines.map((m) => [m.id, round2(m.x), round2(m.z), m.arm <= 0 ? 1 : 0, m.owner]),
    p: pads,
    pk: kinds,
  };
}

/** Private per-driver state: exact physics body for reconciliation, progression and wallet. */
export function encodeSelf(room, player) {
  const car = room.world.cars.get(player.carId);
  const bet = room.pool.staked(player);
  if (!car) return { id: 0, bal: player.balance, bet };
  return {
    id: car.id,
    ack: car.ack,
    s: [car.x, car.z, car.h, car.vx, car.vz, car.nitro, car.ti, car.pad, car.drift, car.y, car.vy, car.nitroLock],
    bf: activeGun(car), bt: round2(Math.max(0, car.buff.time)), st: car.streak,
    lk: [car.lock.id, round2(car.lock.progress)], lb: [car.lockedBy.id, round2(car.lockedBy.progress)], ht: round2(car.heat), oh: car.overheat > 0 ? 1 : 0, cg: round2(car.charge),
    xp: Math.floor(car.xp), need: xpToNext(car.level), lvl: car.level,
    ch: car.choices, pend: car.pending, up: car.up,
    cdr: round2(car.cd.rocket), cdm: round2(car.cd.mine),
    bal: player.balance, bet,
  };
}

/** Slow-changing data: who is in the room, standings, loadouts and the betting market. */
export function encodeRoster(room) {
  const cars = [];
  for (const c of room.world.cars.values()) {
    cars.push({
      id: c.id, name: c.name, color: c.color, bot: c.bot,
      lvl: c.level, kills: c.kills, deaths: c.deaths,
      lap: Math.max(0, c.lapsDone), place: c.place,
      maxHp: c.stats.maxHp, shieldMax: c.stats.shieldMax,
      up: c.up, fin: c.finished, ft: round2(c.finishTime),
      ch: c.loadout.ch, gun: activeGun(c), tu: c.loadout.tu, pr: Math.round(c.progress),
    });
  }
  return { t: S.ROSTER, cars, pool: room.pool.view(), humans: room.players.size, owner: room.owner ? room.owner.carId : 0 };
}
