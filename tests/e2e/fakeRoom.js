/**
 * Test double for the hosting platform's real-time "room" capability, built on BroadcastChannel
 * so several pages of one browser context can find each other. Mirrors the subset of the
 * contract SessionTransport uses (join, emit/on, presence, peers/onPeers, leave) including the
 * 4 KiB message limit. Injected with page.addInitScript before the game boots.
 */
(() => {
  const me = Math.random().toString(36).slice(2, 12);
  const rooms = new Map();
  const stats = (window.__fakeRoomStats = { emits: 0, maxBytes: 0 });
  const sender = (peer) => ({ peer, by: null, isMe: peer === me, sameTab: peer === me, kind: 'viewer', guest: false });

  function makeRoom(name) {
    const bc = new BroadcastChannel('fake-room-' + name);
    const members = new Map([[me, { presence: Object.freeze({}), updatedAt: Date.now() }]]);
    const topicListeners = new Map(), peerListeners = new Set();
    let mine = {}, snapshot = [];

    const publish = (change) => {
      snapshot = Object.freeze([...members].map(([peer, m]) => Object.freeze({ ...sender(peer), presence: m.presence, updatedAt: m.updatedAt })));
      const pick = (ids = []) => ids.map((id) => snapshot.find((p) => p.peer === id)).filter(Boolean);
      const full = { peers: snapshot, joined: pick(change.joined), updated: pick(change.updated), left: (change.left || []).map((id) => Object.freeze({ ...sender(id), presence: {}, updatedAt: 0 })) };
      peerListeners.forEach((fn) => fn(full));
    };
    const deliver = (topic, data, from) => (topicListeners.get(topic) || []).forEach((fn) => fn({ topic, data, ...sender(from) }));

    bc.onmessage = ({ data: m }) => {
      if (m.k === 'hi') bc.postMessage({ k: 'pres', from: me, p: mine });
      if (m.k === 'pres') { const fresh = !members.has(m.from); members.set(m.from, { presence: Object.freeze(m.p), updatedAt: Date.now() }); publish(fresh ? { joined: [m.from] } : { updated: [m.from] }); }
      if (m.k === 'bye' && members.delete(m.from)) publish({ left: [m.from] });
      if (m.k === 'ev') deliver(m.topic, m.data, m.from);
    };
    bc.postMessage({ k: 'hi', from: me });
    bc.postMessage({ k: 'pres', from: me, p: mine });
    addEventListener('pagehide', () => bc.postMessage({ k: 'bye', from: me }));
    publish({ joined: [me] });

    return {
      name,
      async emit(topic, data) {
        const json = JSON.stringify(data ?? null), size = new TextEncoder().encode(json).length;
        if (size > 4096) throw { code: 'invalid_argument', message: 'data over 4 KiB' };
        stats.emits++; stats.maxBytes = Math.max(stats.maxBytes, size);
        bc.postMessage({ k: 'ev', from: me, topic, data: JSON.parse(json) });
        deliver(topic, JSON.parse(json), me);
      },
      on(topic, fn) {
        if (!topicListeners.has(topic)) topicListeners.set(topic, []);
        topicListeners.get(topic).push(fn);
        return () => topicListeners.set(topic, topicListeners.get(topic).filter((f) => f !== fn));
      },
      async presence(patch) {
        mine = { ...mine, ...patch };
        members.set(me, { presence: Object.freeze({ ...mine }), updatedAt: Date.now() });
        publish({ updated: [me] });
        bc.postMessage({ k: 'pres', from: me, p: mine });
      },
      peers: () => snapshot,
      onPeers(fn) { peerListeners.add(fn); queueMicrotask(() => fn({ peers: snapshot, joined: snapshot, updated: [], left: [] })); return () => peerListeners.delete(fn); },
      connected: () => true,
      onConnection: () => () => {},
      async leave() { bc.postMessage({ k: 'bye', from: me }); bc.close(); rooms.delete(name); },
    };
  }

  window.claude = {
    use: async (capability) => (capability === 'room'
      ? { join: async (name) => rooms.get(name) || rooms.set(name, makeRoom(name)).get(name) }
      : null),
  };
})();
