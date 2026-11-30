import { CAR_COLORS } from '@shared/constants.js';
import { esc, formatTime, setText } from './dom.js';
import { t } from '../core/i18n.js';

/** Podium, per-driver stats and the settled demo prize pool. */
export class Results {
  constructor(root, { state }) {
    this.root = root;
    this.state = state;
  }

  show(results) {
    const { state } = this;
    const slip = results.slip;
    const rows = results.order.map((r, i) => `
      <div class="res-row ${r.place === 1 ? 'p1' : ''} ${r.id === state.myId ? 'me' : ''}" style="animation-delay:${i * 0.06}s">
        <span class="pl">${r.place}</span><span class="dot" style="color:${CAR_COLORS[r.color]}"></span>
        <span class="nm">${esc(r.name)} ${r.bot ? `<span class="tag">${t('bot')}</span>` : ''}</span>
        <span class="num">${r.time == null ? t('dnf') : formatTime(r.time)}</span>
        <span class="num" style="color:var(--pink)">${r.kills}</span><span class="num" style="color:var(--gold)">${r.lvl}</span>
      </div>`).join('');
    const pool = results.pool, winner = results.order[0];
    const breakdown = `${t('pot')} ${pool.pot.toLocaleString('en-US')} − ${t('rake')} ${pool.rake.toLocaleString('en-US')} = <b>${pool.prize.toLocaleString('en-US')}</b> → ${esc(winner.name)}`;
    const payout = !slip
      ? `<div class="payout"><div><div class="eyebrow">${t('noBet')} · <span class="tag demo">${t('demo')}</span></div><div>${breakdown}</div></div></div>`
      : `<div class="payout ${slip.won ? 'won' : 'lost'}">
          <div><div class="eyebrow">${slip.won ? t('won') : t('lost')} · <span class="tag demo">${t('demo')}</span></div>
          <div>${breakdown}</div></div>
          <div class="amt num">${slip.net >= 0 ? '+' + slip.net.toLocaleString('en-US') : '−' + Math.abs(slip.net).toLocaleString('en-US')}</div></div>`;
    this.root.innerHTML = `
      <div class="results-card panel">
        <div class="results-head"><h2>${t('results')}</h2><span class="eyebrow">${t('winner')}: ${esc(results.order[0].name)}</span></div>
        <div class="results-table">
          <div class="res-row res-head"><span>#</span><span></span><span></span><span>${t('time')}</span><span>${t('kills')}</span><span>${t('level')}</span></div>
          ${rows}
        </div>
        ${payout}
        <div class="results-foot"><span>${t('balance')}: <b class="num" style="color:var(--gold)">${results.bal.toLocaleString('en-US')}</b></span><span data-el="next"></span></div>
      </div>`;
    this.next = this.root.querySelector('[data-el="next"]');
    this.root.hidden = false;
  }

  hide() { this.root.hidden = true; }
  update() { if (this.next) setText(this.next, t('nextRace', { n: Math.max(0, Math.ceil(this.state.timer)) })); }
}
