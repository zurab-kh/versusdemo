/**
 * End-to-end check of the hosted (serverless) build in dist/hosted:
 *   1. solo: with no real-time channel the page hosts its own match against bots;
 *   2. multiplayer: with a channel (test double) the first tab hosts and the second joins as a
 *      guest, bets, races and both agree on positions; when the host closes, the guest is told.
 * Run: npm run build:hosted && node tests/e2e/hosted.e2e.mjs
 */
import http from 'node:http';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHandler } from '../../server/http/staticServer.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(root, 'tests/artifacts');
const PORT = 8096, URL = `http://localhost:${PORT}/?quality=low`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir(out, { recursive: true });
const server = http.createServer(createStaticHandler([['/', path.join(root, 'dist/hosted')]])).listen(PORT);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];

async function open(context, name) {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#callsign', { timeout: 180000 }); // assets loaded, menu ready
  await page.fill('#callsign', name);
  await page.click('[data-act="play"]');
  await page.waitForFunction(() => window.__wreckline && window.__wreckline.state.connected && window.__wreckline.state.roster.size > 0, null, { timeout: 20000 });
  return page;
}
const stateOf = (page) => page.evaluate(() => {
  const g = window.__wreckline, s = g.state, me = s.cars.get(s.myId);
  return {
    mode: g.conn.mode, myId: s.myId, phase: s.phase, humans: [...s.roster.values()].filter((c) => !c.bot).map((c) => c.name).sort(),
    cars: Object.fromEntries([...s.cars.values()].map((c) => [c.id, { x: c.x, z: c.z }])),
    me: me && { x: me.x, z: me.z }, staked: s.me.staked, pool: s.pool, bal: s.me.balance, predicting: g.prediction.active, pending: g.prediction.pending.length,
    net: window.__fakeRoomStats || null, menuHidden: document.querySelector('#menu').hidden,
  };
});
const startRace = async (page) => {
  await page.locator('[data-act="start"]').dispatchEvent('pointerdown');
  await page.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 90000 });
};

try {
  // 1. Solo — no window.claude at all.
  const solo = await open(await browser.newContext({ viewport: { width: 800, height: 450 } }), 'Solo');
  let s = await stateOf(solo);
  assert.equal(s.mode, 'host'); assert.deepEqual(s.humans, ['Solo']);
  await startRace(solo);
  const soloStart = await stateOf(solo);
  await solo.keyboard.down('KeyW');
  await sleep(5000);
  s = await stateOf(solo);
  const soloMoved = Math.hypot(s.me.x - soloStart.me.x, s.me.z - soloStart.me.z);
  assert.ok(s.predicting && soloMoved > 12, `solo car drives (moved ${soloMoved.toFixed(1)})`);
  await solo.screenshot({ path: path.join(out, 'hosted-solo.png') });
  console.log(`✓ solo: page hosts its own match, car moved ${soloMoved.toFixed(0)}u`);
  await solo.context().close();

  // 2. Host + guest over the (fake) real-time channel.
  const context = await browser.newContext({ viewport: { width: 800, height: 450 } });
  await context.addInitScript({ path: path.join(here, 'fakeRoom.js') });
  const host = await open(context, 'Hosty');
  const guest = await open(context, 'Guesty');
  await guest.waitForFunction(() => [...window.__wreckline.state.roster.values()].filter((c) => !c.bot).length === 2, null, { timeout: 10000 });
  let sh = await stateOf(host), sg = await stateOf(guest);
  assert.equal(sh.mode, 'host'); assert.equal(sg.mode, 'guest');
  assert.deepEqual(sh.humans, ['Guesty', 'Hosty']); assert.deepEqual(sg.humans, ['Guesty', 'Hosty']);
  assert.notEqual(sh.myId, sg.myId);
  console.log('✓ first tab hosts, second joins as guest; both see', sg.humans.join(' + '));

  await host.locator('[data-buyin="50"]').dispatchEvent('pointerdown');
  await guest.waitForFunction(() => window.__wreckline.state.pool.buyIn === 50, null, { timeout: 10000 });
  sg = await stateOf(guest);
  assert.equal(sg.pool.pot, 300); assert.equal(sg.pool.prize, 270);
  console.log(`✓ host set the table buy-in and the guest sees it: pot ${sg.pool.pot}, prize ${sg.pool.prize}`);

  await startRace(host);
  await guest.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 90000 });
  await guest.waitForFunction(() => window.__wreckline.state.me.staked, null, { timeout: 10000 });
  const g0 = await stateOf(guest);
  assert.equal(g0.bal, 950, 'guest paid the same buy-in as everyone');
  console.log('✓ guest buy-in collected by the host: balance', g0.bal);
  await guest.keyboard.down('KeyW'); await host.keyboard.down('KeyW');
  await sleep(6000);
  sh = await stateOf(host); sg = await stateOf(guest);
  const guestMoved = Math.hypot(sg.me.x - g0.me.x, sg.me.z - g0.me.z);
  assert.ok(sg.predicting && guestMoved > 8, `guest car drives with prediction (moved ${guestMoved.toFixed(1)}, pending ${sg.pending})`);
  const gapGuestOnHost = Math.hypot(sh.cars[sg.myId].x - sg.me.x, sh.cars[sg.myId].z - sg.me.z);
  const gapHostOnGuest = Math.hypot(sg.cars[sh.myId].x - sh.me.x, sg.cars[sh.myId].z - sh.me.z);
  assert.ok(gapGuestOnHost < 30 && gapHostOnGuest < 30, `positions agree (${gapGuestOnHost.toFixed(1)} / ${gapHostOnGuest.toFixed(1)})`);
  assert.ok(sh.net.maxBytes <= 4096, 'messages fit the channel limit');
  console.log(`✓ race over the channel: guest moved ${guestMoved.toFixed(0)}u, gaps ${gapGuestOnHost.toFixed(1)}u / ${gapHostOnGuest.toFixed(1)}u, pending ${sg.pending}, largest message ${sh.net.maxBytes} B, host sent ${sh.net.emits}, guest sent ${sg.net.emits}`);
  await guest.screenshot({ path: path.join(out, 'hosted-guest.png') });

  // The test double announces departure on pagehide; fire it explicitly, since closing a
  // headless page does not always deliver that event.
  await host.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await host.close();
  await guest.waitForFunction(() => !window.__wreckline.state.connected && !document.querySelector('#menu').hidden, null, { timeout: 40000 });
  console.log('✓ guest is returned to the menu when the host leaves');

  assert.deepEqual(errors, [], 'no console errors');
  console.log('✓ no console errors\nHOSTED E2E PASSED');
} catch (error) {
  console.error('HOSTED E2E FAILED:', error.message);
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
