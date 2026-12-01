import { CAR_COLORS, PHASE } from '@shared/constants.js';
import { esc, setHtml, setText, toast } from './dom.js';
import { t } from '../core/i18n.js';
import { PoolPanel } from './PoolPanel.js';
import { Garage } from './Garage.js';

/** Pre-race screen: starting grid, countdown, invite link and the demo prize pool. */
export class Lobby {
  constructor(root, ctx) {
    this.root = root;
    this.state = ctx.state;
    this.embedded = !!ctx.embedded;
    root.innerHTML = `
      <div class="lobby-col panel">
        <div class="eyebrow" data-el="room"></div>
        <h3 data-el="driversTitle"></h3>
        <div class="driver-list" data-el="drivers"></div>
      </div>
      <div class="lobby-center">
        <div class="lobby-title" data-el="title"></div>
        <div class="lobby-timer num" data-el="timer"></div>
        <div class="lobby-actions" data-el="actions"></div>
        <div class="lobby-hint" data-el="hint"></div>
      </div>
      <div class="lobby-col panel" data-el="bets"></div>
      <div class="garage panel" data-el="garage"></div>`;
    this.el = Object.fromEntries([...root.querySelectorAll('[data-el]')].map((n) => [n.dataset.el, n]));
    this.pool = new PoolPanel(this.el.bets, ctx);
    this.garage = new Garage(this.el.garage, ctx);

    this.el.actions.addEventListener('pointerdown', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      ctx.audio.unlock(); ctx.audio.click();
      if (act === 'start') ctx.actions.start();
      if (act === 'invite') {
        const url = new URL(location.href);
        url.searchParams.set('room', this.state.room);
        navigator.clipboard?.writeText(url.href).catch(() => {});
        try { history.replaceState(null, '', url); } catch { /* sandboxed frame */ }
        toast(t('copied'), 'green');
      }
    });
  }

  show() { this.root.hidden = false; }
  hide() { this.root.hidden = true; }

  update() {
    const { state, el } = this;
    const countdown = state.phase === PHASE.COUNTDOWN;
    setText(el.room, 'ROOM · ' + state.room.toUpperCase());
    setText(el.driversTitle, t('drivers'));
    setText(el.title, countdown ? '' : t('startsIn'));
    const n = Math.ceil(state.timer);
    const left = Math.max(0, n);
    setText(el.timer, countdown ? (n > 0 ? String(n) : t('go')) : Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'));
    el.timer.classList.toggle('go', countdown);
    setHtml(el.actions, countdown ? '' : `<button class="btn primary" data-act="start">${t('startNow')}</button>${this.embedded ? '' : `<button class="btn" data-act="invite">${t('invite')}</button>`}`);
    setText(el.hint, countdown ? '' : t(!this.embedded ? 'lobbyHint' : state.solo ? 'lobbyHintSolo' : 'lobbyHintHosted'));

    setHtml(el.drivers, [...state.roster.values()].map((car) => `
      <div class="driver" style="color:${CAR_COLORS[car.color]}">
        <span class="dot"></span><span class="name" style="color:var(--text)">${esc(car.name)}</span>
        <span class="meta">${car.id === state.myId ? `<span class="tag you">${t('you')}</span>` : car.bot ? `<span class="tag">${t('bot')}</span>` : ''}</span>
      </div>`).join(''));
    this.pool.update();
    this.garage.update();
  }
}
