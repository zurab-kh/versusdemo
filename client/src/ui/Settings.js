import { t, toggleLang, onLangChange } from '../core/i18n.js';

const QUALITY = ['low', 'medium', 'high', 'ultra'];

/**
 * Settings sheet, opened with the gear button or Esc: music and effects volume, mute,
 * graphics quality and language. Works the same with a mouse, a keyboard or a finger.
 */
export class Settings {
  constructor({ audio, quality }) {
    this.audio = audio;
    this.quality = quality;
    const ui = document.getElementById('ui');
    this.button = document.createElement('button');
    this.button.className = 'gear';
    this.button.setAttribute('aria-label', 'Settings');
    this.button.textContent = '⚙';
    this.sheet = document.createElement('div');
    this.sheet.className = 'settings';
    this.sheet.hidden = true;
    ui.append(this.button, this.sheet);

    this.button.addEventListener('click', () => { audio.unlock(); this.toggle(); });
    this.sheet.addEventListener('input', (event) => {
      const kind = event.target.dataset.vol;
      if (kind) { audio.setVolume(kind, Number(event.target.value) / 100); this.label(kind, event.target.value); }
    });
    this.sheet.addEventListener('click', (event) => {
      const act = event.target.closest('[data-set]')?.dataset.set;
      if (!act) { if (event.target === this.sheet) this.toggle(false); return; }
      audio.unlock(); audio.click();
      if (act === 'close') return this.toggle(false);
      if (act === 'mute') audio.toggleMute();
      if (act === 'lang') toggleLang();
      if (act.startsWith('q:')) quality.set(QUALITY.indexOf(act.slice(2)), true);
      this.render();
    });
    window.addEventListener('keydown', (event) => {
      if (event.code === 'Escape') { event.preventDefault(); this.toggle(); }
    });
    onLangChange(() => this.render());
  }

  get open() { return !this.sheet.hidden; }

  toggle(show = this.sheet.hidden) {
    this.sheet.hidden = !show;
    if (show) this.render();
  }

  label(kind, value) { const out = this.sheet.querySelector(`[data-out="${kind}"]`); if (out) out.textContent = value + '%'; }

  render() {
    const { audio, quality } = this;
    const slider = (kind, name) => `
      <label class="set-row"><span>${name}</span>
        <input type="range" min="0" max="100" step="5" value="${Math.round(audio.volume[kind] * 100)}" data-vol="${kind}">
        <output data-out="${kind}">${Math.round(audio.volume[kind] * 100)}%</output></label>`;
    this.sheet.innerHTML = `
      <div class="settings-card panel" role="dialog" aria-label="${t('settings')}">
        <div class="settings-head"><h3>${t('settings')}</h3><button class="btn small ghost" data-set="close">${t('close')}</button></div>
        ${slider('music', t('volMusic'))}
        ${slider('sfx', t('volSfx'))}
        <div class="set-row"><span>${t('sound')}</span><button class="btn small ${audio.muted ? 'hot' : ''}" data-set="mute">${audio.muted ? t('soundOff') : t('soundOn')}</button></div>
        <div class="set-row"><span>${t('graphics')}</span><div class="seg">${QUALITY.map((id) => `<button class="btn small ${quality.preset.id === id ? 'primary' : ''}" data-set="q:${id}">${t('q_' + id)}</button>`).join('')}</div></div>
        <div class="set-row"><span>${t('language')}</span><button class="btn small" data-set="lang">${t('lang')}</button></div>
      </div>`;
  }
}
