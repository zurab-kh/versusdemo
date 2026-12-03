import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundled = path.join(root, 'dist/web');

export const config = {
  port: Number(process.env.PORT) || 8080,
  host: process.env.HOST || '0.0.0.0',
  root,
  /**
   * URL prefix → directory served as static files.
   * Production serves the bundled client (`npm run build:web`); without a build the server
   * falls back to the unbundled sources, which is what development and the tests use.
   */
  mounts: existsSync(path.join(bundled, 'index.html')) && process.env.SERVE_SOURCE !== '1'
    ? [['/', bundled]]
    : [
      ['/shared/', path.join(root, 'shared')],
      ['/vendor/three/', path.join(root, 'node_modules/three/build')],
      ['/vendor/three-addons/', path.join(root, 'node_modules/three/examples/jsm')],
      ['/', path.join(root, 'client')],
    ],
  maxMessageBytes: 2048,
  /** Seconds a lobby waits before the race starts by itself (LOBBY_SECONDS; the default suits real play). */
  lobbySeconds: Number(process.env.LOBBY_SECONDS) || undefined,
  /** Simulation speed (SIM_SPEED). 1 in play; tests that photograph software-rendered frames slow it down. */
  /** Test servers only (TEST_UPGRADES="rockets:3,mines:1"): upgrades every human starts the race with. */
  testUpgrades: process.env.TEST_UPGRADES ? Object.fromEntries(process.env.TEST_UPGRADES.split(',').map((p) => p.split(':')).map(([k, v]) => [k, Number(v) || 1])) : null,
  simSpeed: Math.max(0.02, Math.min(1, Number(process.env.SIM_SPEED) || 1)),
};
