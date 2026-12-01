import { CAR_COLORS } from '@shared/constants.js';
import { esc } from './dom.js';
import { t } from '../core/i18n.js';

/** Scrolling list of recent wrecks. */
export class KillFeed {
  constructor(root) { this.root = root; }

  add(killer, victim, weapon) {
    const name = (info) => (info ? `<span style="color:${CAR_COLORS[info.color]}">${esc(info.name)}</span>` : '');
    const el = document.createElement('div');
    el.className = 'feed-item';
    el.innerHTML = `${name(killer)}<i>${esc(t('w_' + weapon))} ▸</i>${name(victim)}`;
    this.root.prepend(el);
    while (this.root.children.length > 3) this.root.lastChild.remove();
    setTimeout(() => el.remove(), 5000);
  }

  clear() { this.root.innerHTML = ''; }
}
