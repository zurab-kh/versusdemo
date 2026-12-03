import { CAR_FLAG, DT, PHASE, INPUT, TIMING } from '@shared/constants.js';
import { C, S } from '@shared/protocol.js';
import { getTrack } from '@shared/track/track.js';
import { computeStats } from '@shared/progression/stats.js';
import { Settings } from '../ui/Settings.js';
import { CHASSIS, GUNS } from '@shared/garage/loadout.js';
import { WEAPONS } from '@shared/combat/weapons.js';
import { wrapAngle } from '@shared/math.js';
import { createGameState, myCar, myInfo } from './GameState.js';
import { Input } from './Input.js';
import { EventRouter } from './EventRouter.js';
import { t } from './i18n.js';
import { SnapshotBuffer } from '../net/SnapshotBuffer.js';
import { Prediction } from '../net/Prediction.js';
import { Renderer } from '../render/Renderer.js';
import { AudioEngine } from '../audio/AudioEngine.js';
import { Menu } from '../ui/Menu.js';
import { Lobby } from '../ui/Lobby.js';
import { Hud } from '../ui/Hud.js';
import { Results } from '../ui/Results.js';
import { $, toast } from '../ui/dom.js';
import { TouchControls, isTouchDevice } from '../ui/TouchControls.js';

const BALANCE_KEY = 'wreckline.balance';

/** Application root: wires networking, prediction, rendering, audio and UI into one loop. */
export class Game {
  /**
   * @param transport  Connection (WebSocket server) or SessionTransport (hosted in a browser tab)
   * @param embedded   true when running as a hosted page without its own URL/query string
   */
  constructor({ transport, assets, embedded = false }) {
    this.embedded = embedded;
    this.assets = assets;
    this.track = getTrack();
    this.state = createGameState();
    this.input = new Input();
    this.audio = new AudioEngine();
    this.conn = transport;
    this.buffer = new SnapshotBuffer();
    this.prediction = new Prediction(this.track);
    this.audio.setSamples(assets.sounds);
    // Music is the largest file; it streams in after the game is already playable.
    assets.loadSound('music').then(() => this.audio.setSamples(assets.sounds));
    this.renderer = new Renderer($('#stage'), this.track, assets);
    this.zoneId = '';
    this.rocketIds = new Set();
    this.incoming = false;
    this.lastWarned = 0;
    this.stats = computeStats({});
    this.statsKey = '';
    this.eyeNear = {};
    this.lastInput = 0;
    this.lastNitroWarn = 0;
    this.lastLockBeep = 0;
    this.lastThreatBeep = 0;
    this.acc = 0;
    this.last = performance.now();
    this.view = { x: 0, z: 0, h: 0, y: 0 };
    this.lastCountdown = -1;
    this.goUntil = 0;

    const ctx = { state: this.state, audio: this.audio, actions: this.actions(), embedded };
    this.menu = new Menu($('#menu'), { onPlay: (name, room) => this.connect(name, room), audio: this.audio, embedded });
    this.lobby = new Lobby($('#lobby'), ctx);
    this.hud = new Hud($('#hud'), ctx, this.track);
    this.results = new Results($('#results'), ctx);
    this.settings = new Settings({ audio: this.audio, quality: this.renderer.quality });
    this.events = new EventRouter({ state: this.state, renderer: this.renderer, audio: this.audio, hud: this.hud });

    this.conn.on(S.WELCOME, (m) => this.onWelcome(m))
      .on(S.SNAPSHOT, (m) => this.onSnapshot(m))
      .on(S.ROSTER, (m) => this.onRoster(m))
      .on(S.RESULTS, (m) => this.onResults(m))
      .on(S.ERROR, (m) => this.onError(m));
    this.conn.onClose = () => this.onDisconnect();

    ['Digit1', 'Digit2', 'Digit3'].forEach((code, i) => this.input.onPress(code, () => ctx.actions.pick(i)));
    this.setupDevice();
    this.input.onPress('KeyM', () => this.audio.toggleMute());
    this.input.onPress('KeyG', () => toast(t('quality_' + this.renderer.quality.cycle()), 'cyan'));
    this.input.onPress('Enter', () => { if (this.state.connected && this.state.phase === PHASE.LOBBY) ctx.actions.start(); });
    window.addEventListener('pointerdown', () => this.audio.unlock(), { once: true });

    requestAnimationFrame((now) => this.frame(now));
  }

  /** Phone/tablet adaptation: on-screen controls, UI scaling and landscape play. */
  setupDevice() {
    const fit = () => {
      // The HUD is authored for 1280×720; scale it with the screen, within readable limits.
      const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
      const ui = Math.max(this.touch ? 0.62 : 0.7, Math.min(1.25, scale));
      document.documentElement.style.setProperty('--ui-scale', ui.toFixed(3));
      this.uiScale = ui;
    };
    this.touch = null;
    if (isTouchDevice()) {
      this.touch = new TouchControls();
      this.input.touch = this.touch.state;
      document.body.classList.add('touch');
      const prompt = document.createElement('div');
      prompt.id = 'rotate';
      prompt.innerHTML = `<div><b>⟳</b>${t('rotate')}</div>`;
      document.body.appendChild(prompt);
    }
    fit();
    window.addEventListener('resize', fit);
  }

  /** Best effort: fill the screen and hold landscape while racing on a handheld. */
  enterImmersive() {
    if (!this.touch) return;
    const root = document.documentElement;
    Promise.resolve(root.requestFullscreen?.()).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
    navigator.wakeLock?.request('screen').catch(() => {});
  }

  actions() {
    return {
      start: () => this.conn.send({ t: C.START }),
      send: (message) => this.conn.send(message),
      bet: (amt) => this.conn.send({ t: C.BET, amt }),
      pick: (i) => { if (this.state.me.choices?.[i]) this.conn.send({ t: C.PICK, i }); },
    };
  }

  // ── Networking ────────────────────────────────────────────────────────────

  connect(name, room) {
    this.enterImmersive();
    let bal = 0;
    try { bal = Number(localStorage.getItem(BALANCE_KEY)) || 0; } catch { /* ignore */ }
    return this.conn.connect(room, { name, bal }).then(() => {
      this.buffer.delay = this.conn.interpDelay || 0.1;
      // Hosted page without a real-time channel (any plain static host): a private match vs bots.
      this.state.solo = this.embedded && !this.conn.channel;
    });
  }

  onWelcome(msg) {
    const { state } = this;
    state.connected = true;
    state.myId = msg.id;
    state.room = msg.room;
    state.me.balance = msg.bal;
    this.buffer.reset();
    this.prediction.stop();
    this.menu.hide();
    this.applyPhaseUi();
  }

  onError(msg) {
    if (msg.code === 'room-full') { this.menu.show(); this.menu.setStatus(t('roomFull')); }
    else if (msg.code === 'bet-closed') toast(t('betClosed'), 'pink');
  }

  onDisconnect() {
    this.state.connected = false;
    this.prediction.stop();
    this.lobby.hide(); this.hud.hide(); this.results.hide();
    this.menu.show();
    this.menu.setStatus(t(this.embedded ? 'hostLeft' : 'disconnected'));
  }

  onRoster(msg) {
    const { state } = this;
    state.roster.clear();
    for (const car of msg.cars) state.roster.set(car.id, car);
    state.order = [...msg.cars].sort((a, b) => a.place - b.place);
    state.pool = msg.pool;
    state.ownerId = msg.owner;
  }

  onResults(msg) {
    this.state.results = msg;
    this.state.me.balance = msg.bal;
    this.results.show(msg);
    if (msg.slip) msg.slip.won ? this.audio.coin() : this.audio.lose();
  }

  onSnapshot(snap) {
    const { state } = this;
    this.buffer.push(snap, performance.now() / 1000);
    const previous = state.phase;
    state.phase = snap.ph; state.timer = snap.tm; state.raceTime = snap.rt;
    state.mines = snap.m; state.pads = snap.p; state.padKinds = snap.pk || 0;
    this.incoming = false;
    for (const r of snap.r) {
      if (r[4] === state.myId && r[5] !== state.myId) this.incoming = true;
      if (this.rocketIds.has(r[0])) continue;
      this.rocketIds.add(r[0]);
      this.audio.rocket(this.events.volume(r[1], r[2]));
    }
    if (this.rocketIds.size > 200) this.rocketIds.clear();

    const seen = new Set();
    for (const c of snap.c) {
      seen.add(c[0]);
      let car = state.cars.get(c[0]);
      if (!car) { car = { id: c[0], x: c[1], z: c[2], h: c[3], nitro: 1 }; state.cars.set(c[0], car); }
      car.vx = c[4]; car.vz = c[5]; car.hp = c[6]; car.shield = c[7]; car.flags = c[8]; car.steer = c[9] / 10;
    }
    for (const id of state.cars.keys()) if (!seen.has(id)) state.cars.delete(id);

    const me = snap.me;
    if (me && me.id) {
      state.myId = me.id;
      Object.assign(state.me, { xp: me.xp, need: me.need, lvl: me.lvl, choices: me.ch, pending: me.pend, up: me.up, cdr: me.cdr, cdm: me.cdm, balance: me.bal, staked: !!me.bet, buff: me.bf || 'vulcan', buffTime: me.bt || 0, streak: me.st || 0, heat: me.ht || 0, overheated: !!me.oh, charge: me.cg || 0 });
      try { localStorage.setItem(BALANCE_KEY, String(me.bal)); } catch { /* ignore */ }
      state.lock.id = me.lk ? me.lk[0] : 0; state.lock.progress = me.lk ? me.lk[1] : 0;
      state.lockedBy.id = me.lb ? me.lb[0] : 0; state.lockedBy.progress = me.lb ? me.lb[1] : 0;
      // Stats follow both the race upgrades and the garage loadout the server confirmed.
      const info = state.roster.get(me.id);
      const loadout = info && info.ch ? { ch: info.ch, gun: info.gun, tu: info.tu } : undefined;
      const key = JSON.stringify([me.up, loadout]);
      if (key !== this.statsKey) { this.statsKey = key; this.stats = computeStats(me.up, loadout); }

      const mine = state.cars.get(me.id);
      const drivable = snap.ph === PHASE.RACE && mine && (mine.flags & CAR_FLAG.ALIVE) && !(mine.flags & CAR_FLAG.FINISHED);
      if (drivable) this.prediction.reconcile(me.s, me.ack, this.stats);
      else { this.prediction.stop(); if (mine) mine.nitro = me.s[5]; }
    }

    if (previous !== state.phase) this.onPhase(previous, state.phase);
    if (snap.e.length) this.events.handle(snap.e);
  }

  // ── Phases & UI ───────────────────────────────────────────────────────────

  onPhase(from, to) {
    if (to === PHASE.RACE) { this.goUntil = performance.now() + 1100; this.audio.beep(true); }
    if (to === PHASE.LOBBY) { this.hud.feed.clear(); this.state.results = null; }
    if (to === PHASE.COUNTDOWN && this.state.connected) toast(t('anteUp', { n: this.state.pool.buyIn }), 'gold');
    this.lastCountdown = -1;
    this.applyPhaseUi();
  }

  applyPhaseUi() {
    const { phase, connected } = this.state;
    if (!connected) return;
    phase === PHASE.LOBBY ? this.lobby.show() : this.lobby.hide();
    phase === PHASE.RACE || phase === PHASE.COUNTDOWN ? this.hud.show() : this.hud.hide();
    if (phase !== PHASE.RESULTS) this.results.hide();
    else if (this.state.results) this.results.show(this.state.results);
  }

  updateCenterMessage(car) {
    const { state, hud } = this;
    if (state.phase === PHASE.COUNTDOWN) {
      const n = Math.ceil(state.timer);
      if (n !== this.lastCountdown) { this.lastCountdown = n; if (n > 0) this.audio.beep(false); }
      hud.center(n > 0 ? String(n) : '');
    } else if (state.phase === PHASE.RACE && performance.now() < this.goUntil) hud.center(t('go'));
    else if (state.phase === PHASE.RACE && state.raceTime < TIMING.weaponsHot) {
      hud.center('', t('weaponsIn', { n: Math.ceil(TIMING.weaponsHot - state.raceTime) }));
      this.weaponsAnnounced = false;
    }
    else if (state.phase === PHASE.RACE && car && !(car.flags & CAR_FLAG.ALIVE)) hud.center('', t('wrecked') + ' · ' + t('respawning'));
    else {
      hud.center('');
      if (state.phase === PHASE.RACE && !this.weaponsAnnounced) { this.weaponsAnnounced = true; toast(t('weaponsHot'), 'pink'); }
    }
  }

  // ── Main loop ─────────────────────────────────────────────────────────────

  frame(nowMs) {
    requestAnimationFrame((n) => this.frame(n));
    // Up to a quarter second is simulated per frame, so a slow device stays in real time
    // (at a lower frame rate) instead of sliding into slow motion.
    const dt = Math.min(0.25, (nowMs - this.last) / 1000);
    this.last = nowMs;
    this.frameDt = dt;
    const now = nowMs / 1000;
    const { state, prediction } = this;

    // Fixed-rate input + prediction, decoupled from the display refresh rate.
    this.acc += dt;
    let input = null;
    while (this.acc >= DT) {
      this.acc -= DT;
      input = this.input.sample(DT);
      if (state.connected && state.phase === PHASE.RACE) {
        const cmd = prediction.step(input, this.stats);
        this.lastInput = input.f;
        this.conn.send({ t: C.INPUT, q: cmd.q, th: cmd.th, st: cmd.st, f: cmd.f });
      }
    }

    // Remote cars come from interpolated snapshots, the local car from prediction.
    this.buffer.sampleCars(now, (id, x, z, h, y) => {
      if (id === state.myId && prediction.active) return;
      const car = state.cars.get(id);
      if (car) { car.x = x; car.z = z; car.h = h; car.y = y; }
    });
    const car = myCar(state);
    if (car && prediction.active) {
      prediction.view(this.acc / DT, dt, this.view);
      car.x = this.view.x; car.z = this.view.z; car.h = this.view.h; car.y = this.view.y;
      car.vx = prediction.body.vx; car.vz = prediction.body.vz;
      car.nitro = prediction.body.nitro;
      car.steer = this.input.steer;
      if (prediction.body.boosting) car.flags |= CAR_FLAG.NITRO; else car.flags &= ~CAR_FLAG.NITRO;
    }

    this.updateCamera(car, dt);
    const speed = car ? Math.hypot(car.vx, car.vz) : 0;
    const racing = state.connected && state.phase === PHASE.RACE && car && (car.flags & CAR_FLAG.ALIVE);
    const slip = car ? Math.abs(-car.vx * Math.sin(car.h) + car.vz * Math.cos(car.h)) : 0;
    this.throttle = input ? input.th : this.throttle || 0;
    this.audio.engine(speed / this.stats.maxSpeed, this.throttle, !!(car && car.flags & CAR_FLAG.NITRO), !!racing, Math.max(0, (slip - 6) / 14));
    if (racing) this.announceZone();
    this.updateCombatHud(car, !!racing);

    if (state.connected) {
      if (state.phase === PHASE.LOBBY) this.lobby.update();
      else if (state.phase === PHASE.RESULTS) this.results.update();
      else { this.hud.update(speed, !!(car && car.flags & CAR_FLAG.NITRO), this.prediction.active ? this.prediction.body.drift : 0); this.updateCenterMessage(car); }
    }
    // Inside the tunnel daylight is gone: the renderer dims the sun and sky for whoever we follow.
    const eye = car || state.cars.values().next().value;
    if (eye) { this.track.nearest(eye.x, eye.z, this.eyeTi ?? -1, this.eyeNear); this.eyeTi = this.eyeNear.index; }
    this.renderer.setTunnel(eye ? this.track.zoneAt(this.eyeTi).id === 'tunnel' : false, dt);
    this.renderer.render(state, this.buffer, now, dt);
  }

  /** Rocket lock, incoming-missile warning and screen-space speed/blast effects. */
  updateCombatHud(car, racing) {
    const { state, hud } = this;
    const fx = this.renderer.effects;
    // The lock is the server's: it builds while the target is held in the pod's cone.
    const armed = racing && (state.me.up.rockets || 0) > 0;
    state.lockId = armed ? state.lock.id : 0;
    const progress = state.lockId ? state.lock.progress : 0;
    if (this.touch) {
      this.touch.show(racing);
      // Handhelds have no trigger finger to spare: fire whenever someone is in the sights.
      this.input.autoFire = racing && this.state.raceTime >= TIMING.weaponsHot && this.findLock(car, GUNS[state.me.buff].range, GUNS[state.me.buff].cone * 1.4) !== 0;
      if (racing) this.touch.setAvailable((state.me.up.rockets || 0) > 0 && state.me.cdr <= 0, (state.me.up.mines || 0) > 0 && state.me.cdm <= 0, !(this.prediction.active && this.prediction.body.nitroLock));
    }
    const lock = state.lockId ? state.roster.get(state.lockId) : null;
    const hunter = racing && state.lockedBy.id && state.lockedBy.progress > 0.25 ? state.roster.get(state.lockedBy.id) : null;
    hud.rocketStatus(lock ? lock.name : '', racing && this.incoming, hunter ? hunter.name : '', state.lockedBy.progress);
    const target = lock ? state.cars.get(state.lockId) : null;
    // Reticle: on the target, or pinned to the screen edge with an arrow when it is off-screen.
    // Edge markers keep clear of the timing tower (left) and the car cluster (right).
    const edgeX = Math.min(innerWidth * 0.3, 300 * hud.scale());
    const at = target && progress > 0.02 ? this.renderer.toScreenEdge(target.x, 1.3 + (target.y || 0), target.z, 90 * hud.scale(), edgeX) : null;
    const s = hud.scale();
    hud.reticle(at ? { x: at.x / s, y: at.y / s, off: at.off, angle: at.angle } : null, lock ? lock.name : '', target ? Math.hypot(target.x - car.x, target.z - car.z) : 0, progress);
    this.renderer.lockArc.update(car, target, progress, CHASSIS[myInfo(state)?.ch]?.pod);
    this.lockTones(progress, hunter ? state.lockedBy.progress : 0, racing);
    // Nitro lock-out: say so when the driver asks for boost that is not there.
    hud.nitroLocked = this.prediction.active && !!this.prediction.body.nitroLock;
    if (racing && hud.nitroLocked && (this.lastInput & INPUT.NITRO) && performance.now() - this.lastNitroWarn > 2500) {
      this.lastNitroWarn = performance.now();
      toast(t('nitroReloading'), 'cyan');
    }
    if (racing && this.incoming && performance.now() - this.lastWarned > 900) {
      this.lastWarned = performance.now();
      this.audio.play('lockon', 0.6);
    }
    const surge = racing && this.prediction.active && (this.prediction.body.boosting || this.prediction.body.pad > 0);
    hud.screenFx(surge ? 0.5 : 0, fx.flash);
    // Radial speed blur: a hint at full speed, strong while boosting.
    const speedRatio = car ? Math.hypot(car.vx, car.vz) / this.stats.maxSpeed : 0;
    this.renderer.setSpeedBlur(racing ? (surge ? 1 : Math.max(0, speedRatio - 0.7) * 1.1) : 0);
  }

  /**
   * Lock-on sound: a beep that quickens as the lock builds, a held high tone once it is solid.
   * Being locked by someone else gets its own lower, urgent warble.
   */
  lockTones(progress, threat, racing) {
    const now = performance.now();
    if (racing && progress > 0) {
      const locked = progress >= 1;
      const gap = locked ? 260 : 320 - progress * 230;
      if (now - this.lastLockBeep > gap) {
        this.lastLockBeep = now;
        this.audio.tone(locked ? 1480 : 880 + progress * 400, locked ? 0.2 : 0.05, locked ? 0.07 : 0.05, 'square');
      }
    }
    if (racing && threat > 0.25 && !this.incoming && now - this.lastThreatBeep > (threat >= 1 ? 380 : 700)) {
      this.lastThreatBeep = now;
      this.audio.tone(520, 0.09, 0.06, 'sawtooth', 420);
    }
  }

  /** Mirrors the server's rocket targeting so the reticle shows what a launch will chase. */
  findLock(me, lockRange, lockCone) {
    let best = 0, bestScore = Infinity;
    for (const other of this.state.cars.values()) {
      if (other.id === me.id || !(other.flags & CAR_FLAG.ALIVE) || other.flags & (CAR_FLAG.FINISHED | CAR_FLAG.PROTECTED)) continue;
      const dx = other.x - me.x, dz = other.z - me.z, dist = Math.hypot(dx, dz);
      if (dist > lockRange || dist < 0.5) continue;
      const off = Math.abs(wrapAngle(Math.atan2(dz, dx) - me.h));
      if (off > lockCone) continue;
      const score = off * 60 + dist;
      if (score < bestScore) { bestScore = score; best = other.id; }
    }
    return best;
  }

  /** Toast the district name when the local car crosses into a new zone. */
  announceZone() {
    const id = this.track.zoneAt(this.prediction.body.ti).id;
    if (id === this.zoneId || !this.prediction.active) return;
    this.zoneId = id;
  }

  updateCamera(car, dt) {
    const { state, renderer } = this;
    const chase = renderer.chase, shake = renderer.effects.shake;
    if (this.photo) {
      // Photo mode for art review and screenshots: park the camera on the racing line.
      const at = this.track.pointAt(this.photo.index, this.photo.lateral || 0);
      chase.snap = true;
      chase.setGround(this.track.elev[this.track.wrap(this.photo.index)], dt);
      chase.follow(at.x, at.z, at.h + (this.photo.yaw || 0), this.photo.zoom ?? 0.4, false, 0, dt);
      this.events.setFocus(at.x, at.z);
      return;
    }
    if (!state.connected || !car) {
      const start = this.track.pointAt(0);
      chase.setGround(this.track.elev[0], dt);
      chase.orbit(start.x, start.z, 60, 22, 0.12, dt);
      this.events.setFocus(start.x, start.z);
      return;
    }
    this.events.setFocus(car.x, car.z);
    const alive = (car.flags & CAR_FLAG.ALIVE) !== 0;
    chase.setGround(car.y ?? this.track.heightAt(car.x, car.z), dt);
    if (state.phase === PHASE.LOBBY) chase.orbit(car.x, car.z, 26, 9, 0.18, dt);
    else if (state.phase === PHASE.COUNTDOWN) chase.flyIn(car.x, car.z, car.h, 1 - Math.min(1, state.timer / 4), dt);
    else if (state.phase === PHASE.RESULTS) {
      const winner = state.cars.get(state.results?.winner) || car;
      chase.setGround(winner.y ?? this.track.heightAt(winner.x, winner.z), dt);
      chase.orbit(winner.x, winner.z, 15, 6, 0.4, dt);
    } else if (!alive) chase.orbit(car.x, car.z, 18, 8, 0.5, dt);
    else {
      const speed = Math.hypot(car.vx, car.vz);
      chase.follow(car.x, car.z, car.h, Math.min(1.3, speed / this.stats.maxSpeed), (car.flags & CAR_FLAG.NITRO) !== 0, shake, dt, car.steer);
    }
  }
}
