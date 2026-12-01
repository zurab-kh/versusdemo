import { PHASE } from '@shared/constants.js';
import { C } from '@shared/protocol.js';
import { BUFF_GUNS, BUFF_TIME, CHASSIS, CHASSIS_IDS, DEFAULT_LOADOUT, GUNS, TUNE_MAX, TUNE_POINTS, TUNING, sanitizeLoadout } from '@shared/garage/loadout.js';
import { computeStats } from '@shared/progression/stats.js';
import { setHtml } from './dom.js';
import { t } from '../core/i18n.js';

const KEY = 'wreckline.loadout';
const GUN_ICONS = { vulcan: '⁍', scatter: '⁘', rail: 'ϟ', cannon: '◉' };
const TUNE_ICONS = { engine: '»', armor: '▣', firepower: '✦', nitro: '▲' };

/** Reads the driver's saved garage setup (falls back to the stock car). */
export function loadLoadout() {
  try { return sanitizeLoadout(JSON.parse(localStorage.getItem(KEY)) || DEFAULT_LOADOUT); } catch { return sanitizeLoadout(DEFAULT_LOADOUT); }
}

/**
 * The garage strip in the lobby: pick a chassis, a primary gun and spend the starting tuning
 * points. Every change is sent to the server straight away, so the car on the grid behind the
 * panel swaps bodies live; the setup is remembered between sessions.
 */
export class Garage {
  constructor(root, ctx) {
    this.root = root;
    this.state = ctx.state;
    this.ctx = ctx;
    this.loadout = loadLoadout();
    this.lastSent = 0;
    this.html = '';

    root.addEventListener('pointerdown', (event) => {
      const button = event.target.closest('[data-g]');
      if (!button || this.state.phase !== PHASE.LOBBY) return;
      const [kind, value] = button.dataset.g.split(':');
      const next = { ch: this.loadout.ch, gun: this.loadout.gun, tu: [...this.loadout.tu] };
      if (kind === 'ch') next.ch = value;
      if (kind === 'gun') next.gun = value;
      if (kind === 'up' || kind === 'down') {
        const i = Number(value), spent = next.tu.reduce((a, b) => a + b, 0);
        if (kind === 'up' && next.tu[i] < TUNE_MAX && spent < TUNE_POINTS) next.tu[i]++;
        if (kind === 'down' && next.tu[i] > 0) next.tu[i]--;
      }
      ctx.audio.unlock(); ctx.audio.click();
      this.set(next);
    });
  }

  set(loadout) {
    this.loadout = sanitizeLoadout(loadout);
    try { localStorage.setItem(KEY, JSON.stringify(this.loadout)); } catch { /* storage unavailable */ }
    this.send();
    this.render();
  }

  send() {
    this.lastSent = performance.now();
    this.ctx.actions.send({ t: C.LOADOUT, ...this.loadout });
  }

  /** Keep the server in step with the saved setup (new room, new race, lost message). */
  update() {
    const info = this.state.roster.get(this.state.myId);
    if (info && this.state.phase === PHASE.LOBBY && performance.now() - this.lastSent > 900) {
      const same = info.ch === this.loadout.ch && info.gun === this.loadout.gun && String(info.tu) === String(this.loadout.tu);
      if (!same) this.send();
    }
    this.render();
  }

  render() {
    const { loadout } = this;
    const stats = computeStats({}, loadout);
    const gun = GUNS[loadout.gun];
    const left = TUNE_POINTS - loadout.tu.reduce((a, b) => a + b, 0);
    const bar = (label, value) => `<div class="g-stat"><span>${label}</span><i><b style="width:${Math.round(Math.max(0.06, Math.min(1, value)) * 100)}%"></b></i></div>`;
    const dps = (stats.gunDamage * gun.pellets) / stats.gunInterval;

    const html = `
      <div class="g-col">
        <div class="eyebrow">${t('garageChassis')}</div>
        <div class="g-row">${CHASSIS_IDS.map((id) => `
          <button class="g-card ${id === loadout.ch ? 'on' : ''}" data-g="ch:${id}">
            <b>${t('ch_' + id)}</b><small>${t('ch_' + id + '_d')}</small>
            <em>${CHASSIS[id].hp} HP</em>
          </button>`).join('')}</div>
      </div>
      <div class="g-col">
        <div class="eyebrow">${t('garageGun')}</div>
        <div class="g-arsenal">
          <div class="g-stock"><span class="ic">${GUN_ICONS.vulcan}</span><div><b>${t('gun_vulcan')}</b><small>${t('arsenalStock')}</small></div></div>
          <small>${t('arsenalPickups')}</small>
          <div class="g-chips">${BUFF_GUNS.map((id) => `<span class="g-chip"><span class="ic">${GUN_ICONS[id]}</span>${t('gun_' + id)} · ${BUFF_TIME[id]} ${t('sec')}</span>`).join('')}</div>
        </div>
      </div>
      <div class="g-col tune">
        <div class="eyebrow">${t('garageTune')} · <span class="pts">${t('garagePoints', { n: left })}</span></div>
        ${TUNING.map((id, i) => `
          <div class="g-tune">
            <span class="ic">${TUNE_ICONS[id]}</span><span class="nm">${t('tune_' + id)}</span>
            <span class="pips">${[0, 1, 2].map((p) => `<i class="${p < loadout.tu[i] ? 'on' : ''}"></i>`).join('')}</span>
            <button class="g-btn" data-g="down:${i}" ${loadout.tu[i] ? '' : 'disabled'}>−</button>
            <button class="g-btn" data-g="up:${i}" ${left && loadout.tu[i] < TUNE_MAX ? '' : 'disabled'}>+</button>
          </div>`).join('')}
      </div>
      <div class="g-col stats">
        <div class="eyebrow">${t('garageStats')}</div>
        ${bar(t('statSpeed'), (stats.maxSpeed - 44) / 20)}
        ${bar(t('statAccel'), (stats.accel - 24) / 16)}
        ${bar(t('statArmor'), (stats.maxHp / stats.damageTaken - 70) / 140)}
        ${bar(t('statFire'), dps / 50)}
        ${bar(t('statRange'), gun.range / 150)}
        ${bar(t('statNitro'), stats.nitroDuration / 4.2)}
      </div>`;
    if (html !== this.html) { this.html = html; setHtml(this.root, html); }
  }
}
