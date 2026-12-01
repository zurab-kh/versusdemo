/**
 * End-to-end check of the peer-to-peer build (dist/p2p): two separate browser profiles open the
 * same room link with bots turned off. The first becomes the host, the second connects to it over
 * a real WebRTC data channel (signalled through a local PeerJS server), and they race each other.
 * Run: npm run build:p2p && node tests/e2e/p2p.e2e.mjs
 */
import http from 'node:http';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHandler } from '../../server/http/staticServer.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { PeerServer } = require('peer');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'tests/artifacts');
const PORT = 8092, PEER_PORT = 9092;
const URL = `http://localhost:${PORT}/?room=duel&bots=0&quality=low&peerHost=localhost&peerPort=${PEER_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir(out, { recursive: true });
const signalling = PeerServer({ port: PEER_PORT, path: '/', host: '127.0.0.1' });
const server = http.createServer(createStaticHandler([['/', path.join(root, 'dist/p2p')]])).listen(PORT);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];

async function open(name) {
  const context = await browser.newContext({ viewport: { width: 800, height: 450 } }); // separate profile per player
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || /peer|channel|host/i.test(m.text())) console.log(`[${name}] ${m.type()}: ${m.text().slice(0, 200)}`); });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#callsign', { timeout: 180000 });
  await page.fill('#callsign', name);
  return page;
}
/** Pages load first (slow under software rendering); joining happens once both are ready. */
async function enter(page) {
  await page.click('[data-act="play"]', { timeout: 120000 });
  await page.waitForFunction(() => window.__wreckline && window.__wreckline.state.connected && window.__wreckline.state.roster.size > 0, null, { timeout: 120000 });
  return page;
}
const stateOf = (page) => page.evaluate(() => {
  const g = window.__wreckline, s = g.state, me = s.cars.get(s.myId);
  return {
    mode: g.conn.mode, myId: s.myId, phase: s.phase,
    drivers: [...s.roster.values()].map((c) => c.name + (c.bot ? ':bot' : '')).sort(),
    cars: Object.fromEntries([...s.cars.values()].map((c) => [c.id, { x: c.x, z: c.z }])),
    me: me && { x: me.x, z: me.z }, pool: s.pool, bal: s.me.balance, predicting: g.prediction.active,
  };
});

try {
  const host = await open('Anna'), guest = await open('Boris');
  await enter(host); await enter(guest);
  await guest.waitForFunction(() => window.__wreckline.state.roster.size === 2, null, { timeout: 60000 });
  let sh = await stateOf(host), sg = await stateOf(guest);
  assert.equal(sh.mode, 'host'); assert.equal(sg.mode, 'guest');
  assert.deepEqual(sh.drivers, ['Anna', 'Boris']); assert.deepEqual(sg.drivers, ['Anna', 'Boris']);
  console.log('✓ two browsers connected directly, humans only:', sg.drivers.join(' vs '));
  assert.equal(sg.pool.pot, 200); assert.equal(sg.pool.prize, 180);
  console.log(`✓ pot is just the two players: ${sg.pool.pot}, prize ${sg.pool.prize}`);

  await host.locator('[data-act="start"]').dispatchEvent('pointerdown');
  for (const page of [host, guest]) await page.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 90000 });
  const g0 = await stateOf(guest), h0 = await stateOf(host);
  await host.keyboard.down('KeyW'); await guest.keyboard.down('KeyW');
  await sleep(6000);
  sh = await stateOf(host); sg = await stateOf(guest);
  const hostMoved = Math.hypot(sh.me.x - h0.me.x, sh.me.z - h0.me.z), guestMoved = Math.hypot(sg.me.x - g0.me.x, sg.me.z - g0.me.z);
  assert.ok(hostMoved > 8 && guestMoved > 8, `both cars drive (${hostMoved.toFixed(1)}, ${guestMoved.toFixed(1)})`);
  const gapA = Math.hypot(sh.cars[sg.myId].x - sg.me.x, sh.cars[sg.myId].z - sg.me.z);
  const gapB = Math.hypot(sg.cars[sh.myId].x - sh.me.x, sg.cars[sh.myId].z - sh.me.z);
  assert.ok(gapA < 30 && gapB < 30, `each sees the other in the right place (${gapA.toFixed(1)} / ${gapB.toFixed(1)})`);
  assert.equal(sg.bal, 900); assert.equal(sh.bal, 900);
  console.log(`✓ live race over WebRTC: host moved ${hostMoved.toFixed(0)}u, guest ${guestMoved.toFixed(0)}u, position gaps ${gapA.toFixed(1)}u / ${gapB.toFixed(1)}u, buy-ins paid`);
  await guest.screenshot({ path: path.join(out, 'p2p-guest.png') });

  await host.context().close();
  await guest.waitForFunction(() => !window.__wreckline.state.connected && !document.querySelector('#menu').hidden, null, { timeout: 40000 });
  console.log('✓ guest is returned to the menu when the host leaves');
  assert.deepEqual(errors, [], 'no page errors');
  console.log('P2P E2E PASSED');
} catch (error) {
  console.error('P2P E2E FAILED:', error.message); console.error('page errors:', errors.slice(0, 5));
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
  signalling.close?.();
  setTimeout(() => process.exit(process.exitCode || 0), 300);
}
