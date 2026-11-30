const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = '/home/user/wreckline/client';
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; if (u === '/') { r.setHeader('content-type', 'text/html'); return r.end('<body style="margin:0"><script type="module" src="/assets/_preview.js"></script>'); } const f = path.join(root, u); fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); r.end(d); }); }).listen(8094);
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://localhost:8094/?m=' + process.argv[2]);
  await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
  console.log(JSON.stringify(await p.evaluate(() => window.info)));
  await p.screenshot({ path: '/tmp/claude-0/-home-user/46d2a97c-67da-51d4-8843-f8bdb112a479/scratchpad/models2.png' });
  await b.close(); srv.close();
})();
