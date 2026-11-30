import { UPGRADES } from '@shared/progression/upgrades.js';
import { esc } from './dom.js';
import { t, upgradeText } from '../core/i18n.js';

/** Level-up cards. Non-blocking: the race keeps going while you choose (keys 1–3 or click). */
export class UpgradePicker {
  constructor(root, { state, actions }) {
    this.root = root;
    this.state = state;
    this.key = '';
    root.addEventListener('pointerdown', (e) => {
      const card = e.target.closest('[data-i]');
      if (card) actions.pick(Number(card.dataset.i));
    });
  }

  update() {
    const { choices, pending, up } = this.state.me;
    const key = choices ? choices.join() + pending : '';
    if (key === this.key) return;
    this.key = key;
    if (!choices) { this.root.hidden = true; this.root.innerHTML = ''; return; }
    this.root.hidden = false;
    this.root.innerHTML = `<div class="picker-title">${esc(t('chooseUpgrade'))}${pending > 1 ? ' ×' + pending : ''}</div>` + choices.map((id, i) => {
      const def = UPGRADES[id], [name, desc] = upgradeText(id), tier = up[id] || 0;
      const pips = Array.from({ length: def.max }, (_, p) => `<i class="${p <= tier ? 'on' : ''}"></i>`).join('');
      return `<button class="card ${def.cat}" data-i="${i}">
        <div class="top"><span class="ic">${def.icon}</span><kbd>${i + 1}</kbd></div>
        <div class="nm">${esc(name)}</div><div class="ds">${esc(desc)}</div><div class="pips">${pips}</div></button>`;
    }).join('');
  }
}
