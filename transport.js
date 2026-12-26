// How two screens reach each other. Both transports expose:
//   start(handlers), sendDoodle(d) -> Promise, clearDoodle(id), sendSeen(ids), sendTap() -> bool, sendNowPlaying(track|null),
//   sendState(kind, data) (kept until replaced: 'visit', 'loves'), sendLive(msg) (only if both are on)
// Handlers: doodle(d), seen(ids), tap(), link(online), peer(online), nowPlaying(track|null),
// state(kind, data), live(msg)
(function (MB) {
  // In-page pair used by the demo.
  MB.localPair = function () {
    const retained = { a: new Map(), b: new Map() };
    const seen = { a: [], b: [] };
    const songs = { a: null, b: null };
    const states = { a: {}, b: {} };
    const h = {};
    const later = (fn) => setTimeout(fn, 250);
    const side = (me, peer) => ({
      start(handlers) {
        h[me] = handlers;
        later(() => {
          handlers.link(true);
          if (h[peer]) { handlers.peer(true); h[peer].peer(true); }
          retained[peer].forEach((d) => handlers.doodle(d));
          if (seen[peer].length) handlers.seen(seen[peer]);
          handlers.nowPlaying(songs[peer]);
          Object.keys(states[peer]).forEach((k) => handlers.state(k, states[peer][k]));
        });
      },
      sendDoodle(d) {
        const copy = JSON.parse(JSON.stringify(d));
        retained[me].set(d.id, copy);
        later(() => h[peer] && h[peer].doodle(copy));
        return Promise.resolve();
      },
      clearDoodle(id) { retained[me].delete(id); },
      sendSeen(ids) { seen[me] = ids.slice(); later(() => h[peer] && h[peer].seen(seen[me])); },
      sendTap() { later(() => h[peer] && h[peer].tap()); return true; },
      sendNowPlaying(s) { songs[me] = s; later(() => h[peer] && h[peer].nowPlaying(s)); },
      sendState(kind, data) {
        const copy = JSON.parse(JSON.stringify(data));
        states[me][kind] = copy;
        later(() => h[peer] && h[peer].state(kind, copy));
      },
      sendLive(msg) {
        const copy = JSON.parse(JSON.stringify(msg));
        setTimeout(() => h[peer] && h[peer].live(copy), 30);
      }
    });
    return { a: side('a', 'b'), b: side('b', 'a') };
  };

  // Real screens: MQTT over a secure WebSocket. Doodles are retained on the broker until the
  // other screen reports them seen, so one sent while that screen is off still arrives.
  MB.mqttTransport = function (cfg, mqttLib) {
    const me = cfg.side, peer = me === 'a' ? 'b' : 'a';
    const mine = 'pair/' + cfg.pair + '/' + me + '/';
    const theirs = 'pair/' + cfg.pair + '/' + peer + '/';
    let client, h;
    const pub = (topic, body, opts) => new Promise((ok, fail) => {
      client.publish(mine + topic, body, opts, (e) => (e ? fail(e) : ok()));
    });
    return {
      start(handlers) {
        h = handlers;
        client = mqttLib.connect(cfg.broker, {
          username: cfg.user || undefined,
          password: cfg.pass || undefined,
          clientId: 'mb-' + cfg.pair + '-' + me + '-' + Math.random().toString(16).slice(2, 8),
          reconnectPeriod: 4000,
          queueQoSZero: false,
          will: { topic: mine + 'status', payload: JSON.stringify({ online: false }), qos: 1, retain: true }
        });
        client.on('connect', () => {
          client.subscribe(theirs + '#', { qos: 1 });
          pub('status', JSON.stringify({ online: true, at: Date.now() }), { qos: 1, retain: true }).catch(() => {});
          h.link(true);
        });
        client.on('close', () => { h.link(false); h.peer(false); });
        client.on('error', (e) => console.warn('broker', e.message));
        client.on('message', (topic, buf) => {
          if (!buf.length || topic.indexOf(theirs) !== 0) return;
          const rest = topic.slice(theirs.length);
          let msg;
          try { msg = JSON.parse(buf.toString()); } catch (e) { return; }
          if (rest.indexOf('doodle/') === 0) h.doodle(msg);
          else if (rest === 'seen') h.seen((msg && msg.ids) || []);
          else if (rest === 'nowplaying') h.nowPlaying(msg);
          else if (rest === 'tap') h.tap();
          else if (rest === 'visit' || rest === 'loves') h.state(rest, msg);
          else if (rest === 'live') h.live(msg);
          else if (rest === 'status') h.peer(!!(msg && msg.online));
        });
      },
      sendDoodle(d) {
        if (!client.connected) return Promise.reject(new Error('offline'));
        return pub('doodle/' + d.id, JSON.stringify(d), { qos: 1, retain: true });
      },
      clearDoodle(id) { if (client.connected) pub('doodle/' + id, '', { qos: 1, retain: true }).catch(() => {}); },
      sendSeen(ids) { if (client.connected) pub('seen', JSON.stringify({ ids: ids }), { qos: 1, retain: true }).catch(() => {}); },
      sendTap() {
        if (!client.connected) return false;
        pub('tap', JSON.stringify({ at: Date.now() }), { qos: 1 }).catch(() => {});
        return true;
      },
      sendNowPlaying(s) { if (client.connected) pub('nowplaying', JSON.stringify(s), { qos: 1, retain: true }).catch(() => {}); },
      sendState(kind, data) { if (client.connected) pub(kind, JSON.stringify(data), { qos: 1, retain: true }).catch(() => {}); },
      sendLive(msg) { if (client.connected) pub('live', JSON.stringify(msg), { qos: 1 }).catch(() => {}); }
    };
  };
})(window.MB = window.MB || {});
