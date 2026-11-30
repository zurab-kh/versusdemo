import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';

const gzipAsync = promisify(gzip);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary',
};
/** Text and meshes shrink a lot under gzip; images and audio are already compressed. */
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.glb']);
/** Build output and media never change under the same URL within a deploy. */
const LONG_LIVED = new Set(['.jpg', '.png', '.webp', '.mp3', '.glb', '.woff2']);

/**
 * Minimal static file handler with path-traversal protection, gzip (compressed once per file
 * version and kept in memory) and cache headers.
 */
export function createStaticHandler(mounts, extraRoutes = {}) {
  const compressed = new Map(); // file → { mtimeMs, body }

  async function gzipped(file, info) {
    const hit = compressed.get(file);
    if (hit && hit.mtimeMs === info.mtimeMs) return hit.body;
    const body = await gzipAsync(await readFile(file), { level: 6 });
    compressed.set(file, { mtimeMs: info.mtimeMs, body });
    return body;
  }

  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      let pathname = decodeURIComponent(url.pathname);
      if (extraRoutes[pathname]) return extraRoutes[pathname](req, res);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      if (pathname === '/') pathname = '/index.html';

      for (const [prefix, dir] of mounts) {
        if (!pathname.startsWith(prefix)) continue;
        const file = path.join(dir, pathname.slice(prefix.length));
        if (file !== dir && !file.startsWith(dir + path.sep)) return send(res, 403, 'Forbidden');
        const info = await stat(file).catch(() => null);
        if (!info || !info.isFile()) continue;

        const ext = path.extname(file);
        const headers = {
          'Content-Type': TYPES[ext] || 'application/octet-stream',
          'Cache-Control': LONG_LIVED.has(ext) || prefix.startsWith('/vendor/') ? 'public, max-age=86400' : 'no-cache',
          Vary: 'Accept-Encoding',
        };
        const wantsGzip = COMPRESSIBLE.has(ext) && info.size > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
        if (wantsGzip) {
          const body = await gzipped(file, info);
          res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': body.length });
          return res.end(req.method === 'HEAD' ? undefined : body);
        }
        res.writeHead(200, { ...headers, 'Content-Length': info.size });
        if (req.method === 'HEAD') return res.end();
        return createReadStream(file).pipe(res);
      }
      send(res, 404, 'Not found');
    } catch {
      send(res, 400, 'Bad request');
    }
  };
}

function send(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}
