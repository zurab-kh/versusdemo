import test from 'node:test';
import assert from 'node:assert/strict';
import { DT, LAPS, PHASE } from '../../shared/constants.js';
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
