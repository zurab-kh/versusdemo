import { BUY_INS, CAR_COLORS } from '@shared/constants.js';
import { esc, setHtml } from './dom.js';
import { t } from '../core/i18n.js';

const money = (value) => Math.round(value).toLocaleString('en-US');

/**
 * Demo prize pool: every seat pays the same buy-in, the winner takes the pot minus the house
 * rake. The room owner picks the table stake. Visualisation on virtual credits only.
 */
export class PoolPanel {
  constructor(root, { state, actions, audio }) {
    this.root = root;
    this.state = state;
    root.innerHTML = `
      <div class="bet-head"><h3 data-el="title"></h3><span class="tag demo" data-el="demo"></span></div>
      <div class="bet-balance"><span class="eyebrow" data-el="balanceLabel"></span><b class="num" data-el="balance">0</b></div>
      <div class="eyebrow" data-el="prompt"></div>
      <div class="chips" data-el="chips"></div>
      <div class="pot" data-el="pot"></div>
      <div class="market" data-el="seats"></div>
      <p class="bet-note" data-el="note"></p>`;
    this.el = Object.fromEntries([...root.querySelectorAll('[data-el]')].map((n) => [n.dataset.el, n]));

    // pointerdown instead of click: the panel re-renders while the roster ticks.
    root.addEventListener('pointerdown', (e) => {
      const chip = e.target.closest('[data-buyin]');
      if (!chip || chip.disabled) return;
      audio.unlock(); audio.click();
      actions.bet(Number(chip.dataset.buyin));
    });
  }

  update() {
    const { state, el } = this;
    const pool = state.pool, isOwner = state.ownerId === state.myId;
    el.title.textContent = t('pool');
    el.demo.textContent = t('demo');
    el.balanceLabel.textContent = t('balance');
    el.balance.textContent = money(state.me.balance);
    setHtml(el.prompt, esc(isOwner ? t('pickBuyIn') : t('buyInByOwner')));

    setHtml(el.chips, BUY_INS.map((amount) => `
      <button class="chip num ${pool.buyIn === amount ? 'on' : ''}" data-buyin="${amount}" ${isOwner && pool.open ? '' : 'disabled'}>${amount}</button>`).join(''));

    setHtml(el.pot, `
      <div class="pot-row"><span>${t('buyIn')} × ${pool.seats}</span><b class="num">${money(pool.buyIn)} × ${pool.seats}</b></div>
      <div class="pot-row"><span>${t('pot')}</span><b class="num">${money(pool.pot)}</b></div>
      <div class="pot-row rake"><span>${t('rake')} ${Math.round(pool.rake * 100)}%</span><b class="num">−${money(pool.rakeAmount)}</b></div>
      <div class="pot-row prize"><span>${t('prize')}</span><b class="num">${money(pool.prize)}</b></div>`);

    setHtml(el.seats, [...state.roster.values()].map((car) => {
      const tag = car.id === state.myId ? `<span class="tag you">${t('you')}</span>` : car.bot ? `<span class="tag">${t('bot')}</span>` : '';
      return `<div class="market-row" style="color:${CAR_COLORS[car.color]}">
        <span class="dot"></span><span style="color:var(--text);font-weight:700">${esc(car.name)} ${tag}</span>
        <span class="odds num">${money(pool.buyIn)}</span></div>`;
    }).join(''));
    el.note.textContent = t('poolNote');
  }
}
