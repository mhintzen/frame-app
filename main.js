// Starts one real screen: reads saved settings, or shows the setup form.
(function (MB) {
  const KEY = 'mb-settings';
  const FIELDS = [
    ['side', 'Which screen is this?', 'select'],
    ['them', 'Name of the other person', 'text'],
    ['pair', 'Pair name (same on both screens)', 'text'],
    ['broker', 'Broker address (as shown in EMQX)', 'text'],
    ['user', 'Broker username', 'text'],
    ['pass', 'Broker password', 'password'],
    ['photoUrl', 'Photo script link (…/exec)', 'url'],
    ['photoKey', 'Photo key', 'password'],
    ['spotifyId', 'If this person uses Spotify: app client ID', 'text'],
    ['lastfmUser', 'If this person uses Apple Music: Last.fm username', 'text'],
    ['lastfmKey', 'Last.fm API key', 'password'],
    ['theirCity', 'Where the other person is (town, or town, state)', 'text'],
    ['callLink', 'Video call link (untested on a Portal)', 'text'],
    ['nightFrom', 'Night starts', 'time'],
    ['nightTo', 'Night ends (same as start turns night mode off)', 'time']
  ];
  const NIGHT = { from: '22:00', to: '08:00' };
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const save = (c) => localStorage.setItem(KEY, JSON.stringify(c));

  // A setup link carries the settings after "#setup=", which browsers never send to the server.
  function takeSetupLink() {
    const m = location.hash.match(/^#setup=(.+)$/);
    if (!m) return;
    try { save(JSON.parse(decodeURIComponent(escape(atob(m[1]))))); } catch (e) { console.warn('bad setup link'); }
    history.replaceState(null, '', location.pathname + location.search);
  }

  function settingsForm(root) {
    const cfg = load();
    const form = document.createElement('form');
    form.className = 'mb-settings mb-layer';
    const title = document.createElement('h2');
    title.textContent = 'Set up this screen';
    form.appendChild(title);
    const inputs = {};
    FIELDS.forEach(([name, label, type]) => {
      const l = document.createElement('label');
      l.textContent = label;
      const i = document.createElement(type === 'select' ? 'select' : 'input');
      if (type === 'select') {
        [['a', 'Screen A'], ['b', 'Screen B']].forEach(([v, t]) => i.add(new Option(t, v)));
      } else {
        i.type = type;
        i.autocomplete = 'off';
        i.required = name === 'pair' || name === 'broker';
      }
      i.name = name;
      i.value = cfg[name] || { side: 'a', nightFrom: NIGHT.from, nightTo: NIGHT.to }[name] || '';
      inputs[name] = i;
      l.appendChild(i);
      form.appendChild(l);
    });
    const row = document.createElement('div');
    row.className = 'row';
    const ok = document.createElement('button');
    ok.className = 'primary';
    ok.textContent = 'Save and start';
    row.appendChild(ok);
    form.appendChild(row);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const c = {};
      FIELDS.forEach(([n]) => { c[n] = inputs[n].value.trim(); });
      c.broker = MB.brokerAddress(c.broker);
      save(c);
      location.reload();
    });
    root.appendChild(form);
    return form;
  }

  const log = MB.logger();
  MB.captureErrors(log);
  takeSetupLink();
  const host = document.getElementById('screen');
  const cfg = load();
  if (!cfg.broker || !cfg.pair) {
    host.classList.add('mb-host');
    const stage = document.createElement('div');
    stage.className = 'mb-stage';
    host.appendChild(stage);
    const fit = () => {
      const k = host.clientWidth / 1280;
      stage.style.transform = 'scale(' + k + ')';
      host.style.height = 800 * k + 'px';
    };
    window.addEventListener('resize', fit);
    fit();
    settingsForm(stage);
    return;
  }
  const spotify = !cfg.lastfmUser && cfg.spotifyId ? MB.spotify(cfg.spotifyId) : null;
  const music = cfg.lastfmUser && cfg.lastfmKey ? MB.lastfm(cfg.lastfmUser, cfg.lastfmKey) : spotify;
  const signedIn = spotify ? spotify.finishLogin() : Promise.resolve();
  // Opening another app needs Fully Kiosk's JavaScript interface, which only exists on the screen itself.
  const call = cfg.callLink ? () => {
    if (window.fully) window.fully.startIntent(cfg.callLink);
    else frame.say('Calling only works on the screen itself', 5000);
  } : null;
  const frame = MB.createFrame(host, {
    idleAfter: cfg.idleSeconds === undefined ? undefined : cfg.idleSeconds * 1000,
    place: cfg.theirCity ? MB.place(cfg.theirCity) : null,
    call: call,
    music: music,
    night: { from: cfg.nightFrom || NIGHT.from, to: cfg.nightTo || NIGHT.to },
    me: cfg.side,
    log: log,
    them: cfg.them,
    transport: MB.mqttTransport(cfg, window.mqtt),
    photos: cfg.photoUrl ? MB.scriptPhotos(cfg) : null,
    store: MB.idbStore('message-box-' + cfg.pair + '-' + cfg.side)
  });
  signedIn.then(() => frame.pollMusic(), (e) => frame.say(e.message, 8000));
  // Settings stay out of the way: press and hold the top-right corner for two seconds.
  const corner = document.createElement('div');
  corner.style.cssText = 'position:absolute;right:0;top:0;width:110px;height:110px';
  frame.el.appendChild(corner);
  let hold, open;
  corner.addEventListener('pointerdown', () => {
    hold = setTimeout(() => {
      if (open) return;
      open = settingsForm(frame.el);
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Close';
      close.addEventListener('click', () => { open.remove(); open = null; });
      open.querySelector('.row').appendChild(close);
    }, 2000);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((n) => corner.addEventListener(n, () => clearTimeout(hold)));
})(window.MB = window.MB || {});
