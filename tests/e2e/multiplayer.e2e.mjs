/**
 * End-to-end multiplayer check: two real browser clients join the same room, bet, race and
 * must agree on each other's positions. Screenshots land in tests/artifacts/.
 * Run: node tests/e2e/multiplayer.e2e.mjs   (requires Playwright + Chromium)
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Resolved through require so a globally installed Playwright works too.
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'tests/artifacts');
const PORT = 8099, URL = `http://localhost:${PORT}/?room=e2e&quality=low`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir(out, { recursive: true });
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), LOBBY_SECONDS: '900' }, stdio: 'inherit' });
await sleep(800);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];

async function client(name) {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 }, deviceScaleFactor: Number(process.env.DSF || 1) });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#callsign', { timeout: 180000 }); // assets loaded, menu ready
  await page.fill('#callsign', name);
  return page;
}
/** Loading is slow under software rendering, so every page is opened before anyone joins: the lobby clock only starts with the first driver. */
async function enter(page) {
  await page.click('[data-act="play"]');
  await page.waitForFunction(() => window.__wreckline && window.__wreckline.state.connected && window.__wreckline.state.roster.size > 0, null, { timeout: 40000 });
  return page;
}
const read = (page, fn) => page.evaluate(fn);
const stateOf = (page) => read(page, () => {
  const g = window.__wreckline, s = g.state, me = s.cars.get(s.myId);
  return {
    myId: s.myId, phase: s.phase, humans: [...s.roster.values()].filter((c) => !c.bot).map((c) => c.name),
    cars: Object.fromEntries([...s.cars.values()].map((c) => [c.id, { x: c.x, z: c.z }])),
    me: me && { x: me.x, z: me.z, hp: me.hp }, lvl: s.me.lvl, bal: s.me.balance, staked: s.me.staked, pool: s.pool,
    predicting: g.prediction.active, pending: g.prediction.pending.length, ping: g.conn.ping, fps: Math.round(1 / Math.max(0.001, g.frameDt || 1)),
  };
});

try {
  // All three pages load first; Charlie waits at the menu and joins once the race is running.
  const a = await client('Alpha'), b = await client('Bravo'), late = await client('Charlie');
  await enter(a); await enter(b);
  await a.waitForFunction(() => [...window.__wreckline.state.roster.values()].filter((c) => !c.bot).length === 2, null, { timeout: 30000 });
  await b.waitForFunction(() => [...window.__wreckline.state.roster.values()].filter((c) => !c.bot).length === 2, null, { timeout: 30000 });
  let sa = await stateOf(a), sb = await stateOf(b);
  assert.deepEqual(sa.humans.sort(), ['Alpha', 'Bravo'], 'both drivers visible to A');
  assert.deepEqual(sb.humans.sort(), ['Alpha', 'Bravo'], 'both drivers visible to B');
  assert.notEqual(sa.myId, sb.myId);
  console.log('✓ two clients share one room:', sa.humans.join(' + '));

  // Prize pool: the room owner (first in) sets one buy-in for the whole table.
  await b.locator('[data-buyin="500"]').dispatchEvent('pointerdown', {}, { force: true }).catch(() => {});
  await a.locator('[data-buyin="250"]').dispatchEvent('pointerdown');
  await b.waitForFunction(() => window.__wreckline.state.pool.buyIn === 250, null, { timeout: 15000 });
  sb = await stateOf(b);
  assert.equal(sb.pool.pot, 250 * 6); assert.equal(sb.pool.prize, 250 * 6 * 0.9);
  assert.equal(sb.bal, 1000, 'nothing charged before the countdown');
  console.log(`✓ owner set the table buy-in: pot ${sb.pool.pot}, rake ${sb.pool.rakeAmount}, prize ${sb.pool.prize}`);
  await a.screenshot({ path: path.join(out, '01-lobby.png') });

  await a.locator('[data-act="start"]').dispatchEvent('pointerdown');
  await a.waitForFunction(() => window.__wreckline.state.phase === 'countdown', null, { timeout: 30000 });
  await sleep(1500);
  await a.screenshot({ path: path.join(out, '02-countdown.png') });
  await a.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 45000 });
  await b.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 45000 });
  const start = await stateOf(a);
  const stakedB = await stateOf(b);
  assert.ok(start.staked && stakedB.staked, 'both drivers are in the pot');
  assert.equal(start.bal, 750); assert.equal(stakedB.bal, 750);
  console.log('✓ equal buy-in collected from every player at the start: balances', start.bal, stakedB.bal);

  for (const page of [a, b]) { await page.keyboard.down('KeyW'); await page.keyboard.down('Space'); }
  await sleep(2500);
  await a.keyboard.down('KeyD'); await sleep(350); await a.keyboard.up('KeyD');
  await a.screenshot({ path: path.join(out, '03-race.png') });
  await sleep(3500);

  sa = await stateOf(a); sb = await stateOf(b);
  const moved = Math.hypot(sa.me.x - start.me.x, sa.me.z - start.me.z);
  assert.ok(moved > 20, `A drove away from the grid (moved ${moved.toFixed(1)})`);
  assert.ok(sa.predicting && sa.pending < 30, `prediction healthy (pending ${sa.pending})`);
  // B sees A's car roughly where A sees itself (interpolation delay + latency allowed).
  const seenByB = sb.cars[sa.myId];
  const gap = Math.hypot(seenByB.x - sa.me.x, seenByB.z - sa.me.z);
  assert.ok(gap < 25, `clients agree on A's position (gap ${gap.toFixed(1)})`);
  console.log(`✓ race is live: A moved ${moved.toFixed(0)}u, cross-client gap ${gap.toFixed(1)}u, pending inputs ${sa.pending}, ping ${sa.ping}ms, headless fps ~${sa.fps}`);
  await b.screenshot({ path: path.join(out, '04-race-other-client.png') });

  // Mid-race join takes over a bot.
  const c = await enter(late);
  await c.waitForFunction(() => window.__wreckline.state.phase === 'race' && [...window.__wreckline.state.roster.values()].filter((x) => !x.bot).length === 3, null, { timeout: 30000 });
  const sc = await stateOf(c);
  assert.equal(sc.phase, 'race'); assert.equal(sc.humans.length, 3);
  await c.waitForFunction(() => window.__wreckline.state.me.staked, null, { timeout: 30000 });
  assert.equal((await stateOf(c)).bal, 750, 'late joiner buys into the pot');
  console.log('✓ late joiner took over a bot mid-race and paid the buy-in');

  assert.deepEqual(errors, [], 'no console errors');
  console.log('✓ no console errors\nE2E PASSED');
} catch (error) {
  console.error('E2E FAILED:', error.message); console.error('page errors:', errors.slice(0, 6));
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
