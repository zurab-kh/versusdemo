import { boot } from './core/boot.js';
import { SessionTransport } from './net/SessionTransport.js';

// Entry point of the hosted single-page build (see scripts/build-client.mjs): no server,
// one player's tab hosts the match and others join over the platform's real-time channel.
boot({ transport: new SessionTransport(), embedded: true });
