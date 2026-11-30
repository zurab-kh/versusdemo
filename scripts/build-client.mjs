/**
 * Production builds of the client. TARGET picks the variant:
 *
 *   web     dist/web     for the dedicated server (server/index.js serves it): one bundled app.js,
 *                        models as .glb files, WebSocket transport.
 *   hosted  dist/hosted  for a claude.ai Artifact: a single self-contained page; one player's tab
 *                        hosts the match and others join over the platform's real-time channel.
 *   p2p     dist/p2p     for plain static hosting: like `hosted`, but players connect
 *                        browser-to-browser over WebRTC.
 *
 * The self-contained variants inline the script bundle and the models (base64 GLB), because
 * hosts that publish them accept only media files beside the page.
 */
import { build } from 'esbuild';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGETS = {
  web: { entry: 'main.js', selfContained: false },
  hosted: { entry: 'main.hosted.js', selfContained: true },
  p2p: { entry: 'main.p2p.js', selfContained: true },
};
const target = TARGETS[process.env.TARGET] ? process.env.TARGET : 'hosted';
const { entry, selfContained } = TARGETS[target];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', target);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

await build({
  entryPoints: [path.join(root, 'client/src', entry)],
  outfile: path.join(out, 'app.js'),
  bundle: true, format: 'iife', minify: true, target: 'es2020', legalComments: 'none',
  alias: { '@shared': path.join(root, 'shared') },
  define: selfContained ? { __MODEL_PACK__: 'true' } : {},
});

// Models, textures and audio ship beside the page.
await cp(path.join(root, 'client/assets'), path.join(out, 'assets'), { recursive: true });

let scripts = '<script src="./app.js"></script>';
if (selfContained) {
  const modelDir = path.join(out, 'assets/models'), pack = {};
  for (const file of await readdir(modelDir)) pack[path.basename(file, '.glb')] = (await readFile(path.join(modelDir, file))).toString('base64');
  await rm(modelDir, { recursive: true });
  const inlineSafe = (code) => code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const bundle = inlineSafe(await readFile(path.join(out, 'app.js'), 'utf8'));
  await rm(path.join(out, 'app.js'));
  scripts = `<script type="application/json" id="model-pack">${JSON.stringify(pack)}</script>\n<script>\n${bundle}\n</script>`;
}

const styles = (await Promise.all(['base', 'menu', 'lobby', 'garage', 'betting', 'hud', 'results', 'touch', 'theme']
  .map((name) => readFile(path.join(root, 'client/styles', name + '.css'), 'utf8')))).join('\n');

const fragment = `<title>WRECKLINE</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Saira:wght@400;600;700&family=Saira+Condensed:wght@600;700;800;900&display=swap">
<style>
${styles}
html, body { height: 100%; }
#ui { padding-left: max(0px, env(safe-area-inset-left, 0px)); padding-right: max(0px, env(safe-area-inset-right, 0px)); }
</style>
<canvas id="stage" aria-label="WRECKLINE game view"></canvas>
<div id="vignette"></div>
<div id="ui">
  <section id="hud" class="layer" hidden></section>
  <section id="lobby" class="layer" hidden></section>
  <section id="results" class="layer" hidden></section>
  <section id="menu" class="layer"></section>
  <div id="toasts"></div>
</div>
${scripts}
`;
// The Artifact publisher wraps a fragment in its own document skeleton; everything else gets a full page.
if (target === 'hosted') await writeFile(path.join(out, 'wreckline.html'), fragment);
await writeFile(path.join(out, 'index.html'),
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><style>body{margin:0}[hidden]{display:none!important}</style></head><body>${fragment}</body></html>`);
console.log(`${target} build written to dist/${target}`);
