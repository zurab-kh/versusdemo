import { CAR_COLORS, CAR_FLAG, LAPS, PHASE } from '@shared/constants.js';
import { UPGRADES } from '@shared/progression/upgrades.js';
import { WEAPONS } from '@shared/combat/weapons.js';
import { esc, formatTime, setHtml, setText } from './dom.js';
import { t } from '../core/i18n.js';
import { myCar, myInfo } from '../core/GameState.js';
import { Minimap } from './Minimap.js';
import { BUFF_TIME, GUNS } from '@shared/garage/loadout.js';

const GUN_ICONS = { vulcan: '⁍', scatter: '⁘', rail: 'ϟ', cannon: '◉' };
import { KillFeed } from './KillFeed.js';
import { UpgradePicker } from './UpgradePicker.js';

/** In-race overlay: standings, vitals, weapons, XP, speed, minimap, kill feed and upgrade cards. */
export class Hud {
  constructor(root, ctx, track) {
    this.root = root;
    this.state = ctx.state;
    this.spacing = track.spacing;
    root.innerHTML = `
      <div class="tower">
        <div class="tower-head panel">
          <div class="pos-big num" data-el="pos"></div>
          <div class="tower-meta"><div class="lapline num"><span data-l="lap"></span> <b data-el="lap"></b></div><div class="clock num" data-el="time"></div></div>
        </div>
        <div class="tower-rows panel" data-el="board"></div>
        <div class="tower-pool panel" data-el="slip" hidden></div>
        <div class="feed" data-el="feed"></div>
      </div>
      <div class="speedfx" data-el="speedfx"></div>
      <div class="flashfx" data-el="flashfx"></div>
      <div class="dmg-layer" data-el="dmg"></div>
      <div class="lock" data-el="lock" hidden></div>
      <div class="reticle" data-el="reticle" hidden>
        <svg viewBox="-60 -60 120 120" aria-hidden="true">
          <circle class="ring" r="54"/>
          <circle class="track" r="47"/>
          <circle class="progress" r="47" data-el="reticleArc" transform="rotate(-90)"/>
          <g class="brackets" data-el="reticleBrackets"><path d="M-36 -18 V-36 H-18"/><path d="M36 -18 V-36 H18"/><path d="M-36 18 V36 H-18"/><path d="M36 18 V36 H18"/></g>
          <g class="ticks"><path d="M0 -60 V-50"/><path d="M0 60 V50"/><path d="M-60 0 H-50"/><path d="M60 0 H50"/></g>
          <path class="pip" d="M0 -8 L8 0 L0 8 L-8 0 Z"/>
        </svg>
        <svg class="edge-arrow" viewBox="-20 -20 40 40" aria-hidden="true"><path d="M-8 -12 L14 0 L-8 12 L-3 0 Z"/></svg>
        <div class="tag-line" data-el="reticleText"></div>
      </div>
      <div class="threat" data-el="threat" hidden><span class="threat-label" data-el="threatText"></span><i data-el="threatBar"></i></div>
      <div class="incoming" data-el="incoming" hidden></div>
      <div class="center-msg" data-el="center"></div>
      <div class="picker" data-el="picker" hidden></div>
      <div class="vitals panel">
        <div class="bar hp"><i data-el="hp"></i><span><b data-l="hull"></b><b class="num" data-el="hpText"></b></span></div>
        <div class="bar sh thin" data-el="shWrap"><i data-el="sh"></i></div>
        <div class="bar nx" data-el="nitroWrap"><i data-el="nitro"></i><span><b data-el="nitroText"></b></span></div>
        <div class="bar heat thin" data-el="heatWrap"><i data-el="heat"></i></div>
        <div class="bar dr thin" data-el="driftWrap"><i data-el="drift"></i></div>
        <div class="slots" data-el="slots"></div>
      </div>
      <div class="xp panel"><span class="lvl num" data-el="lvl"></span><div class="bar xpbar"><i data-el="xp"></i></div><span class="eyebrow num" data-el="xpText"></span></div>
      <div class="minimap panel"><canvas data-el="map"></canvas></div>
      <div class="speedo" data-el="speedo"><svg class="dial" viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="dial-grad" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#f4f6fb"/><stop offset="0.6" stop-color="#ffc24a"/><stop offset="1" stop-color="#ff4a3a"/></linearGradient></defs><circle class="rail" cx="60" cy="60" r="52"/><circle class="fill" data-el="dial" cx="60" cy="60" r="52"/></svg><div class="v num" data-el="speed">0</div><div class="u" data-l="kmh"></div></div>`;
    this.el = Object.fromEntries([...root.querySelectorAll('[data-el]')].map((n) => [n.dataset.el, n]));
    this.labels = [...root.querySelectorAll('[data-l]')];
    this.minimap = new Minimap(this.el.map, track);
    this.feed = new KillFeed(this.el.feed);
    this.picker = new UpgradePicker(this.el.picker, ctx);
    this.frame = 0;
    this.vignette = document.getElementById('vignette');
  }

  /** The HUD layer is zoomed to fit the screen; screen pixels must be divided by this. */
  scale() { return Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1; }

  /** Red edge pulse when the local car takes damage. */
  hurt() {
    this.vignette.classList.add('hit');
    requestAnimationFrame(() => requestAnimationFrame(() => this.vignette.classList.remove('hit')));
  }

  /** Floating number where a hit landed (screen pixels). */
  damageNumber(x, y, amount) {
    const el = document.createElement('div');
    el.className = 'dmg' + (amount >= 25 ? ' big' : '');
    el.textContent = Math.round(amount);
    el.style.left = x + (Math.random() - 0.5) * 30 + 'px';
    el.style.top = y + 'px';
    this.el.dmg.appendChild(el);
    while (this.el.dmg.children.length > 14) this.el.dmg.firstChild.remove();
    setTimeout(() => el.remove(), 800);
  }

  /** Screen-space juice: speed lines while boosting, white-out from close blasts. */
  screenFx(speedLines, flash) {
    this.el.speedfx.style.opacity = speedLines.toFixed(2);
    this.el.flashfx.style.opacity = flash.toFixed(2);
  }

  /** Lock-on reticle over the car the next rocket will chase (screen pixels, already unscaled). */
  reticle(at, name, metres, progress = 1) {
    const el = this.el.reticle;
    if (!at) { el.hidden = true; this.reticleFor = ''; this.wasLocked = false; return; }
    if (this.reticleFor !== name) { this.reticleFor = name; this.wasLocked = false; el.classList.remove('acquire'); void el.offsetWidth; el.classList.add('acquire'); }
    const locked = progress >= 1;
    // One flash of the whole reticle on the frame the lock goes solid.
    if (locked && !this.wasLocked) { el.classList.remove('snap'); void el.offsetWidth; el.classList.add('snap'); }
    this.wasLocked = locked;
    el.hidden = false;
    el.classList.toggle('locked', locked);
    el.classList.toggle('off', !!at.off);
    const size = at.off ? 64 : Math.max(60, Math.min(150, 3400 / Math.max(12, metres)));
    el.style.transform = `translate(${at.x}px, ${at.y}px)`;
    el.style.setProperty('--size', size + 'px');
    el.style.setProperty('--angle', (at.angle || 0) + 'rad');
    // Progress ring fills as the lock builds; the brackets close in from wide to tight.
    this.el.reticleArc.style.strokeDashoffset = String(295.3 * (1 - Math.min(1, progress)));
    this.el.reticleBrackets.style.transform = `scale(${1.55 - 0.55 * Math.min(1, progress)})`;
    setText(this.el.reticleText, locked ? `${t('locked')} · ${name} · ${Math.round(metres)} m` : `${t('locking')} ${Math.round(progress * 100)}% · ${name}`);
  }

  /** Rocket HUD: who the next rocket will chase, and whether one is chasing you. */
  rocketStatus(lockName, incoming, hunterName = '', threat = 0) {
    this.el.lock.hidden = true; // the reticle itself now carries the lock information
    this.el.incoming.hidden = !incoming;
    if (incoming) setText(this.el.incoming, '⚠ ' + t('incoming'));
    // Someone is locking on to us: who, and how close their lock is.
    const show = !!hunterName && !incoming;
    this.el.threat.hidden = !show;
    if (show) {
      this.el.threat.classList.toggle('solid', threat >= 1);
      setText(this.el.threatText, (threat >= 1 ? t('lockedOnYou') : t('lockingYou')) + ' · ' + hunterName);
      this.el.threatBar.style.width = Math.round(Math.min(1, threat) * 100) + '%';
    }
  }

  show() { this.root.hidden = false; }
  hide() { this.root.hidden = true; }

  /** Per-frame values. `speed` is the local car's speed in world units/s. */
  update(speed, boosting, drift = 0) {
    const { state, el } = this;
    const car = myCar(state), info = myInfo(state), me = state.me;
    if (!car || !info) return;
    this.frame++;

    setText(el.speed, String(Math.round(speed * 3.6)));
    // 270° dial, full at 260 km/h.
    const arc = Math.round(Math.min(1, (speed * 3.6) / 260) * 245);
    if (arc !== this.arc) { this.arc = arc; el.dial.style.strokeDasharray = arc + ' 327'; }
    el.speedo.classList.toggle('boost', boosting);
    el.hp.style.width = Math.max(0, (car.hp / info.maxHp) * 100) + '%';
    setText(el.hpText, Math.max(0, car.hp) + ' / ' + info.maxHp);
    el.shWrap.style.display = info.shieldMax ? '' : 'none';
    if (info.shieldMax) el.sh.style.width = (car.shield / info.shieldMax) * 100 + '%';
    el.nitro.style.width = car.nitro * 100 + '%';
    const locked = this.nitroLocked;
    el.nitroWrap.classList.toggle('locked', locked);
    setText(el.nitroText, locked ? t('nitroReloading') : t('nitro'));
    // Gun gauge: barrel heat for rotary guns, charge for the railgun.
    const gun = GUNS[me.buff] || GUNS.vulcan, gauge = gun.heat ? me.heat : gun.charge ? Math.min(1, me.charge / gun.charge) : 0;
    el.heatWrap.style.display = gun.heat || gun.charge ? '' : 'none';
    el.heat.style.width = gauge * 100 + '%';
    el.heatWrap.classList.toggle('over', !!me.overheated);
    el.heatWrap.classList.toggle('charge', !!gun.charge);
    el.drift.style.width = drift * 100 + '%';
    el.driftWrap.classList.toggle('charged', drift > 0.3);
    el.xp.style.width = Math.min(100, (me.xp / me.need) * 100) + '%';
    setText(el.lvl, t('level') + ' ' + me.lvl);
    setText(el.xpText, me.xp + ' / ' + me.need + ' XP');
    setText(el.time, formatTime(state.raceTime));

    if (this.frame % 6 === 0) this.slow(car, info);
    if (this.frame % 2 === 0) this.minimap.draw(state);
    this.picker.update();
  }

  slow(car, info) {
    const { state, el } = this;
    for (const node of this.labels) setText(node, t(node.dataset.l));
    setHtml(el.pos, `${info.place}<small>/${state.roster.size}</small>`);
    setHtml(el.lap, `${Math.min(LAPS, info.lap + 1)}<small>/${LAPS}</small>`);

    // Timing tower: gap to the leader in metres along the lap, like a broadcast interval column.
    const leader = state.order[0], spacing = this.spacing;
    setHtml(el.board, state.order.map((c, i) => {
      const live = state.cars.get(c.id);
      const dead = live && !(live.flags & CAR_FLAG.ALIVE);
      const gap = c.fin ? t('finishedShort') : i === 0 ? t('leader') : leader && c.pr != null ? '+' + Math.max(0, Math.round((leader.pr - c.pr) * spacing)) + ' m' : '';
      return `<div class="trow ${c.id === state.myId ? 'me' : ''} ${dead ? 'dead' : ''}">
        <span class="pos num">${c.place}</span><span class="dot" style="color:${CAR_COLORS[c.color]}"></span>
        <span class="nm">${esc(c.name)}</span><span class="gap num">${gap}</span><span class="kl num">${c.kills ? c.kills + '✕' : ''}</span></div>`;
    }).join(''));

    const up = state.me.up, me = state.me;
    const slot = (key, icon, tier, cooldown, total) => `
      <div class="slot ${tier ? (cooldown > 0 ? '' : 'ready') : 'locked'}">
        <span class="key">${key}</span>${tier ? `<span class="tier">${'I'.repeat(tier)}</span>` : ''}<span class="ic">${icon}</span>
        ${tier && cooldown > 0 ? `<i class="cool" style="height:${Math.min(100, (cooldown / total) * 100)}%"></i>` : ''}</div>`;
    setHtml(el.slots,
      `<div class="slot ready gun ${me.buff !== 'vulcan' ? 'hot ' + me.buff : ''}"><span class="key">SPACE</span><span class="tier">${'I'.repeat(1 + (up.mg_damage || 0))}</span><span class="ic">${GUN_ICONS[me.buff] || '⁍'}</span>${me.buff !== 'vulcan' ? `<span class="oc num">${Math.ceil(me.buffTime)}</span><i class="buff" style="width:${Math.min(100, (me.buffTime / (BUFF_TIME[me.buff] || 1)) * 100)}%"></i>` : ''}</div>`
      + slot('E', UPGRADES.rockets.icon, up.rockets || 0, me.cdr, WEAPONS.rocket.cooldown[up.rockets || 0])
      + slot('Q', UPGRADES.mines.icon, up.mines || 0, me.cdm, WEAPONS.mine.cooldown[(up.mines || 1) - 1])
      + slot('AUTO', UPGRADES.tesla.icon, up.tesla || 0, 0, 1));

    const pool = state.pool, staked = state.me.staked;
    el.slip.hidden = !staked || state.phase !== PHASE.RACE;
    if (!el.slip.hidden) setHtml(el.slip, `<span>${t('prize')}<b class="num">${pool.prize.toLocaleString('en-US')}</b></span><span class="tag demo">${t('demo')}</span>`);
  }

  /** Big centre-screen message (countdown digits, wrecked notice). Empty string clears it. */
  center(big, sub = '') {
    setHtml(this.el.center, big || sub ? `${big ? `<div class="big" data-k="${esc(big)}">${esc(big)}</div>` : ''}${sub ? `<div class="sub">${esc(sub)}</div>` : ''}` : '');
  }
}
