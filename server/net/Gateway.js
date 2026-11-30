import { WebSocketServer } from 'ws';
import { C, S } from '../../shared/protocol.js';
import { DEMO_START_BALANCE } from '../../shared/constants.js';
import { clamp } from '../../shared/math.js';
import { sanitizeName } from '../../shared/names.js';
import { config } from '../config.js';

let nextPlayerId = 1;

/** WebSocket front door: handshakes connections into players and routes their messages. */
export function attachGateway(httpServer, rooms) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: config.maxMessageBytes });

  wss.on('connection', (socket, req) => {
    const requestedRoom = new URL(req.url, 'http://localhost').searchParams.get('room') || '';
    const player = {
      id: nextPlayerId++, name: 'Driver', balance: DEMO_START_BALANCE, carId: 0, room: null,
      sendRaw(text) { if (socket.readyState === 1) socket.send(text); },
      send(message) { if (socket.readyState === 1) socket.send(JSON.stringify(message)); },
    };

    socket.on('message', (data, isBinary) => {
      if (isBinary) return;
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (!msg || typeof msg.t !== 'string') return;

      if (!player.room) {
        if (msg.t !== C.HELLO) return;
        player.name = sanitizeName(msg.name);
        // Demo wallet: the client remembers its virtual balance between visits.
        player.balance = clamp(Math.floor(Number(msg.bal)) || DEMO_START_BALANCE, 0, 1_000_000);
        if (player.balance < 10) player.balance = DEMO_START_BALANCE;
        if (!rooms.assign(player, requestedRoom)) {
          player.send({ t: S.ERROR, code: 'room-full' });
          socket.close();
        }
        return;
      }
      player.room.handle(player, msg);
    });

    socket.on('close', () => rooms.release(player));
    socket.on('error', () => socket.close());
  });

  return wss;
}
