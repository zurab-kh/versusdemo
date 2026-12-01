import { Peer } from 'peerjs';

// Opening a link can take a while when the host's tab is busy drawing on a slow device.
const OPEN_TIMEOUT = 25000;
// A closed tab is not always announced over WebRTC, so both sides watch for silence.
// 12 s of silence before a peer is dropped: slow phones and throttled background tabs can stall for seconds.
const HEARTBEAT_MS = 1500, SILENCE_MS = 12000, PULSE = '_pulse';

/**
 * Browser-to-browser channel over WebRTC (PeerJS), for hosts that have no server at all, such as
 * a static page. The first player to open a room registers its well-known id and becomes the
 * host; everyone else connects straight to that tab. It implements the small channel interface
 * SessionTransport expects, so the same host/guest logic runs on top of it.
 *
 * Only the handshake goes through a signalling broker (PeerJS cloud by default); game traffic
 * flows directly between the players' browsers.
 */
export async function openPeerChannel(name, server = {}) {
  const hostId = 'wreckline-1-' + name;
  const options = { debug: 0, ...server };
  const listeners = new Map(), peerListeners = new Set();
  const deliver = (topic, data, from) => (listeners.get(topic) || []).forEach((fn) => fn({ topic, data, peer: from, sameTab: false, isMe: false }));
  const announceLeft = (id) => peerListeners.forEach((fn) => fn({ left: [{ peer: id }], joined: [], updated: [] }));
  const fatal = (message) => Object.assign(new Error(message), { fatal: true });

  /** Resolves with an open Peer, or rejects with the PeerJS error type. */
  const openPeer = (id) => new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, options) : new Peer(options);
    const timer = setTimeout(() => { peer.destroy(); reject(new Error('timeout')); }, OPEN_TIMEOUT);
    peer.once('open', () => { clearTimeout(timer); resolve(peer); });
    peer.once('error', (error) => { clearTimeout(timer); peer.destroy(); reject(error); });
  });

  const base = {
    name,
    sendInterval: 50, // direct links carry 20 snapshots a second
    on(topic, fn) {
      if (!listeners.has(topic)) listeners.set(topic, []);
      listeners.get(topic).push(fn);
      return () => listeners.set(topic, listeners.get(topic).filter((f) => f !== fn));
    },
    onPeers(fn) { peerListeners.add(fn); return () => peerListeners.delete(fn); },
    presence: async () => {},
    connected: () => true,
  };

  let peer;
  try {
    peer = await openPeer(hostId);
  } catch (error) {
    if (error.type !== 'unavailable-id') throw fatal('signalling server unreachable');
    peer = null;
  }

  // ── Host: accept a direct connection from every guest ──────────────────────
  if (peer) {
    const guests = new Map();
    const seen = new Map();
    const drop = (id) => { seen.delete(id); const conn = guests.get(id); if (guests.delete(id)) { announceLeft(id); conn?.close(); } };
    peer.on('connection', (conn) => {
      conn.on('open', () => { guests.set(conn.peer, conn); seen.set(conn.peer, Date.now()); });
      conn.on('data', (message) => {
        seen.set(conn.peer, Date.now());
        if (message && typeof message.topic === 'string' && message.topic !== PULSE) deliver(message.topic, message.data, conn.peer);
      });
      conn.on('close', () => drop(conn.peer)); conn.on('error', () => drop(conn.peer));
    });
    const watchdog = setInterval(() => {
      for (const [id, at] of seen) if (Date.now() - at > SILENCE_MS) drop(id);
      for (const conn of guests.values()) if (conn.open) conn.send({ topic: PULSE });
    }, HEARTBEAT_MS);
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
    return {
      ...base,
      role: 'host',
      peers: () => [{ peer: hostId, sameTab: true, presence: { host: true } }, ...[...guests.keys()].map((id) => ({ peer: id, sameTab: false, presence: { host: false } }))],
      async emit(topic, data) { for (const conn of guests.values()) if (conn.open) conn.send({ topic, data }); },
      async leave() { clearInterval(watchdog); peer.destroy(); },
    };
  }

  // ── Guest: the room id is taken, so somebody is hosting — connect to them ──
  let me;
  try { me = await openPeer(null); } catch { throw fatal('signalling server unreachable'); }
  const conn = me.connect(hostId, { serialization: 'json', reliable: true });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(fatal('host unreachable')), OPEN_TIMEOUT);
    conn.once('open', () => { clearTimeout(timer); resolve(); });
    conn.once('error', () => { clearTimeout(timer); reject(fatal('host unreachable')); });
    me.once('error', () => { clearTimeout(timer); reject(fatal('host unreachable')); });
  }).catch((error) => { me.destroy(); throw error; });

  let open = true, lastSeen = Date.now();
  conn.on('data', (message) => {
    lastSeen = Date.now();
    if (message && typeof message.topic === 'string' && message.topic !== PULSE) deliver(message.topic, message.data, hostId);
  });
  const lost = () => { if (open) { open = false; clearInterval(watchdog); announceLeft(hostId); } };
  conn.on('close', lost); conn.on('error', lost);
  const watchdog = setInterval(() => {
    if (Date.now() - lastSeen > SILENCE_MS) return lost();
    if (conn.open) conn.send({ topic: PULSE });
  }, HEARTBEAT_MS);
  return {
    ...base,
    role: 'guest',
    peers: () => [{ peer: me.id, sameTab: true, presence: { host: false } }, ...(open ? [{ peer: hostId, sameTab: false, presence: { host: true } }] : [])],
    async emit(topic, data) { if (conn.open) conn.send({ topic, data }); },
    async leave() { open = false; clearInterval(watchdog); me.destroy(); },
  };
}
