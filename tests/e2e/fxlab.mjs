/**
 * Effects lab: stages weapon effects in front of the player's car, advances them by an exact
 * amount of time, freezes them and takes a picture. Software rendering is far too slow to
 * catch a tracer in flight any other way.
 * Run: node tests/e2e/fxlab.mjs [scenario ...]   → tests/artifacts/fx-<scenario>.png
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'tests/artifacts');
const PORT = 8094;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** scenario → [what to stage, seconds of effect time to advance before the picture] */
const SCENARIOS = { vulcan: 0.035, scatter: 0.03, rail: 0.05, cannon: 0.06, impact: 0.05, rocket: 0.0, boom1: 0.16, boom2: 0.55, nitro: 0.6, reticle: 0, launch: 0.05, charge: 0, arc: 0, arcside: 0, lockhalf: 0, lock: 0, lockfar: 0, threat: 0 };
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENARIOS);

await mkdir(out, { recursive: true });
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), LOBBY_SECONDS: '900' }, stdio: 'inherit' });
await sleep(800);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 620 } });
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.goto(`http://localhost:${PORT}/?room=fxlab&quality=medium`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#callsign', { timeout: 180000 });
  await page.fill('#callsign', 'Lab'); await page.click('[data-act="play"]', { timeout: 120000 });
  await page.waitForFunction(() => window.__wreckline.state.roster.size > 0, null, { timeout: 30000 });
  await page.locator('[data-act="start"]').dispatchEvent('pointerdown');
  await page.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 90000 });
  await sleep(4000);
  await page.evaluate(() => { document.querySelector('#hud').style.opacity = '0.0'; });
  for (const name of wanted) {
    await page.evaluate(({ name, advance }) => {
      const g = window.__wreckline, r = g.renderer, fx = r.effects, s = g.state, me = s.cars.get(s.myId);
      fx.update = fx.realUpdate || fx.update; fx.realUpdate = fx.update;
      // Everything is staged relative to the camera, so it is in frame wherever the car is.
      const look = new r.camera.position.constructor(); r.camera.getWorldDirection(look);
      const fl = Math.hypot(look.x, look.z) || 1, f = [look.x / fl, look.z / fl], heading = Math.atan2(f[1], f[0]);
      const at = (d, l = 0) => [r.camera.position.x + f[0] * (d + 9) - f[1] * l, r.camera.position.z + f[1] * (d + 9) + f[0] * l];
      me.h = heading;
      const tracer = { r: 1, g: 0.82, b: 0.5 };
      if (g.labRocket) { r.scene.remove(g.labRocket); g.labRocket = null; }
      for (let i = 0; i < 80; i++) fx.realUpdate(0.05, r.camera); // clear whatever is left over
      if (name === 'vulcan') for (let i = 0; i < 5; i++) { fx.shot(...at(2.4), ...at(45, (i - 2) * 0.5), tracer, i % 2 === 0, true, 'vulcan'); fx.realUpdate(0.012, r.camera); }
      if (name === 'scatter') for (let i = 0; i < 7; i++) fx.shot(...at(2.4), ...at(26, (i - 3) * 1.6), tracer, i % 3 === 0, true, 'scatter');
      if (name === 'rail') fx.shot(...at(2.4), ...at(70, 1), tracer, true, true, 'rail');
      if (name === 'cannon') fx.shot(...at(2.4), ...at(34, -1), tracer, true, true, 'cannon');
      if (name === 'impact') { const [x, z] = at(16, 2); fx.impact(x, 1.1, z, -f[0], -f[1]); }
      fx.forceNitro = name === 'nitro'; fx.holdFlames = name === 'rocket';
      if (name === 'nitro') { const [x, z] = at(-2.5); fx.nitroKick(x, z); }
      if (name === 'rocket') {
        const rocket = r.projectiles.makeRocket(), [x, z] = at(24, -3);
        rocket.position.set(x, 1.3, z); rocket.rotation.y = -me.h; r.scene.add(rocket); g.labRocket = rocket;
        let [px, pz] = at(4, -3);
        for (let i = 0; i < 40; i++) { const [tx, tz] = at(24 - (40 - i) * 0.5, -3); fx.rocketTrail(tx, 1.3, tz, heading, px, pz); px = tx; pz = tz; fx.realUpdate(1 / 30, r.camera); }
        fx.motors.begin(1); fx.rocketTrail(x, 1.3, z, heading, 0, x - f[0], 1.3, z - f[1]); fx.motors.end();
      }
      if (name === 'reticle') {
        document.querySelector('#hud').style.opacity = '1';
        g.hud.reticle = g.hud.realReticle || g.hud.reticle; g.hud.realReticle = g.hud.reticle;
        g.hud.reticle({ x: 560, y: 250 }, 'Kessler', 46);
        g.hud.reticle = () => {};
      }
      if (name === 'launch') { const [x, z] = at(9, -2.5); fx.rocketLaunch(x, z, heading); }
      if (name === 'charge') {
        // Freeze the local car in the laser-charging state the server would report.
        Object.defineProperty(me, 'flags', { get: () => 1 | 16 | 32 | 64, set() {}, configurable: true });
        const model = r.cars.get(s.myId); model.chargeT = 0.32;
        for (let i = 0; i < 40; i++) { model.charge.getWorldPosition(r.cars.muzzle); fx.chargeSpark(r.cars.muzzle.x, r.cars.muzzle.y, r.cars.muzzle.z, 0.8); fx.realUpdate(0.01, r.camera); }
      }
      if (name === 'arc' || name === 'arcside') {
        // Fit the roof pod on the local car, then fly the server's rocket law step by step.
        const info = s.roster.get(s.myId);
        Object.defineProperty(info, 'up', { get: () => ({ rockets: 2 }), set() {}, configurable: true });
        const model = r.cars.get(s.myId);
        const R = { speed: 92, turn: 3.2, launchSpeed: 40, launchPitch: 0.5, boost: 0.38, accel: 140 };
        const podY = (model.chassis?.pod || 2.45);
        let x = me.x - f[0] * 0.6, z = me.z - f[1] * 0.6, y = podY;
        const c = Math.cos(R.launchPitch) * R.launchSpeed;
        // The launching car is doing about 40 m/s, as in a race.
        let vx = f[0] * (c + 40), vy = Math.sin(R.launchPitch) * R.launchSpeed, vz = f[1] * (c + 40);
        const [tx, tz] = at(name === 'arc' ? 70 : 60, 0);
        const rocket = r.projectiles.makeRocket(); rocket.rotation.order = 'YZX'; r.scene.add(rocket); g.labRocket = rocket;
        fx.rocketLaunch(x, y, z, heading, R.launchPitch);
        let px = x, py = y, pz = z, h = heading, pitch = R.launchPitch;
        const steps = name === 'arc' ? 40 : 52;
        for (let i = 0, age = 0; i < steps; i++, age += 1 / 60) {
          let sp = Math.hypot(vx, vy, vz); let dx = vx / sp, dy = vy / sp, dz = vz / sp; sp = Math.min(R.speed, sp + R.accel / 60);
          if (age < R.boost) dy -= 1.15 / 60;
          else { let wx = tx - x, wy = 1.1 - y, wz = tz - z; const d = Math.hypot(wx, wy, wz); wx /= d; wy /= d; wz /= d;
            const ang = Math.acos(Math.max(-1, Math.min(1, dx * wx + dy * wy + dz * wz))), k = Math.min(1, (R.turn * (d < 25 ? 1.6 : 1) / 60) / (ang || 1));
            dx += (wx - dx) * k; dy += (wy - dy) * k; dz += (wz - dz) * k; }
          const n = Math.hypot(dx, dy, dz); vx = dx / n * sp; vy = dy / n * sp; vz = dz / n * sp;
          x += vx / 60; y += vy / 60; z += vz / 60; h = Math.atan2(vz, vx); pitch = Math.asin(vy / sp);
          fx.rocketTrail(x, y, z, h, pitch, px, py, pz); px = x; py = y; pz = z;
          fx.realUpdate(1 / 60, r.camera);
        }
        rocket.position.set(x, y, z); rocket.rotation.y = -h; rocket.rotation.z = pitch;
        if (name === 'arcside') {
          // A camera off to the side, level with the flight, shows the shape of the arc.
          const mx = (me.x + tx) / 2, mz = (me.z + tz) / 2;
          r.camera.position.set(mx - f[1] * 55, 9, mz + f[0] * 55);
          r.camera.lookAt(mx, 4, mz);
        }
      }
      if (name.startsWith('lock')) {
        // Park a rival ahead, hand the HUD a lock on it and let the game draw reticle and arc.
        document.querySelector('#hud').style.opacity = '1';
        const rival = [...s.cars.values()].find((c) => c.id !== s.myId);
        const dist = name === 'lockfar' ? 62 : 38;
        const [rx, rz] = at(dist - 9, name === 'lockfar' ? -4 : 3);
        g.buffer.sampleCars = () => {}; // stop snapshots moving the parked car
        Object.assign(rival, { x: rx, z: rz, h: heading, vx: 0, vz: 0, y: 0 });
        const progress = name === 'lockhalf' ? 0.55 : 1;
        Object.defineProperty(s, 'lock', { get: () => ({ id: rival.id, progress }), configurable: true });
        Object.defineProperty(s.me, 'up', { get: () => ({ rockets: 2 }), set() {}, configurable: true });
        Object.defineProperty(s.me, 'cdr', { get: () => 0, set() {}, configurable: true });
      }
      if (name === 'threat') {
        document.querySelector('#hud').style.opacity = '1';
        const rival = [...s.cars.values()].find((c) => c.id !== s.myId);
        Object.defineProperty(s, 'lockedBy', { get: () => ({ id: rival.id, progress: 0.7 }), configurable: true });
      }
      if (name.startsWith('boom')) { const [x, z] = at(24, 2); fx.explosion(x, z, 1, 24); }
      for (let t = 0; t < advance; t += 1 / 120) fx.realUpdate(1 / 120, r.camera);
      fx.update = () => {};
      fx.shake = 0; fx.flash = 0;
      // Hold the camera where the effect was staged.
      g.updateCamera = () => {};
    }, { name, advance: SCENARIOS[name] });
    await sleep(6500);
    await page.screenshot({ path: path.join(out, `fx-${name}.png`) });
    console.log('captured', name);
  }
} finally {
  await browser.close();
  server.kill();
}
