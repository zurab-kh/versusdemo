/**
 * Captures presentation screenshots from a single client at full quality: menu, lobby with the
 * prize pool, a live race, and a "photo mode" tour of every zone of the circuit.
 * Run: node tests/e2e/capture.mjs   (server is started automatically on port 8098)
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'tests/artifacts');
const PORT = 8098;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir(out, { recursive: true });
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), LOBBY_SECONDS: '900' }, stdio: 'inherit' });
await sleep(800);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, locale: process.env.LANG_UI || 'ru-RU' });
  page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' && /asset failed/.test(m.text())) console.error('CONSOLE', m.text()); });
  await page.goto(`http://localhost:${PORT}/?room=shots${process.env.Q ? '&quality=' + process.env.Q : ''}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#callsign', { timeout: 180000 });
  await sleep(1500);
  await page.screenshot({ path: path.join(out, 'shot-menu.png') });
  await page.fill('#callsign', 'Kyneta');
  await page.click('[data-act="play"]', { timeout: 120000 });
  await page.waitForFunction(() => window.__wreckline.state.roster.size > 0, null, { timeout: 60000 });
  await page.locator('[data-buyin="250"]').dispatchEvent('pointerdown');
  await page.waitForFunction(() => window.__wreckline.state.pool.buyIn === 250, null, { timeout: 60000 });
  await sleep(1500);
  await page.screenshot({ path: path.join(out, 'shot-lobby.png') });

  // Photo-mode tour: one frame per stretch of the lap.
  const n = await page.evaluate(() => window.__wreckline.track.n);
  const stops = (process.env.TOUR || '0.02,0.1,0.21,0.27,0.36,0.44,0.56,0.66,0.74,0.84,0.93').split(',').map(Number);
  await page.evaluate(() => { document.querySelector('#lobby').style.visibility = 'hidden'; });
  for (const [i, f] of stops.entries()) {
    await page.evaluate(({ index }) => { window.__wreckline.photo = { index, zoom: 0.5 }; }, { index: Math.floor(f * n) });
    await sleep(1400);
    await page.screenshot({ path: path.join(out, `tour-${String(i + 1).padStart(2, '0')}.png`) });
  }
  await page.evaluate(() => { window.__wreckline.photo = null; document.querySelector('#lobby').style.visibility = ''; });

  if (process.env.SHOTS !== '0') {
    await page.locator('[data-act="start"]').dispatchEvent('pointerdown');
    await page.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 30000 });
    // A tiny in-page driver steers along the racing line with real key events, so the shots
    // show actual driving, traffic and combat through the normal input → prediction path.
    await page.keyboard.down('KeyW'); await page.keyboard.down('Space');
    await page.evaluate(() => {
      const game = window.__wreckline, track = game.track;
      const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
      let held = '';
      setInterval(() => {
        const body = game.prediction.body;
        if (!game.prediction.active) return;
        const speed = Math.hypot(body.vx, body.vz);
        const ahead = track.pointAt(body.ti + 6 + Math.floor(speed * 0.3));
        let diff = Math.atan2(ahead.z - body.z, ahead.x - body.x) - body.h;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const want = diff > 0.06 ? 'KeyD' : diff < -0.06 ? 'KeyA' : '';
        if (want !== held) { if (held) key('keyup', held); if (want) key('keydown', want); held = want; }
      }, 30);
    });
    for (let i = 1; i <= Number(process.env.SHOTS || 3); i++) {
      await sleep(6000);
      await page.screenshot({ path: path.join(out, `shot-race-${i}.png`) });
      if (process.env.PROBE) console.log('probe', JSON.stringify(await page.evaluate((pts) => {
        const r = window.__wreckline.renderer, THREE_ = r.camera.constructor;
        const ray = new r.raycaster.constructor();
        return pts.map(([px, py]) => {
          ray.setFromCamera({ x: (px / innerWidth) * 2 - 1, y: -(py / innerHeight) * 2 + 1 }, r.camera);
          const hit = ray.intersectObjects(r.scene.children, true).filter((h) => h.object.visible)[0];
          if (!hit) return 'none';
          const o = hit.object, m = Array.isArray(o.material) ? o.material[0] : o.material;
          return `${o.type}/${m.type} color=${m.color?.getHexString?.()} map=${!!m.map} alphaMap=${!!m.alphaMap} opacity=${m.opacity} blend=${m.blending} dist=${hit.distance.toFixed(1)} parent=${o.parent?.type}`;
        });
      }, [[300, 560], [200, 600], [380, 520], [500, 400]])));
      if (await page.evaluate(() => !!window.__wreckline.state.me.choices)) await page.keyboard.press('Digit1');
    }
  }
  if (process.env.FULL) {
    await page.waitForFunction(() => window.__wreckline.state.phase === 'results' && window.__wreckline.state.results, null, { timeout: 600000 });
    await sleep(2500);
    await page.screenshot({ path: path.join(out, 'shot-results.png') });
    console.log('results:', JSON.stringify(await page.evaluate(() => ({ pool: window.__wreckline.state.results.pool, slip: window.__wreckline.state.results.slip, bal: window.__wreckline.state.results.bal }))));
  }
} finally {
  await browser.close();
  server.kill();
}
