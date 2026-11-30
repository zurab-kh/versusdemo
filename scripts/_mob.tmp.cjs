const { chromium, devices } = require('playwright');
const S = '/tmp/claude-0/-home-user/46d2a97c-67da-51d4-8843-f8bdb112a479/scratchpad/';
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const [name, device] of [['phone', devices['iPhone 13 landscape']], ['tablet', devices['iPad (gen 7) landscape']]]) {
    const ctx = await b.newContext({ ...device, locale: 'ru-RU' });
    const p = await ctx.newPage();
    p.on('pageerror', e => console.log(name, 'ERR', e.message));
    await p.goto('http://localhost:8093/?room=m' + name);
    await p.waitForSelector('#callsign', { timeout: 90000 });
    await p.screenshot({ path: S + name + '-menu.png' });
    await p.fill('#callsign', 'Kyneta'); await p.tap('[data-act="play"]');
    await p.waitForFunction(() => window.__wreckline.state.roster.size > 0, null, { timeout: 30000 });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: S + name + '-lobby.png' });
    await p.locator('[data-act="start"]').dispatchEvent('pointerdown');
    await p.waitForFunction(() => window.__wreckline.state.phase === 'race', null, { timeout: 90000 });
    await p.waitForTimeout(3500);
    const st = await p.evaluate(() => { const g = window.__wreckline, me = g.state.cars.get(g.state.myId); return { speed: Math.round(Math.hypot(me.vx, me.vz)), touchShown: !document.querySelector('#touch').hidden, quality: g.renderer.quality.preset.id, uiScale: g.uiScale, vw: innerWidth, vh: innerHeight }; });
    console.log(name, JSON.stringify(st));
    await p.screenshot({ path: S + name + '-race.png' });
    await ctx.close();
  }
  await b.close();
})();
