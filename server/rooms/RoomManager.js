import { DT } from '../../shared/constants.js';
import { Room } from './Room.js';
import { config } from '../config.js';

const CODE = /^[a-zA-Z0-9_-]{1,24}$/;

/** Creates, finds and disposes rooms, and drives every room at a fixed timestep. */
export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.last = performance.now();
    this.acc = 0;
    this.timer = setInterval(() => this.pump(), 1000 * DT / 2);
  }

  /** Join the room named by an invite link, or matchmake into any public room with space. */
  assign(player, requested) {
    let room = null;
    if (requested && CODE.test(requested)) {
      room = this.rooms.get(requested) || this.create(requested);
    } else {
      room = [...this.rooms.values()].find((r) => r.public && !r.isFull) || this.create('pub-' + Math.random().toString(36).slice(2, 8), true);
    }
    if (room.isFull || !room.join(player)) return null;
    player.room = room;
    return room;
  }

  create(code, isPublic = false) {
    const room = new Room(code, Date.now(), { ...(config.lobbySeconds ? { lobbySeconds: config.lobbySeconds } : {}), testUpgrades: config.testUpgrades });
    room.public = isPublic;
    this.rooms.set(code, room);
    return room;
  }

  release(player) {
    const room = player.room;
    if (!room) return;
    room.leave(player);
    player.room = null;
    if (room.humanCount === 0) this.rooms.delete(room.code);
  }

  pump() {
    const now = performance.now();
    this.acc += Math.min(0.25, (now - this.last) / 1000) * config.simSpeed;
    this.last = now;
    while (this.acc >= DT) {
      this.acc -= DT;
      for (const room of this.rooms.values()) room.tick();
    }
  }

  stats() {
    return { rooms: this.rooms.size, players: [...this.rooms.values()].reduce((n, r) => n + r.humanCount, 0) };
  }

  close() { clearInterval(this.timer); }
}
