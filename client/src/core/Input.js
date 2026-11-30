import { INPUT } from '@shared/constants.js';

const OPPOSITE = { KeyA: 'KeyD', KeyD: 'KeyA', ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft', KeyW: 'KeyS', KeyS: 'KeyW', ArrowUp: 'ArrowDown', ArrowDown: 'ArrowUp' };
const GAME_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyQ', 'KeyF', 'KeyG', 'ControlLeft']);

/** Keyboard + mouse sampling. Steering is smoothed so taps give fine corrections. */
export class Input {
  constructor(target = window) {
    this.held = new Set();
    this.mouseFire = false;
    this.steer = 0;
    this.handlers = new Map();
    /** Set by the game on phones/tablets: TouchControls state plus auto-throttle and auto-fire. */
    this.touch = null;
    this.autoFire = false;

    target.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      if (OPPOSITE[e.code]) this.held.delete(OPPOSITE[e.code]);
      const handler = this.handlers.get(e.code);
      if (handler) handler(e);
    });
    target.addEventListener('keyup', (e) => this.held.delete(e.code));
    const clear = () => { this.held.clear(); this.mouseFire = false; };
    target.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    const stage = document.getElementById('stage');
    stage.addEventListener('mousedown', (e) => { if (e.button === 0 && !this.touch) this.mouseFire = true; });
    target.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseFire = false; });
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Register a one-shot key press handler (menus, upgrade picks, mute…). */
  onPress(code, fn) { this.handlers.set(code, fn); }

  /** Sample the current frame of driving input in wire format. */
  sample(dt) {
    const h = this.held;
    const pad = this.touch;
    let th = (h.has('KeyW') || h.has('ArrowUp') ? 1 : 0) - (h.has('KeyS') || h.has('ArrowDown') ? 1 : 0);
    let want = (h.has('KeyD') || h.has('ArrowRight') ? 1 : 0) - (h.has('KeyA') || h.has('ArrowLeft') ? 1 : 0);
    if (pad) {
      // Touch: the car drives itself forward; the brake button slows, then reverses.
      if (th === 0) th = pad.brake ? -1 : 1;
      if (want === 0) want = (pad.right ? 1 : 0) - (pad.left ? 1 : 0);
    }
    const rate = want === 0 ? 7 : 4.5;
    this.steer += Math.max(-rate * dt, Math.min(rate * dt, want - this.steer));

    let f = 0;
    if (h.has('Space') || this.mouseFire || pad?.fire || (pad && this.autoFire)) f |= INPUT.FIRE;
    if (h.has('ShiftLeft') || h.has('ShiftRight') || pad?.nitro) f |= INPUT.NITRO;
    if (h.has('ControlLeft') || h.has('KeyF') || pad?.drift) f |= INPUT.HANDBRAKE;
    if (h.has('KeyE') || pad?.rocket) f |= INPUT.ROCKET;
    if (h.has('KeyQ') || pad?.mine) f |= INPUT.MINE;
    return { th, st: Math.round(this.steer * 100) / 100, f };
  }
}
