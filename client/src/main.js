import { boot } from './core/boot.js';
import { Connection } from './net/Connection.js';

// Entry point of the client/server build: talks to server/index.js over WebSocket.
boot({ transport: new Connection() });
