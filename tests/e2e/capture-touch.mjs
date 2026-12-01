/**
 * Captures the touch layouts (phone and tablet, landscape) during a live race.
 * Run: node tests/e2e/capture-touch.mjs   (server is started automatically on port 8097)
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'tests/artifacts');
const PORT = 8097;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEVICES = { phone: { width: 844, height: 390 }, tablet: { width: 1180, height: 820 } };

await mkdir(out, { recursive: true });
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), LOBBY_SECONDS: '900' }, stdio: 'inherit' });
await sleep(800);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  // DEVICE=tablet captures one layout only (two heavy pages in a row can starve a software renderer).
  for (const [name, viewport] of Object.entries(DEVICES).filter(([n]) => !process.env.DEVICE || n === process.env.DEVICE)) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'ru-RU' });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
    await page.goto(`http://localhost:${PORT}/?room=touch-${name}&quality=medium`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForSelector('#callsign', { timeout: 180000 });
    await page.fill('#callsign', 'Kyneta', { timeout: 120000 });
    await page.locator('[data-act="play"]').click({ timeout: 120000 });
    await page.waitForFunction(() => window.__wreckline.state.roster.size > 0, null, { timeout: 60000 });
    await sleep(2500);
    await page.screenshot({ path: path.join(out, `touch-${name}-garage.png`), timeout: 180000 });
    await page.locator('[data-act="start"]').dispatchEvent('pointerdown');
    await page.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 180000 });
    await sleep(5000);
    const fire = await page.locator('.tbtn.fire').boundingBox();
    console.log(name, 'fire button', JSON.stringify(fire));
    if (!fire) throw new Error('fire button missing on ' + name);
    await page.screenshot({ path: path.join(out, `touch-${name}.png`), timeout: 180000 });
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}
