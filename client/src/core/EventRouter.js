import { CAR_COLORS, LAPS } from '@shared/constants.js';
import { EV } from '@shared/protocol.js';
import * as THREE from 'three';
import { BUFF_TIME, GUN_IDS } from '@shared/garage/loadout.js';
import { t } from './i18n.js';
import { toast } from '../ui/dom.js';

/** Tracer rounds burn the same warm white for everyone, like the real thing. */
const TRACER = new THREE.Color(1, 0.82, 0.5);
const colorCache = new Map();
const colorOf = (hex) => colorCache.get(hex) || (colorCache.set(hex, new THREE.Color(hex)), colorCache.get(hex));

/**
 * Turns server gameplay events into feedback: effects, sound, toasts, damage numbers and
 * kill-feed entries. Keeping this in one place means gameplay code never has to know about
 * presentation.
 */
export class EventRouter {
  constructor({ state, renderer, audio, hud }) {
    this.state = state;
    this.renderer = renderer;
    this.fx = renderer.effects;
    this.audio = audio;
    this.hud = hud;
    this.focus = { x: 0, z: 0 };
    this.lastHurt = 0;
    /** Damage dealt by the local player, batched per victim so numbers stay readable. */
    this.dealt = new Map();
  }

  setFocus(x, z) { this.focus.x = x; this.focus.z = z; }
  distance(x, z) { return Math.hypot(x - this.focus.x, z - this.focus.z); }
  volume(x, z) { return Math.max(0, 1 - this.distance(x, z) / 170); }

  handle(events) {
    const { state, fx, audio } = this;
    const me = state.myId;
    for (const e of events) {
      switch (e[0]) {
        case EV.SHOT: {
          const info = state.roster.get(e[1]);
          const gun = GUN_IDS[e[7]] || 'vulcan';
          const shooter = this.renderer.cars.get(e[1]);
          fx.shot(e[2], e[3], e[4], e[5], TRACER, e[6] !== 0, e[1] === me, gun, shooter ? shooter.spec.muzzle[1] + shooter.lift : 1.25);
          audio.shot(e[1] === me ? 0.8 : this.volume(e[2], e[3]) * 0.6, gun);
          if (e[1] === me && gun !== 'vulcan') fx.shake = Math.max(fx.shake, gun === 'rail' ? 0.22 : 0.1);
          if (e[1] === me && e[6]) audio.hit();
          break;
        }
        case EV.ZAP: {
          const a = state.cars.get(e[1]), b = state.cars.get(e[2]);
          if (a && b) { fx.lightning(a.x, a.z, b.x, b.z, colorOf('#8fe8ff')); audio.zap(this.volume(a.x, a.z)); }
          break;
        }
        case EV.BOOM:
          fx.explosion(e[1], e[2], e[3], this.distance(e[1], e[2]));
          audio.explosion(this.volume(e[1], e[2]));
          break;
        case EV.RAM:
          fx.crash(e[1], e[2], e[3]);
          audio.crash(this.volume(e[1], e[2]) * (0.5 + e[3]));
          break;
        case EV.HIT:
          this.renderer.cars.hit(e[1]);
          if (e[1] === me) this.hurt();
          else if (e[3] === me) this.dealt.set(e[1], (this.dealt.get(e[1]) || 0) + e[2]);
          break;
        case EV.KILL: {
          const killer = state.roster.get(e[1]), victim = state.roster.get(e[2]);
          this.hud.feed.add(killer, victim, e[3]);
          if (e[2] === me) toast(killer ? t('wreckedBy', { name: killer.name }) : t('wrecked'), 'pink');
          else if (e[1] === me && victim) toast(t('youKilled', { name: victim.name }), 'gold');
          break;
        }
        case EV.PICKUP: {
          const car = state.cars.get(e[1]);
          if (car) fx.pickup(car.x, car.z);
          if (e[1] === me) {
            const gun = GUN_IDS[e[4]];
            if (e[3] === 2 && gun) toast(t('buff_' + gun, { n: BUFF_TIME[gun] }), 'gold');
            else toast(t(e[3] === 1 ? 'crateNitro' : 'repaired'), e[3] === 1 ? 'cyan' : 'green');
            audio.pickup();
          }
          break;
        }
        case EV.LEVEL: {
          const car = state.cars.get(e[1]);
          if (car) fx.levelUp(car.x, car.z);
          if (e[1] === me) audio.levelUp(); // the upgrade cards themselves announce the level
          break;
        }
        case EV.DRIFT: {
          const car = state.cars.get(e[1]);
          if (car) fx.nitroKick(car.x, car.z);
          if (e[1] === me) audio.play('nitro', 0.5, 1.25);
          break;
        }
        case EV.OVERHEAT:
          if (e[1] === me) { toast(t('overheat'), 'pink'); audio.zap(0.5); }
          break;
        case EV.STREAK: {
          const info = state.roster.get(e[1]);
          if (e[1] === me) toast(t('streak', { n: e[2] }), 'gold');
          break;
        }
        case EV.UPGRADE:
          if (e[1] === me) audio.upgrade();
          break;
        case EV.LAP:
          if (e[1] === me) toast(e[2] >= LAPS ? t('finalLap') : t('lapN', { n: e[2] }), 'cyan');
          break;
        case EV.FINISH: {
          const car = state.cars.get(e[1]);
          if (car) fx.confetti(car.x, car.z);
          if (e[1] === me) { toast(t('finished', { place: e[2] }), 'gold'); audio.levelUp(); }
          break;
        }
      }
    }
    this.flushDamageNumbers();
  }

  /** Pop one number per victim for everything the local player landed in this snapshot. */
  flushDamageNumbers() {
    for (const [id, amount] of this.dealt) {
      const car = this.state.cars.get(id);
      const at = car && this.renderer.toScreen(car.x, 3, car.z);
      if (at) this.hud.damageNumber(at.x / this.hud.scale(), at.y / this.hud.scale(), amount);
    }
    this.dealt.clear();
  }

  hurt() {
    const now = performance.now();
    if (now - this.lastHurt < 120) return;
    this.lastHurt = now;
    this.audio.hurt();
    this.hud.hurt();
    this.fx.shake = Math.max(this.fx.shake, 0.18);
  }
}
