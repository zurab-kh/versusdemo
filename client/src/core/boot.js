import { AssetStore } from '../assets/AssetStore.js';
import { KEY_ART } from '../assets/manifest.js';
import { Game } from './Game.js';
import { t } from './i18n.js';

/** Shows the key art with a loading bar, loads every asset, then starts the game. */
export async function boot({ transport, embedded = false }) {
  const menu = document.getElementById('menu');
  // Absolute URL: a relative one inside a custom property resolves against the stylesheet.
  menu.style.setProperty('--keyart', `url("${new URL(KEY_ART, document.baseURI).href}")`);
  menu.innerHTML = `
    <div class="splash">
      <div class="studio eyebrow">${t('studio', { studio: '<b>KYNETA</b>' })}</div>
      <h1 class="logo">WRECKLINE</h1>
      <div class="loadbar"><i></i></div>
      <div class="eyebrow load-label">${t('loading')}</div>
    </div>`;
  const bar = menu.querySelector('.loadbar i');
  const assets = await new AssetStore().load((progress) => { bar.style.width = Math.round(progress * 100) + '%'; });
  // Exposed for debugging and automated play-tests.
  window.__wreckline = new Game({ transport, assets, embedded });
}
