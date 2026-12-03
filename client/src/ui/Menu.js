import { $, esc } from './dom.js';
import { t, toggleLang, onLangChange } from '../core/i18n.js';

const NAME_KEY = 'wreckline.name';

/** Title screen: studio branding, callsign, quick race / private room, controls reference. */
export class Menu {
  constructor(root, { onPlay, audio, embedded = false }) {
    this.root = root;
    this.embedded = embedded;
    this.onPlay = onPlay;
    this.audio = audio;
    this.room = embedded ? '' : new URLSearchParams(location.search).get('room') || '';
    this.status = '';
    this.busy = false;
    this.render();
    onLangChange(() => this.render());

    root.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      audio.unlock(); audio.click();
      if (act === 'lang') toggleLang();
      if (act === 'play') this.play(this.room);
      if (act === 'private') this.play(Math.random().toString(36).slice(2, 8));
    });
    root.addEventListener('keydown', (e) => { if (e.key === 'Enter') { audio.unlock(); this.play(this.room); } });
  }

  play(room) {
    if (this.busy) return;
    const name = $('#callsign', this.root).value.trim();
    try { localStorage.setItem(NAME_KEY, name); } catch { /* ignore */ }
    if (room && room !== this.room) {
      const url = new URL(location.href);
      url.searchParams.set('room', room);
      try { history.replaceState(null, '', url); } catch { /* sandboxed frame */ }
      this.room = room;
    }
    this.busy = true;
    this.setStatus(t('connecting'));
    const waking = setTimeout(() => { if (this.busy) this.setStatus(t('waking')); }, 5000);
    this.onPlay(name, room)
      .catch(() => { this.busy = false; this.setStatus(t('disconnected')); })
      .finally(() => clearTimeout(waking));
  }

  setStatus(text) { this.status = text; const el = $('.menu-status', this.root); if (el) el.textContent = text; }
  show() { this.busy = false; this.root.hidden = false; }
  hide() { this.root.hidden = true; }

  render() {
    let saved = '';
    try { saved = localStorage.getItem(NAME_KEY) || ''; } catch { /* ignore */ }
    const current = $('#callsign', this.root)?.value ?? saved;
    const k = (keys, label) => `<div>${keys.map((x) => `<kbd>${x}</kbd>`).join('')} ${t(label)}</div>`;
    this.root.innerHTML = `
      <div class="menu-card panel">
        <div class="studio eyebrow">${t('studio', { studio: '<b>KYNETA</b>' })}</div>
        <h1 class="logo">WRECKLINE</h1>
        <div class="tagline">${t('tagline')}</div>
        <div class="menu-form">
          <label for="callsign">${t('name')}</label>
          <input id="callsign" type="text" maxlength="14" autocomplete="off" spellcheck="false" placeholder="${t('namePh')}" value="${esc(current)}">
          <div class="menu-actions">
            <button class="btn primary" data-act="play">${this.room ? t('playRoom', { room: esc(this.room) }) : t('play')}</button>
            ${this.embedded ? '' : `<button class="btn" data-act="private">${t('privateRoom')}</button>`}
            <button class="btn ghost" data-act="lang" ${this.embedded ? 'style="grid-column:1/-1"' : ''}>${t('lang')}</button>
          </div>
        </div>
        <div class="menu-status">${esc(this.status)}</div>
        <div class="controls">
          ${k(['W', 'A', 'S', 'D'], 'ctlDrive')}${k(['Space'], 'ctlFire')}
          ${k(['Shift'], 'ctlNitro')}${k(['F'], 'ctlDrift')}
          ${k(['E'], 'ctlRocket')}${k(['Q'], 'ctlMine')}
          ${k(['1', '2', '3'], 'ctlPick')}${k(['M'], 'ctlMute')}
          ${k(['G'], 'ctlQuality')}${k(['Esc'], 'ctlSettings')}
        </div>
        <div class="menu-foot"><span>Kyneta · build 0.13</span><span class="tag demo">${t('demo')}</span></div>
      </div>`;
  }
}
