import http from 'node:http';
import { config } from './config.js';
import { createStaticHandler } from './http/staticServer.js';
import { RoomManager } from './rooms/RoomManager.js';
import { attachGateway } from './net/Gateway.js';

const rooms = new RoomManager();

const server = http.createServer(createStaticHandler(config.mounts, {
  '/healthz': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, ...rooms.stats() }));
  },
}));

attachGateway(server, rooms);

server.listen(config.port, config.host, () => {
  console.log(`WRECKLINE server listening on http://localhost:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { rooms.close(); server.close(() => process.exit(0)); });
}
