import { boot } from './core/boot.js';
import { SessionTransport } from './net/SessionTransport.js';
import { openPeerChannel } from './net/PeerChannel.js';

// Entry point of the peer-to-peer build for plain static hosting (see scripts/build-client.mjs):
// the first player in a room hosts the match in their tab, the others connect to it directly.
//   ?room=<code>   which room to join (the invite link carries it)
//   ?bots=<n>      seats filled with bots; 0 means humans only
//   ?peerHost / ?peerPort / ?peerPath   use your own PeerJS signalling server (tests do)
const query = new URLSearchParams(location.search);
const server = query.get('peerHost')
  ? { host: query.get('peerHost'), port: Number(query.get('peerPort')) || 9000, path: query.get('peerPath') || '/', secure: location.protocol === 'https:' }
  : {};
const bots = query.get('bots');

boot({
  transport: new SessionTransport({
    openChannel: (name) => openPeerChannel(name.replace(/^wl-/, ''), server),
    botFill: bots === null ? undefined : Number(bots) || 0,
  }),
});
