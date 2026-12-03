import test from 'node:test';
import assert from 'node:assert/strict';
import { DT, LAPS, PHASE, TIMING } from '../../shared/constants.js';
import { getTrack } from '../../shared/track/track.js';
import { createCarBody, stepCar } from '../../shared/physics/car.js';
import { computeStats } from '../../shared/progression/stats.js';
import { rollChoices } from '../../shared/progression/upgrades.js';
import { createRng } from '../../shared/math.js';
import { Room } from '../../server/rooms/Room.js';

test('track is a closed, evenly sampled loop', () => {
  const track = getTrack();
  assert.ok(track.n > 400);
  for (let i = 0; i < track.n; i++) {
    const j = (i + 1) % track.n;
    const d = Math.hypot(track.px[j] - track.px[i], track.pz[j] - track.pz[i]);
    assert.ok(Math.abs(d - track.spacing) < 0.6, `gap ${d} at ${i}`);
    assert.ok(track.hw[i] >= 10 && track.hw[i] <= 17, `width ${track.hw[i]} at ${i}`);
  }
});

test('car physics is deterministic and stays inside the barriers', () => {
  const track = getTrack(), stats = computeStats({});
  const run = () => {
    const body = createCarBody();
    Object.assign(body, track.pointAt(0, 0), { ti: 0 });
    for (let i = 0; i < 1200; i++) stepCar(body, { th: 1, st: Math.sin(i / 40), f: 0 }, stats, DT, track);
    return body;
  };
  const a = run(), b = run();
  assert.deepEqual([a.x, a.z, a.h], [b.x, b.z, b.h]);
  const near = track.nearest(a.x, a.z, -1, {});
  assert.ok(Math.abs(near.lateral) <= track.hw[near.index]);
});

test('upgrade rolls are distinct and respect max tiers', () => {
  const rng = createRng(7);
  const picks = rollChoices({ plating: 4, turbo: 4 }, rng);
  assert.equal(new Set(picks).size, 3);
  assert.ok(!picks.includes('plating') && !picks.includes('turbo'));
});

test('a full race runs to results with kills, levels and a settled prize pool', () => {
  const room = new Room('test', 1234);
  const sent = [];
  const player = { id: 1, name: 'Tester', balance: 1000, carId: 0, send: (m) => sent.push(m), sendRaw: () => {} };
  assert.ok(room.join(player));
  const mine = room.world.cars.get(player.carId);
  mine.bot = true; mine.skill = 0.95; // let the AI drive the tester's car
  // Table stake: the owner raises the buy-in; everyone pays it when the countdown starts.
  room.handle(player, { t: 'bet', amt: 250 });
  assert.equal(room.pool.buyIn, 250);
  assert.equal(player.balance, 1000, 'nothing is charged while the table is open');

  room.enterCountdown();
  assert.equal(player.balance, 750, 'buy-in collected at the countdown');
  assert.equal(room.pool.view().pot, 250 * room.world.cars.size);
  let guard = 60 * 400;
  while (room.phase !== PHASE.RESULTS && guard-- > 0) room.tick();
  assert.equal(room.phase, PHASE.RESULTS, 'race should finish');

  const cars = [...room.world.cars.values()];
  const winner = cars.find((c) => c.place === 1);
  assert.ok(winner.finished && winner.lapsDone >= LAPS);
  assert.ok(cars.some((c) => c.level > 1), 'someone levelled up');
  assert.ok(cars.reduce((n, c) => n + c.damage, 0) > 0, 'damage was dealt');
  for (const c of cars) assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z));

  const results = sent.find((m) => m.t === 'results');
  assert.equal(results.winner, winner.id);
  const pot = 250 * cars.length, prize = pot - Math.round(pot * 0.1);
  assert.deepEqual(results.pool, { pot, rake: pot - prize, prize, buyIn: 250 });
  assert.equal(results.slip.won, winner.id === mine.id);
  assert.equal(results.slip.net, results.slip.won ? prize - 250 : -250);
  assert.equal(player.balance, 750 + (results.slip.won ? prize : 0), 'winner takes the pot minus the rake');
  console.log(`   winner ${winner.name} in ${winner.finishTime.toFixed(1)}s; kills ${cars.map((c) => c.kills).join('/')}; levels ${cars.map((c) => c.level).join('/')}`);
});

test('garage loadouts are sanitised and change the car', async () => {
  const { sanitizeLoadout, TUNE_POINTS, GUN_IDS, CHASSIS_IDS } = await import('../../shared/garage/loadout.js');
  const cheat = sanitizeLoadout({ ch: 'tank', gun: 'nuke', tu: [9, 9, 9, 9] });
  assert.equal(cheat.ch, 'brawler'); assert.equal(cheat.gun, 'vulcan');
  assert.ok(cheat.tu.reduce((a, b) => a + b, 0) <= TUNE_POINTS, 'tuning budget enforced');
  const fast = computeStats({}, { ch: 'interceptor', gun: 'vulcan', tu: [3, 0, 1, 0] });
  const heavy = computeStats({}, { ch: 'juggernaut', gun: 'scatter', tu: [0, 3, 0, 1] });
  assert.ok(fast.maxSpeed > heavy.maxSpeed && heavy.maxHp > fast.maxHp);
  assert.equal(sanitizeLoadout({ ch: 'brawler', gun: 'rail', tu: [1, 1, 1, 1] }).gun, 'vulcan', 'the garage cannot hand out pick-up guns');
  assert.equal(computeStats({}).rocketTier, 0, 'no rockets until the upgrade');

  // The server applies a loadout sent from the lobby and ignores it once the race is on.
  const room = new Room('garage', 99);
  const player = { id: 1, name: 'Tuner', balance: 1000, carId: 0, send: () => {}, sendRaw: () => {} };
  room.join(player);
  room.handle(player, { t: 'load', ch: 'juggernaut', gun: 'cannon', tu: [0, 3, 1, 0] });
  const car = room.world.cars.get(player.carId);
  assert.equal(car.loadout.ch, 'juggernaut'); assert.equal(car.stats.gun, 'vulcan'); assert.equal(car.hp, car.stats.maxHp);
  room.enterCountdown(); room.enterRace();
  room.handle(player, { t: 'load', ch: 'interceptor', gun: 'rail', tu: [3, 0, 1, 0] });
  assert.equal(car.loadout.ch, 'juggernaut', 'garage is closed during the race');
  for (const bot of room.world.cars.values()) { assert.ok(GUN_IDS.includes(bot.loadout.gun)); assert.ok(CHASSIS_IDS.includes(bot.loadout.ch)); }
});

test('every gun deals damage and a held drift pays out a boost', async () => {
  const { GUN_IDS } = await import('../../shared/garage/loadout.js');
  for (const gun of GUN_IDS) {
    const room = new Room('guns-' + gun, 5, { botFill: 2 });
    const player = { id: 1, name: 'Gunner', balance: 1000, carId: 0, send: () => {}, sendRaw: () => {} };
    room.join(player);
    room.handle(player, { t: 'load', ch: 'brawler', gun, tu: [1, 1, 1, 1] });
    room.enterCountdown(); room.enterRace();
    const [shooter, target] = [...room.world.cars.values()];
    shooter.bot = true; target.protect = 0;
    // Pick-up guns are temporary: hand this one over as a weapon crate would.
    if (gun !== 'vulcan') shooter.buff = { gun, time: 99 };
    const weapons = (await import('../../server/game/systems/weapons.js')).weaponSystem;
    // Weapons are cold at the start of a race: nothing fires before TIMING.weaponsHot.
    for (let i = 0; i < 60; i++) {
      Object.assign(target, { x: shooter.x + Math.cos(shooter.h) * 20, z: shooter.z + Math.sin(shooter.h) * 20, protect: 0 });
      shooter.input = { th: 0, st: 0, f: 1 }; room.world.time += DT; weapons(room.world, DT);
    }
    assert.equal(shooter.damage, 0, `${gun} fired during the quiet start`);
    room.world.time = TIMING.weaponsHot;
    // Park the target 20 m dead ahead and hold the trigger for three seconds.
    for (let i = 0; i < 180; i++) {
      Object.assign(target, { x: shooter.x + Math.cos(shooter.h) * 20, z: shooter.z + Math.sin(shooter.h) * 20, vx: 0, vz: 0, protect: 0 });
      shooter.input = { th: 0, st: 0, f: 1 }; shooter.protect = 0;
      room.world.time += DT;
      (await import('../../server/game/systems/weapons.js')).weaponSystem(room.world, DT);
    }
    assert.ok(shooter.damage > 20, `${gun} dealt ${shooter.damage}`);
  }

  const track = getTrack(), stats = computeStats({});
  const body = createCarBody();
  Object.assign(body, track.pointAt(0, 0), { ti: 0, vx: 0, vz: 0 });
  const h = track.pointAt(0, 0).h;
  body.vx = Math.cos(h) * 40; body.vz = Math.sin(h) * 40;
  let kicked = 0;
  for (let i = 0; i < 45; i++) stepCar(body, { th: 1, st: 0.7, f: 4 }, stats, DT, track);
  assert.ok(body.drift > 0.3, 'drift charge builds on the handbrake: ' + body.drift);
  stepCar(body, { th: 1, st: 0, f: 0 }, stats, DT, track);
  kicked = body.driftKick;
  assert.ok(kicked > 0.3 && body.pad > 0.4 && body.drift === 0, 'releasing the slide fires the boost');
});

test('a car that hits a ramp at speed flies and lands again', () => {
  const track = getTrack(), stats = computeStats({});
  assert.ok(track.jumps.length >= 3, 'the circuit has jump ramps');
  const lip = track.jumps[0], start = track.pointAt(lip - 40, 0);
  const body = createCarBody();
  Object.assign(body, start, { ti: track.wrap(lip - 40) });
  body.vx = Math.cos(start.h) * 45; body.vz = Math.sin(start.h) * 45;
  body.y = track.heightAt(body.x, body.z);
  let peak = 0, airborne = 0, landedAt = -1;
  for (let i = 0; i < 240; i++) {
    stepCar(body, { th: 1, st: 0, f: 0 }, stats, DT, track);
    // Height above the road under the car: the circuit has hills now.
    const up = body.y - track.heightAt(body.x, body.z);
    peak = Math.max(peak, up);
    if (up > 0.05) airborne++;
    else if (airborne && landedAt < 0) landedAt = i;
  }
  assert.ok(peak > 2 && peak < 8, 'peak height ' + peak);
  assert.ok(airborne > 30 && airborne < 90, 'air time in ticks ' + airborne);
  assert.ok(landedAt > 0, 'back on the ground');
  const near = track.nearest(body.x, body.z, -1, {});
  assert.ok(Math.abs(near.lateral) <= track.hw[near.index], 'still inside the barriers');
});

test('a weapon crate lends a gun for a while, then the Vulcan is back', async () => {
  const { activeGun, BUFF_TIME } = await import('../../shared/garage/loadout.js');
  const { pickupSystem, crateKind } = await import('../../server/game/systems/pickups.js');
  const { weaponSystem } = await import('../../server/game/systems/weapons.js');
  const room = new Room('crate', 3, { botFill: 0 });
  const player = { id: 1, name: 'Looter', balance: 1000, carId: 0, send: () => {}, sendRaw: () => {} };
  room.join(player);
  room.enterCountdown(); room.enterRace();
  const car = room.world.cars.get(player.carId);
  assert.equal(activeGun(car), 'vulcan', 'every car starts with the Vulcan');
  assert.equal(car.stats.rocketTier, 0, 'and without rockets');
  const index = room.world.pickups.findIndex((pad, i) => crateKind(pad, i) === 2);
  const pad = room.world.pickups[index];
  Object.assign(car, { x: pad.x, z: pad.z });
  pickupSystem(room.world, DT);
  const gun = activeGun(car);
  assert.notEqual(gun, 'vulcan', 'the crate hands over a pick-up gun');
  for (let t = 0; t < BUFF_TIME[gun] + 0.2; t += DT) { room.world.time += DT; weaponSystem(room.world, DT); }
  assert.equal(activeGun(car), 'vulcan', 'and takes it back when the time is up');
});

test('a rocket climbs out of the roof pod, then dives onto its target', async () => {
  const { weaponSystem } = await import('../../server/game/systems/weapons.js');
  const { projectileSystem } = await import('../../server/game/systems/projectiles.js');
  const room = new Room('rocket', 11, { botFill: 2 });
  const player = { id: 1, name: 'Gunner', balance: 1000, carId: 0, send: () => {}, sendRaw: () => {} };
  room.join(player);
  room.enterCountdown(); room.enterRace();
  room.world.time = TIMING.weaponsHot;
  const [shooter, target] = [...room.world.cars.values()];
  shooter.up = { rockets: 1 }; shooter.stats = computeStats(shooter.up, shooter.loadout);
  const p = room.world.track.pointAt(shooter.ti + 25, 0);
  Object.assign(target, { x: p.x, z: p.z, vx: 0, vz: 0, protect: 0 });
  Object.assign(shooter, { vx: 0, vz: 0, h: Math.atan2(p.z - shooter.z, p.x - shooter.x), protect: 0 });
  const hp = target.hp;
  // Hold the target in the sights until the pod reports a full lock, the victim being told.
  shooter.input = { th: 0, st: 0, f: 0 };
  let ticks = 0;
  while (shooter.lock.progress < 1 && ticks++ < 120) { Object.assign(target, { vx: 0, vz: 0 }); weaponSystem(room.world, DT); }
  assert.equal(shooter.lock.id, target.id, 'the pod locks onto the car in its sights');
  assert.ok(ticks * DT > 0.5 && ticks * DT < 0.9, 'lock-on takes a beat: ' + (ticks * DT).toFixed(2) + ' s');
  assert.equal(target.lockedBy.id, shooter.id, 'the victim knows who has locked them');
  shooter.input = { th: 0, st: 0, f: 8 };
  weaponSystem(room.world, DT);
  shooter.input = { th: 0, st: 0, f: 0 };
  assert.equal(room.world.rockets.length, 1, 'one rocket launched');
  assert.equal(room.world.rockets[0].target, target.id, 'and it is guided');
  assert.equal(shooter.lock.progress, 0, 'the pod re-acquires after a launch');
  let peak = 0;
  for (let i = 0; i < 240 && room.world.rockets.length; i++) {
    peak = Math.max(peak, room.world.rockets[0].y);
    Object.assign(target, { vx: 0, vz: 0 });
    projectileSystem(room.world, DT);
  }
  assert.ok(peak > 3, 'it climbs first (peak ' + peak.toFixed(1) + ' m)');
  assert.ok(target.hp < hp, 'and then hits the target');
});

test('the highland circuit has hills, and its crests throw a fast car into the air', () => {
  const track = getTrack(), stats = computeStats({});
  assert.equal(track.kind, 'nature');
  assert.ok(Math.max(...track.elev) - Math.min(...track.elev) > 20, 'real elevation change');
  const body = createCarBody();
  Object.assign(body, track.pointAt(0, 0), { ti: 0, y: track.elev[0] });
  let flights = 0, inAir = false;
  for (let i = 0; i < 60 * 120; i++) {
    const speed = Math.hypot(body.vx, body.vz), ahead = track.pointAt(body.ti + 6 + Math.floor(speed * 0.3));
    let diff = Math.atan2(ahead.z - body.z, ahead.x - body.x) - body.h; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    stepCar(body, { th: 1, st: Math.max(-1, Math.min(1, diff * 2.4)), f: 0 }, stats, DT, track);
    const up = body.y - track.heightAt(body.x, body.z);
    assert.ok(up > -0.05, 'never below the road');
    if (up > 0.3 && !inAir) { inAir = true; flights++; } else if (up < 0.05) inAir = false;
    if (i > 600 && body.ti < 5) break;
  }
  assert.ok(flights >= 5, 'jumps and crests along the lap: ' + flights);
});
