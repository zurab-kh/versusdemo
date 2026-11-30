/**
 * Serverless transport for the hosted (claude.ai Artifact) build.
 *
 * There is no WebSocket server there, so one player's tab HOSTS the match: it runs the very same
 * authoritative Room the Node server runs, and other players reach it through the platform's
 * real-time "room" channel. Whoever opens the game first becomes the host; everyone else joins
 * as a guest. With no channel available the host simply plays alone against bots.
 *
 * It exposes the same interface as Connection.js, so Game.js does not care which one it gets.
 */
import { DT } from '@shared/constants.js';
import { C, S, EV } from '@shared/protocol.js';
import { sanitizeName } from '@shared/names.js';
import { clamp } from '@shared/math.js';
import { Room } from '../../../server/rooms/Room.js';

/** Channel topics. Every one must be opened to the "interact" level when publishing. */
export const TOPIC = Object.freeze({ INPUT: 'i', CONTROL: 'c', SNAPSHOT: 's', ROSTER: 'r', DIRECT: 'd' });

const MAX_PAYLOAD = 3800;        // the channel refuses messages over 4 KiB
const HOST_SEND_MS = 100;        // 10 snapshots/s to guests
const GUEST_SEND_MS = 50;        // 20 input batches/s to the host
const INPUT_REDUNDANCY = 8;      // each batch repeats recent inputs, so a dropped message is harmless
const encoder = new TextEncoder();
const bytes = (value) => encoder.encode(JSON.stringify(value)).length;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Ask for the channel as early as possible: the platform can take a few seconds to answer.
const channelReady = (async () => {
  try { return window.claude?.use ? await window.claude.use('room') : null; } catch { return null; }
})();

/** Default channel: the claude.ai real-time room of everyone viewing the page. */
async function openPlatformRoom(name) {
  const lobby = await Promise.race([channelReady, wait(4000).then(() => null)]);
  if (!lobby) return null;
  return Promise.race([lobby.join(name), wait(6000).then(() => null)]);
}

export class SessionTransport {
  /**
   * @param options.openChannel  async (name) → channel | null. A channel offers emit/on, peers,
   *                             onPeers, presence and leave (see PeerChannel.js for another one).
   * @param options.botFill      seats the hosted room tops up with bots (0 = humans only)
   */
  constructor({ openChannel = openPlatformRoom, botFill } = {}) {
    this.openChannelWith = openChannel;
    this.botFill = botFill;
    this.handlers = new Map();
    this.ping = 0;
    this.onClose = () => {};
    this.mode = null;            // 'host' | 'guest'
    this.interpDelay = 0.1;
    this.timers = [];
  }

  on(type, fn) { this.handlers.set(type, fn); return this; }
  get open() { return this.mode !== null; }
  dispatch(message) { const handler = this.handlers.get(message.t); if (handler) handler(message); }

  async connect(code, hello) {
    this.code = code || 'main';
    this.hello = { name: sanitizeName(hello.name), bal: hello.bal };
    this.channel = await this.openChannel('wl-' + this.code);
    const host = this.channel ? await this.findHost() : null;
    if (host) this.startGuest(host); else this.startHost();
  }

  async openChannel(name) {
    try { return await this.openChannelWith(name); }
    catch (error) {
      // A channel that exists but cannot be reached is a failed connect, not a solo game.
      if (error && error.fatal) throw error;
      return null;
    }
  }

  /** Give the room a moment to report who is here, then look for a running host. */
  async findHost() {
    const channel = this.channel;
    channel.presence({ host: false, n: this.hello.name }).catch(() => {});
    // Some channels already know their role (first peer in a room hosts).
    if (channel.role === 'host') return null;
    if (channel.role === 'guest') return this.currentHost();
    for (let i = 0; i < 8; i++) {
      await wait(250);
      const host = this.currentHost();
      if (host) return host;
    }
    return null;
  }

  currentHost() {
    const hosts = this.channel.peers().filter((p) => !p.sameTab && p.presence && p.presence.host === true);
    return hosts.sort((a, b) => (a.peer < b.peer ? -1 : 1))[0] || null;
  }

  myPeer() {
    return this.channel?.peers().find((p) => p.sameTab)?.peer;
  }

  every(ms, fn) { this.timers.push(setInterval(fn, ms)); }

  close() {
    if (this.mode === null) return;
    this.mode = null;
    this.timers.forEach(clearInterval);
    this.timers.length = 0;
    (this.unsubscribe || []).forEach((off) => off());
    this.channel?.leave?.().catch(() => {});
    this.channel = null;
    this.onClose();
  }

  send(message) {
    if (this.mode === 'host') this.room.handle(this.local, message);
    else if (this.mode === 'guest') this.guestSend(message);
  }

  // ── Host: run the authoritative room in this tab ──────────────────────────

  startHost() {
    this.mode = 'host';
    this.interpDelay = 0.1;
    this.room = new Room(this.code, Date.now(), this.botFill === undefined ? {} : { botFill: this.botFill });
    this.remotes = new Map();
    this.backlog = [];
    this.lastSnapshot = null;
    this.rosterText = '';
    this.flushes = 0;
    this.nextPlayerId = 2;

    // The host's own player talks to the room through a JSON round-trip, exactly like the wire.
    this.local = {
      id: 1, name: this.hello.name, balance: this.walletOf(this.hello.bal), carId: 0, room: this.room,
      send: (message) => {
        const copy = JSON.parse(JSON.stringify(message));
        if (copy.t === S.SNAPSHOT) { this.lastSnapshot = copy; if (this.remotes.size) this.backlog.push(...copy.e); }
        this.dispatch(copy);
      },
      sendRaw: (text) => { this.rosterText = text; this.dispatch(JSON.parse(text)); },
    };
    this.room.join(this.local);

    let last = performance.now(), acc = 0;
    this.every(8, () => {
      const now = performance.now();
      acc += Math.min(0.5, (now - last) / 1000);
      last = now;
      while (acc >= DT) { acc -= DT; this.room.tick(); }
    });

    const channel = this.channel;
    if (!channel) return;
    channel.presence({ host: true, n: this.hello.name }).catch(() => {});
    this.unsubscribe = [
      channel.on(TOPIC.CONTROL, (msg) => this.onControl(msg)),
      channel.on(TOPIC.INPUT, (msg) => this.onInputs(msg)),
      channel.onPeers((change) => {
        for (const peer of change.left) this.dropRemote(peer.peer);
        // Two tabs raced to host: the one with the smaller label keeps the match.
        const rival = this.currentHost(), mine = this.myPeer();
        if (rival && mine && rival.peer < mine) this.close();
      }),
    ];
    this.every(channel.sendInterval || HOST_SEND_MS, () => this.flush());
  }

  walletOf(raw) {
    const balance = clamp(Math.floor(Number(raw)) || 1000, 0, 1_000_000);
    return balance < 10 ? 1000 : balance;
  }

  direct(peer, message) {
    this.channel.emit(TOPIC.DIRECT, { to: peer, m: message }).catch(() => {});
  }

  onControl(msg) {
    if (msg.sameTab) return;
    const message = msg.data && msg.data.m;
    if (!message || typeof message.t !== 'string') return;
    let player = this.remotes.get(msg.peer);

    if (message.t === C.HELLO) {
      if (!player) {
        const peer = msg.peer;
        player = {
          id: this.nextPlayerId++, name: sanitizeName(message.name), balance: this.walletOf(message.bal), carId: 0, room: this.room,
          me: null,
          send: (out) => { if (out.t === S.SNAPSHOT) player.me = out.me; else this.direct(peer, JSON.parse(JSON.stringify(out))); },
          sendRaw: () => {},
        };
        if (this.room.isFull || !this.room.join(player)) { this.direct(peer, { t: S.ERROR, code: 'room-full' }); return; }
        this.remotes.set(peer, player);
      } else {
        // Their welcome was lost: say it again.
        this.direct(msg.peer, { t: S.WELCOME, id: player.carId, room: this.code, track: this.room.world.track.id, bal: player.balance });
      }
      return;
    }
    if (player && message.t !== C.INPUT && message.t !== C.PING) this.room.handle(player, message);
  }

  onInputs(msg) {
    const player = this.remotes.get(msg.peer);
    const batch = msg.data && msg.data.a;
    if (!player || !Array.isArray(batch) || batch.length > 16) return;
    for (const cmd of batch) if (cmd && typeof cmd === 'object') this.room.handle(player, { t: C.INPUT, q: cmd.q, th: cmd.th, st: cmd.st, f: cmd.f });
  }

  dropRemote(peer) {
    const player = this.remotes.get(peer);
    if (!player) return;
    this.remotes.delete(peer);
    this.room.leave(player);
  }

  /** One combined snapshot for all guests, trimmed to fit the channel's size limit. */
  flush() {
    if (!this.remotes.size || !this.lastSnapshot) return;
    const { me: _host, e: _events, ...world } = this.lastSnapshot;
    const selves = {};
    for (const [peer, player] of this.remotes) {
      if (!player.me || !player.me.id) continue;
      const me = { ...player.me };
      me.s = me.s.map((v) => Math.round(v * 1000) / 1000);
      selves[peer] = me;
    }
    const data = { ...world, e: this.backlog, me: selves };
    this.backlog = [];
    if (bytes(data) > MAX_PAYLOAD) data.e = data.e.filter((event) => event[0] !== EV.SHOT && event[0] !== EV.HIT);
    if (bytes(data) > MAX_PAYLOAD) data.e = [];
    this.channel.emit(TOPIC.SNAPSHOT, data).catch(() => {});
    if (this.flushes++ % 3 === 0 && this.rosterText) this.channel.emit(TOPIC.ROSTER, JSON.parse(this.rosterText)).catch(() => {});
  }

  // ── Guest: play in somebody else's hosted room ────────────────────────────

  startGuest(host) {
    this.mode = 'guest';
    this.interpDelay = this.channel.sendInterval ? 0.14 : 0.24;
    this.hostPeer = host.peer;
    this.recent = [];
    this.dirty = false;
    this.welcomed = false;
    const channel = this.channel;
    const fromHost = (msg) => msg.peer === this.hostPeer && msg.data && typeof msg.data === 'object';

    this.unsubscribe = [
      channel.on(TOPIC.SNAPSHOT, (msg) => {
        if (!fromHost(msg) || !this.welcomed) return;
        const me = msg.data.me && msg.data.me[this.myPeer()];
        if (me) this.dispatch({ ...msg.data, t: S.SNAPSHOT, me });
      }),
      channel.on(TOPIC.ROSTER, (msg) => { if (fromHost(msg) && this.welcomed) this.dispatch({ ...msg.data, t: S.ROSTER }); }),
      channel.on(TOPIC.DIRECT, (msg) => {
        if (!fromHost(msg) || msg.data.to !== this.myPeer() || !msg.data.m || typeof msg.data.m.t !== 'string') return;
        if (msg.data.m.t === S.WELCOME) this.welcomed = true;
        this.dispatch(msg.data.m);
        if (msg.data.m.t === S.ERROR && msg.data.m.code === 'room-full') this.close();
      }),
      channel.onPeers((change) => { if (change.left.some((p) => p.peer === this.hostPeer)) this.close(); }),
    ];

    const hello = () => channel.emit(TOPIC.CONTROL, { m: { t: C.HELLO, ...this.hello } }).catch(() => {});
    hello();
    this.every(1000, () => { if (!this.welcomed) hello(); });
    this.every(GUEST_SEND_MS, () => {
      if (!this.dirty) return;
      this.dirty = false;
      channel.emit(TOPIC.INPUT, { a: this.recent }).catch(() => {});
    });
  }

  guestSend(message) {
    if (message.t === C.PING) return;
    if (message.t === C.INPUT) {
      this.recent.push({ q: message.q, th: message.th, st: message.st, f: message.f });
      if (this.recent.length > INPUT_REDUNDANCY) this.recent.shift();
      this.dirty = true;
      return;
    }
    this.channel.emit(TOPIC.CONTROL, { m: message }).catch(() => {});
  }
}
