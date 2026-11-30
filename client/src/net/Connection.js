import { C, S } from '@shared/protocol.js';

/** Thin WebSocket wrapper: JSON framing, typed handlers and round-trip ping measurement. */
export class Connection {
  constructor() {
    this.socket = null;
    this.handlers = new Map();
    this.ping = 0;
    /** Snapshots arrive 30 times a second, so remote cars are drawn 75 ms in the past. */
    this.interpDelay = 0.075;
    this.onClose = () => {};
  }

  on(type, fn) { this.handlers.set(type, fn); return this; }

  connect(room, hello) {
    return new Promise((resolve, reject) => {
      const url = new URL('/ws', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      if (room) url.searchParams.set('room', room);
      const socket = new WebSocket(url);
      this.socket = socket;
      let opened = false;

      socket.onopen = () => {
        opened = true;
        this.send({ t: C.HELLO, ...hello });
        this.pingTimer = setInterval(() => this.send({ t: C.PING, c: performance.now() }), 2000);
        resolve();
      };
      socket.onmessage = (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.t === S.PONG) { this.ping = Math.round(performance.now() - msg.c); return; }
        const handler = this.handlers.get(msg.t);
        if (handler) handler(msg);
      };
      socket.onclose = () => {
        clearInterval(this.pingTimer);
        if (opened) this.onClose(); else reject(new Error('connect failed'));
      };
      socket.onerror = () => {};
    });
  }

  get open() { return this.socket && this.socket.readyState === WebSocket.OPEN; }
  send(message) { if (this.open) this.socket.send(JSON.stringify(message)); }
}
