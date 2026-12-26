// One screen. MB.createFrame(host, {transport, photos, store, me, them, music, night, place, call}) returns {sync, el, ...}.
// music: {service, poll, needsLogin, daysLeft, connect} (see spotify.js and lastfm.js). night: {from: 'HH:MM', to: 'HH:MM'}.
// place: {get} for the other person's time and weather (see place.js). call(): starts a video call.
// idleAfter: ms without a touch before the buttons fade away (0 = never). log: see log.js (optional).
(function (MB) {
  const W = 1280, H = 800;
  const COLORS = ['#2b2521', '#c8443c', '#e8892f', '#3d8b5f', '#2f6fb3', '#ffffff'];
  const WIDTHS = [5, 11, 24];
  const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

  function el(tag, cls, parent, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function button(parent, label, fn, cls) {
    const b = el('button', cls, parent, label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function segment(ctx, s, i) { // draw the stroke piece ending at point i
    const p = s.p;
    ctx.strokeStyle = ctx.fillStyle = s.c;
    ctx.lineWidth = s.w;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    if (i === 0) { ctx.arc(p[0], p[1], s.w / 2, 0, 7); ctx.fill(); return; }
    ctx.moveTo(p[i * 3 - 3], p[i * 3 - 2]);
    ctx.lineTo(p[i * 3], p[i * 3 + 1]);
    ctx.stroke();
  }
  function paint(ctx, strokes) {
    strokes.forEach((s) => { for (let i = 0; i < s.p.length / 3; i++) segment(ctx, s, i); });
  }
  // True when the local time falls inside quiet hours, which may run past midnight.
  MB.isNight = function (night, date) {
    const mins = (s) => { const m = /^(\d\d):(\d\d)$/.exec(s || ''); return m ? m[1] * 60 + +m[2] : null; };
    const from = mins(night && night.from), to = mins(night && night.to);
    if (from === null || to === null || from === to) return false;
    const now = date.getHours() * 60 + date.getMinutes();
    return from < to ? now >= from && now < to : now >= from || now < to;
  };
  MB.validDoodle = function (d) {
    return !!d && typeof d.id === 'string' && Array.isArray(d.strokes) &&
      d.strokes.every((s) => s && typeof s.c === 'string' && s.w > 0 && Array.isArray(s.p) && s.p.length % 3 === 0);
  };

  MB.createFrame = function (host, opts) {
    const transport = opts.transport, store = opts.store, photos = opts.photos;
    const them = opts.them || 'them';
    const interval = opts.interval || 45000;
    host.classList.add('mb-host');
    host.textContent = '';
    const stage = el('div', 'mb-stage', host);
    const fit = () => {
      const k = host.clientWidth / W;
      stage.style.transform = 'scale(' + k + ')';
      host.style.height = H * k + 'px';
    };
    if (window.ResizeObserver) new ResizeObserver(fit).observe(host);
    window.addEventListener('resize', fit);
    fit();

    // ---------- photo frame ----------
    const home = el('div', 'mb-layer', stage);
    const empty = el('div', 'mb-layer mb-empty', home, 'Photos you add to the shared folder show up here.');
    const imgs = [el('img', 'mb-layer mb-photo', home), el('img', 'mb-layer mb-photo', home)];
    imgs.forEach((i) => { i.alt = ''; i.draggable = false; });
    const ribbon = el('div', 'mb-ribbon', home);
    const info = el('div', '', ribbon);
    const clock = el('div', 'mb-clock', info);
    const status = el('div', 'mb-status', info, 'Connecting…');
    const actions = el('div', 'mb-actions', ribbon);
    const tapBtn = button(actions, '♥', () => sendHeart());
    tapBtn.setAttribute('aria-label', 'Thinking of you');
    button(actions, 'Doodle', () => openDraw({}), 'primary');
    if (opts.call) button(actions, '📹 Call', () => opts.call());
    const moreBtn = button(actions, 'More', () => { more.hidden = !more.hidden; });
    const more = el('div', 'mb-more', home);
    more.hidden = true;
    const onPhotoBtn = button(more, 'Draw on photo', () => openDraw({ photo: current && current.id }));

    // ---------- their time and weather ----------
    const away = el('div', 'mb-away', home);
    away.hidden = true;
    const awayWho = el('div', 'mb-who', away);
    const awayNow = el('div', 'mb-now', away);
    let there = null;
    function renderAway() {
      if (!there) return;
      let time;
      try { time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: there.tz }); } catch (e) { return; }
      awayWho.textContent = them + ' · ' + there.name;
      awayNow.textContent = time + (there.temp === null ? '' : '   ' + MB.sky(there.code, there.day) + ' ' + there.temp + '°' + there.unit);
      away.hidden = false;
    }
    async function loadAway() {
      let wait = 15 * 60000;
      try { there = await opts.place.get(); renderAway(); } catch (e) { console.warn('place', e.message); wait = 60000; }
      setTimeout(loadAway, wait);
    }
    if (opts.place) loadAway();

    const glow = el('div', 'mb-layer mb-glow', stage);
    const arrive = el('div', 'mb-arrive', stage);
    arrive.hidden = true;
    button(arrive, 'A doodle from ' + them + '  ✎', () => openIncoming(), 'primary');
    const banner = el('div', 'mb-banner', stage);
    banner.hidden = true;
    let bannerTimer;
    function say(text, ms) {
      banner.textContent = text;
      banner.hidden = false;
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => { banner.hidden = true; }, ms || 3500);
    }

    let list = [], current = null, front = 0, history = [], rotateTimer, holdUntil = 0, unseen = [];
    const tag = el('div', 'mb-tag', home);
    tag.hidden = true;
    function labelPhoto() {
      if (!current) { tag.hidden = true; return; }
      const fresh = Date.now() - current.added < 2 * 86400000;
      tag.hidden = !current.by;
      tag.textContent = (fresh ? 'New from ' : 'Added by ') + current.by;
    }
    const cache = new Map();

    async function photoData(id) {
      if (cache.has(id)) return cache.get(id);
      let rec = await store.get('photos', id);
      if (!rec) {
        rec = { id: id, data: await photos.load(id) };
        await store.put('photos', rec);
      }
      cache.set(id, rec.data);
      if (cache.size > 12) cache.delete(cache.keys().next().value);
      return rec.data;
    }
    // Portrait photos sit on their own average colour instead of black bars.
    function average(img) {
      const c = document.createElement('canvas');
      c.width = c.height = 8;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0, 8, 8);
      const d = x.getImageData(0, 0, 8, 8).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4;
      return 'rgb(' + [r, g, b].map((v) => Math.round(v / n * 0.55)).join(',') + ')';
    }
    let showSeq = 0;
    async function show(item) {
      const seq = ++showSeq;
      let data;
      try { data = await photoData(item.id); } catch (e) { console.warn('photo', e.message); return; }
      if (seq !== showSeq) return;
      current = item;
      labelPhoto();
      const next = imgs[1 - front];
      next.onload = () => {
        if (seq !== showSeq) return;
        try { home.style.background = average(next); } catch (e) { /* keep previous colour */ }
        next.classList.add('on');
        imgs[front].classList.remove('on');
        front = 1 - front;
      };
      next.src = data;
      empty.hidden = true;
      onPhotoBtn.disabled = false;
    }
    function pick() { // favour recent photos, avoid the last few shown
      const recent = history.slice(-Math.min(list.length - 1, 8)).map((p) => p.id);
      const pool = list.filter((p) => recent.indexOf(p.id) < 0);
      const sorted = pool.sort((a, b) => b.added - a.added);
      return sorted[Math.floor(Math.pow(Math.random(), 1.7) * sorted.length)];
    }
    function advance() {
      if (!list.length || Date.now() < holdUntil) return;
      // Photos nobody has seen here yet go first.
      unseen = unseen.filter((u) => list.some((p) => p.id === u.id));
      const p = unseen.shift() || pick();
      if (p) { history.push(p); history = history.slice(-40); show(p); }
    }
    function restartRotation() {
      clearInterval(rotateTimer);
      rotateTimer = setInterval(advance, interval);
    }
    function swipe(dir) {
      if (!list.length) return;
      holdUntil = 0;
      if (dir < 0 && history.length > 1) {
        history.pop();
        const prev = history[history.length - 1];
        if (list.some((p) => p.id === prev.id)) show(prev); else advance();
      } else advance();
      restartRotation();
    }
    let downX = null;
    home.addEventListener('pointerdown', (e) => {
      downX = e.target.tagName === 'BUTTON' ? null : e.clientX;
      if (!more.hidden && !more.contains(e.target) && e.target !== moreBtn) more.hidden = true;
    });
    home.addEventListener('pointerup', (e) => {
      if (downX === null) return;
      const dx = (e.clientX - downX) * W / host.clientWidth;
      if (Math.abs(dx) > 80) swipe(dx < 0 ? 1 : -1);
      downX = null;
    });

    let known = null, syncing = false;
    async function sync() {
      if (!photos || syncing) return;
      syncing = true;
      try {
        const fresh = await photos.list();
        const before = known;
        known = new Set(fresh.map((p) => p.id));
        list = fresh;
        const cached = await store.all('photos');
        for (const r of cached) if (!known.has(r.id)) { await store.del('photos', r.id); cache.delete(r.id); }
        try { localStorage.setItem('mb-list-' + opts.me, JSON.stringify(fresh)); } catch (e) { /* demo */ }
        if (!list.length) {
          current = null; empty.hidden = false; onPhotoBtn.disabled = true; labelPhoto();
          imgs.forEach((i) => i.classList.remove('on'));
          home.style.background = '';
        } else {
          const added = before ? fresh.filter((p) => !before.has(p.id)) : [];
          added.sort((a, b) => b.added - a.added);
          const now = added.find((p) => p.folder === 'now');
          const first = now || added[0];
          unseen = added.filter((p) => p !== first).concat(unseen);
          if (first) {
            holdUntil = now ? Date.now() + 10 * 60000 : 0;
            history.push(first);
            await show(first);
            say(first.by ? 'New photo from ' + first.by : 'New photo', 5000);
            restartRotation();
          } else if (!current || !known.has(current.id)) { holdUntil = 0; advance(); }
          // Keep copies for offline use, a few per pass so the screen stays responsive.
          let fetched = 0;
          for (const p of fresh) {
            if (fetched >= 4) break;
            if (!(await store.get('photos', p.id))) { await photoData(p.id); fetched++; }
          }
        }
        status.dataset.photos = '';
      } catch (e) {
        status.dataset.photos = 'Photos are not updating (' + e.message + ')';
        console.warn('photos', e.message);
      }
      syncing = false;
      refreshStatus();
    }

    // ---------- drawing ----------
    const draw = el('div', 'mb-layer mb-paper', stage);
    draw.hidden = true;
    const under = el('img', 'mb-layer', draw);
    under.style.objectFit = 'contain';
    under.alt = '';
    const canvas = el('canvas', 'mb-canvas', draw);
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const tools = el('div', 'mb-tools', draw);
    let strokes = [], live = null, t0 = 0, color = COLORS[1], width = WIDTHS[1], context = {}, under_ = [];

    const swatches = COLORS.map((c) => {
      const b = button(tools, '', () => { color = c; mark(); }, 'swatch');
      b.style.background = c;
      b.setAttribute('aria-label', 'Colour ' + c);
      return b;
    });
    const sizes = WIDTHS.map((w) => {
      const b = button(tools, '', () => { width = w; mark(); });
      const dot = el('span', 'mb-dot', b);
      dot.style.width = dot.style.height = w + 4 + 'px';
      b.setAttribute('aria-label', 'Brush ' + w);
      return b;
    });
    const undoBtn = button(tools, 'Undo', () => {
      for (let i = strokes.length - 1; i >= 0; i--) { // only your own lines
        if (strokes[i].theirs) continue;
        if (mode === 'live') transport.sendLive({ t: 'undo', id: strokes[i].id });
        strokes.splice(i, 1);
        break;
      }
      redraw();
    });
    const togetherBtn = button(tools, 'Draw together', () => startLive());
    const cancelBtn = button(tools, 'Cancel', () => closeDraw());
    const sendBtn = button(tools, 'Send', () => send(), 'primary');
    function mark() {
      swatches.forEach((b, i) => b.classList.toggle('sel', COLORS[i] === color));
      sizes.forEach((b, i) => b.classList.toggle('sel', WIDTHS[i] === width));
    }
    mark();
    function redraw() {
      ctx.clearRect(0, 0, W, H);
      under_.forEach((d) => paint(ctx, d.strokes));
      paint(ctx, strokes);
      redrawButtons();
    }
    function redrawButtons() {
      sendBtn.disabled = !strokes.length;
      undoBtn.disabled = !strokes.some((s) => !s.theirs);
    }
    async function chain(id) { // earlier doodles a reply was drawn on, oldest first
      const out = [];
      while (id && out.length < 6) {
        const d = await store.get('doodles', id);
        if (!d) break;
        out.unshift(d);
        id = d.parent;
      }
      return out;
    }
    async function setBackdrop(photoId) {
      under.removeAttribute('src');
      under.hidden = true;
      draw.style.background = '';
      if (!photoId) return;
      try {
        under.src = await photoData(photoId);
        under.hidden = false;
        draw.style.background = '#1d1a17';
      } catch (e) { say('That photo is no longer in the folder'); }
    }
    async function openDraw(c) {
      if (mode) { transport.sendLive({ t: 'leave' }); mode = ''; }
      more.hidden = true;
      context = c;
      strokes = []; live = null; t0 = 0;
      under_ = c.parent ? await chain(c.parent) : [];
      await setBackdrop(c.photo);
      replayStop();
      tools.hidden = false;
      draw.hidden = false;
      viewer.hidden = true;
      setMode('');
    }
    function closeDraw() {
      if (mode) { flushPoints(); transport.sendLive({ t: 'leave' }); mode = ''; }
      draw.hidden = true; live = null; wake(); updateNight(); updateAlert(); showLove();
    }
    function point(e) {
      const r = canvas.getBoundingClientRect();
      return [Math.round((e.clientX - r.left) * W / r.width), Math.round((e.clientY - r.top) * H / r.height)];
    }
    canvas.addEventListener('pointerdown', (e) => {
      if (live || tools.hidden) return; // one finger at a time; ignore a resting palm
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      if (!t0) t0 = Date.now();
      const p = point(e);
      live = { pointer: e.pointerId, s: { id: newId(), c: color, w: width, p: [p[0], p[1], Date.now() - t0] } };
      segment(ctx, live.s, 0);
      strokes.push(live.s);
      outbox = { s: live.s, sent: 0 };
      sharePoints();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!live || e.pointerId !== live.pointer) return;
      const p = point(e), q = live.s.p, n = q.length;
      if (Math.abs(p[0] - q[n - 3]) + Math.abs(p[1] - q[n - 2]) < 3) return;
      q.push(p[0], p[1], Date.now() - t0);
      segment(ctx, live.s, q.length / 3 - 1);
      sharePoints();
    });
    const end = (e) => {
      if (!live || e.pointerId !== live.pointer) return;
      live = null;
      if (mode === 'live') flushPoints();
      redrawButtons();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    async function send() {
      if (!strokes.length) return;
      const d = {
        id: newId(), at: Date.now(), strokes: strokes.map((s) => ({ c: s.c, w: s.w, p: s.p })),
        photo: context.photo || null, parent: context.parent || null
      };
      strokes = [];
      closeDraw();
      await store.put('doodles', Object.assign({ mine: true, delivered: false, seen: false }, d));
      say('Sending to ' + them + '…');
      flush(true);
      prune();
    }
    let flushing = false;
    async function flush(announce) {
      if (flushing) return;
      flushing = true;
      const all = await store.all('doodles');
      for (const r of all.filter((x) => x.mine && !x.delivered).sort((a, b) => a.at - b.at)) {
        try {
          await transport.sendDoodle({ id: r.id, at: r.at, strokes: r.strokes, photo: r.photo, parent: r.parent });
          const latest = await store.get('doodles', r.id);
          latest.delivered = true;
          await store.put('doodles', latest);
          if (announce) say('Sent to ' + them);
        } catch (e) {
          if (announce) say('Not connected. It will send when the connection is back.', 5000);
          break;
        }
      }
      flushing = false;
      refreshStatus();
    }

    // ---------- incoming ----------
    const viewer = el('div', 'mb-tools', draw);
    viewer.hidden = true;
    button(viewer, 'Play again', () => replay());
    button(viewer, 'Reply on top', () => openDraw({ parent: viewing.id, photo: viewing.photo }));
    button(viewer, 'Done', () => { replayStop(); closeDraw(); }, 'primary');
    let viewing = null, pending = [], frame = 0;

    function replayStop() { cancelAnimationFrame(frame); frame = 0; }
    function replay() {
      replayStop();
      redraw();
      // Keep the original pace, but cut long pauses to half a second.
      const events = [];
      let clockAt = 0, last = null;
      viewing.strokes.forEach((s) => {
        for (let i = 0; i < s.p.length / 3; i++) {
          const t = s.p[i * 3 + 2];
          clockAt += last === null ? 0 : Math.max(0, Math.min(t - last, 500));
          last = t;
          events.push([clockAt, s, i]);
        }
      });
      let next = 0;
      const start = performance.now();
      const step = (now) => {
        while (next < events.length && events[next][0] <= now - start) { segment(ctx, events[next][1], events[next][2]); next++; }
        if (next < events.length) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }
    async function openIncoming() {
      if (!pending.length) return;
      viewing = pending.shift();
      under_ = viewing.parent ? await chain(viewing.parent) : [];
      await setBackdrop(viewing.photo);
      strokes = []; live = null;
      tools.hidden = true;
      viewer.hidden = false;
      draw.hidden = false;
      arrive.hidden = true;
      glow.classList.remove('alert');
      viewing.seen = true;
      await store.put('doodles', viewing);
      await reportSeen();
      replay();
    }
    async function reportSeen() {
      const all = await store.all('doodles');
      const ids = all.filter((d) => !d.mine && d.seen).sort((a, b) => a.at - b.at).slice(-50).map((d) => d.id);
      if (ids.length) transport.sendSeen(ids);
    }
    function updateAlert() {
      const waiting = pending.length > 0 && draw.hidden && dark.hidden; // doodles wait out the night
      arrive.hidden = !waiting;
      glow.classList.toggle('alert', waiting);
    }
    async function prune() {
      const all = (await store.all('doodles')).sort((a, b) => a.at - b.at);
      const done = all.filter((d) => (d.mine ? d.delivered : d.seen));
      for (const d of done.slice(0, Math.max(0, done.length - 60))) await store.del('doodles', d.id);
    }

    const corner = el('div', 'mb-corner', home);

    // ---------- their song ----------
    const song = el('button', 'mb-song', home);
    song.type = 'button';
    song.hidden = true;
    const art = el('img', '', song);
    art.alt = '';
    const words = el('span', 'mb-words', song);
    const songWho = el('span', 'mb-who', words);
    const songTitle = el('span', 'mb-title', words);
    const songArtist = el('span', 'mb-artist', words);
    const bar = el('span', 'mb-bar', words);
    const fill = el('span', '', bar);
    song.addEventListener('click', () => { song.classList.toggle('big'); });
    let theirs = null, theirsSince = 0;
    function renderSong() {
      const t = theirs;
      const at = t ? (t.playing ? t.progress + Date.now() - t.at : t.progress) : 0;
      // Hide it once the track should be over, five minutes after a pause, or half an hour after it was played.
      const gone = !t || !peerOn || (t.playing ? t.duration > 0 && at > t.duration + 30000
        : Date.now() - (t.playedAt || theirsSince) > (t.playedAt ? 30 : 5) * 60000);
      song.hidden = gone;
      if (gone) { song.classList.remove('big'); return; }
      const ago = t.playedAt ? Math.max(1, Math.round((Date.now() - t.playedAt) / 60000)) : 0;
      songWho.textContent = them + (t.playing ? ' is listening on ' : ago ? ' played this ' + ago + ' min ago on ' : ' paused on ') + (t.service || 'Spotify');
      songTitle.textContent = t.title;
      songArtist.textContent = t.album ? t.artist + '  ·  ' + t.album : t.artist;
      if (art.getAttribute('src') !== t.art) art.setAttribute('src', t.art);
      art.hidden = !t.art;
      bar.hidden = !t.duration;
      if (t.duration) fill.style.width = Math.max(0, Math.min(100, at / t.duration * 100)) + '%';
    }
    setInterval(renderSong, 1000);

    // ---------- my song ----------
    const music = opts.music;
    const shareKey = 'mb-share-' + opts.me;
    let sharing = true;
    try { sharing = localStorage.getItem(shareKey) !== 'off'; } catch (e) { /* demo */ }
    const spot = button(corner, '', () => {
      if (music.needsLogin() || (music.daysLeft() <= 14 && sharing)) { music.connect(); return; }
      sharing = !sharing;
      try { localStorage.setItem(shareKey, sharing ? 'on' : 'off'); } catch (e) { /* demo */ }
      say(sharing ? them + ' can see what you play' : 'Your music is private');
      pollMusic();
    }, 'mb-spot');
    spot.hidden = !music;
    function labelSpot() {
      if (!music) return;
      const days = music.needsLogin() ? 0 : music.daysLeft();
      // Lives under More, unless it needs your attention.
      const home_ = music.needsLogin() || (days <= 14 && sharing) ? corner : more;
      if (spot.parentNode !== home_) home_.appendChild(spot);
      spot.textContent = music.needsLogin() ? 'Connect Spotify'
        : !sharing ? '♫ Private'
          : days <= 14 ? 'Spotify link expires in ' + Math.max(days, 0) + ' days. Tap to renew' : '♫ Sharing';
    }
    let sent, musicTimer, polling = false, again = false;
    async function pollMusic() {
      if (!music) return;
      if (polling) { again = true; return; }
      polling = true;
      clearTimeout(musicTimer);
      let wait = opts.pollIdle || music.idle || 30000;
      try {
        const t = sharing && !music.needsLogin() ? await music.poll() : null;
        if (t && t.playing) wait = opts.pollPlaying || music.every || 5000;
        // Publish only when something changes: another track, play or pause, or a jump within the track.
        const changed = sent === undefined || !t !== !sent || (t && (t.id !== sent.id || t.playing !== sent.playing || t.playedAt !== sent.playedAt ||
          (t.duration > 0 && Math.abs(t.progress - (sent.progress + (sent.playing ? Date.now() - sent.at : 0))) > 5000)));
        if (changed && linked) {
          sent = t ? Object.assign({ at: Date.now(), service: music.service }, t) : null;
          transport.sendNowPlaying(sent);
        }
      } catch (e) {
        console.warn('spotify', e.message);
        if (e.retryAfter) wait = e.retryAfter * 1000;
      }
      labelSpot();
      polling = false;
      if (again) { again = false; pollMusic(); } else musicTimer = setTimeout(pollMusic, wait);
    }
    labelSpot();

    // ---------- night ----------
    const dark = el('div', 'mb-layer mb-night', stage);
    dark.hidden = true;
    const darkClock = el('div', '', dark);
    let forced = null, awakeUntil = 0;
    const isNight = () => (forced !== null ? forced : MB.isNight(opts.night, new Date()));
    function updateNight() {
      const sleep = isNight() && draw.hidden && Date.now() > awakeUntil;
      if (dark.hidden === !sleep) return;
      dark.hidden = !sleep;
      if (sleep) { song.classList.remove('big'); picker.hidden = true; }
      updateAlert();
      if (!sleep) showLove();
    }
    dark.addEventListener('click', () => { awakeUntil = Date.now() + 2 * 60000; updateNight(); });
    stage.addEventListener('pointerdown', () => { if (awakeUntil > Date.now()) awakeUntil = Date.now() + 2 * 60000; });
    setInterval(updateNight, 5000);

    // ---------- the heart ----------
    const stored = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key + opts.me)) || fallback; } catch (e) { return fallback; } };
    const keepLocal = (key, v) => { try { localStorage.setItem(key + opts.me, JSON.stringify(v)); } catch (e) { /* demo */ } };
    let loves = stored('mb-loves-', []), loveSeen = stored('mb-loveseen-', 0), theirLoves = [];
    // The heart carries the photo on your screen. It is kept on the broker, so it arrives even
    // if their screen is off. With no photo up it is a plain "thinking of you".
    function sendHeart() {
      if (!current) {
        say(transport.sendTap() ? 'Sent a ♥ to ' + them : 'Not connected, so the ♥ was not sent');
        return;
      }
      loves = loves.filter((l) => l.id !== current.id).concat({ id: current.id, at: Date.now() }).slice(-20);
      keepLocal('mb-loves-', loves);
      transport.sendState('loves', loves);
      say(linked ? 'Sent ' + them + ' a ♥ with this photo' : 'Your ♥ will send when the connection is back', 5000);
    }
    // Waits for morning at night, and for the drawing screen to close.
    async function showLove() {
      const fresh = theirLoves.filter((l) => l.at > loveSeen);
      if (!fresh.length || !dark.hidden || !draw.hidden) return;
      const newest = fresh[fresh.length - 1];
      loveSeen = newest.at;
      keepLocal('mb-loveseen-', loveSeen);
      const item = list.find((p) => p.id === newest.id);
      if (item) { holdUntil = Date.now() + 60000; history.push(item); await show(item); }
      glowOnce();
      chime();
      say(them + (item ? ' sent you a ♥ with this photo' : ' is thinking of you ♥'), 8000);
    }

    // ---------- visit countdown ----------
    let visit = stored('mb-visit-', { date: '', at: 0 });
    const visitBtn = button(corner, '', () => { dateInput.value = visit.date; picker.hidden = false; }, 'mb-chip');
    const picker = el('div', 'mb-layer mb-call', stage);
    picker.hidden = true;
    el('b', '', picker, 'When do you next see each other?');
    const dateInput = el('input', 'mb-date', picker);
    dateInput.type = 'date';
    const pickRow = el('div', 'mb-row', picker);
    button(pickRow, 'Cancel', () => { picker.hidden = true; });
    button(pickRow, 'Clear', () => setVisit(''));
    button(pickRow, 'Save', () => setVisit(dateInput.value), 'primary');
    function renderVisit() {
      const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(visit.date);
      const today = new Date();
      const days = m ? Math.round((Date.UTC(m[1], m[2] - 1, m[3]) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000) : -1;
      visitBtn.textContent = days > 1 ? '✈ ' + days + ' days to go' : days === 1 ? '✈ Tomorrow!' : days === 0 ? '🎉 Today!' : '✈ Set visit date';
    }
    function setVisit(date) {
      visit = { date: date, at: Date.now() };
      keepLocal('mb-visit-', visit);
      transport.sendState('visit', visit);
      picker.hidden = true;
      renderVisit();
    }
    renderVisit();

    // ---------- draw together ----------
    const invite = el('div', 'mb-arrive', stage);
    invite.hidden = true;
    button(invite, them + ' wants to draw together  ✎', () => joinLive(), 'primary');
    let mode = '', inviteTimer, outbox = null, outTimer; // mode: '', 'waiting' or 'live'
    function setMode(m) {
      mode = m;
      togetherBtn.hidden = !!m || !!context.photo || !!context.parent;
      sendBtn.hidden = m === 'live';
      cancelBtn.textContent = m === 'live' ? 'Done' : 'Cancel';
      redraw();
    }
    function startLive() {
      if (!peerOn) { say(them + '’s screen is off'); return; }
      setMode('waiting');
      transport.sendLive({ t: 'invite' });
      say('Asked ' + them + ' to join. Waiting…', 20000);
    }
    async function joinLive() {
      invite.hidden = true;
      await openDraw({});
      setMode('live');
      transport.sendLive({ t: 'join' });
    }
    function endLive(note) {
      if (!mode) return;
      flushPoints();
      setMode('');
      if (note) say(note, 5000);
    }
    function flushPoints() {
      clearTimeout(outTimer);
      outTimer = null;
      if (!outbox) return;
      const s = outbox.s;
      if (s.p.length / 3 > outbox.sent) {
        transport.sendLive({ t: 'pts', id: s.id, c: s.c, w: s.w, p: s.p.slice(outbox.sent * 3) });
        outbox.sent = s.p.length / 3;
      }
    }
    function sharePoints() {
      if (mode === 'live' && !outTimer) outTimer = setTimeout(flushPoints, 80);
    }
    function onLive(msg) {
      if (!msg) return;
      if (msg.t === 'invite') {
        if (!dark.hidden) return; // quiet hours
        if (mode === 'waiting') { // both asked at once
          setMode('live');
          transport.sendLive({ t: 'join' });
          return;
        }
        invite.hidden = false;
        chime();
        clearTimeout(inviteTimer);
        inviteTimer = setTimeout(() => { invite.hidden = true; }, 60000);
      } else if (msg.t === 'join' && mode === 'waiting') {
        strokes = [];
        setMode('live');
        say(them + ' joined. You can both draw.');
      } else if (msg.t === 'leave') {
        invite.hidden = true;
        endLive(them + ' left. You can still send this as a doodle.');
      } else if (mode === 'live' && msg.t === 'pts' && Array.isArray(msg.p)) {
        let s = strokes.find((x) => x.id === msg.id);
        if (!s) { s = { id: msg.id, c: msg.c, w: msg.w, p: [], theirs: true }; strokes.push(s); }
        for (let i = 0; i < msg.p.length; i += 3) {
          s.p.push(msg.p[i], msg.p[i + 1], msg.p[i + 2]);
          segment(ctx, s, s.p.length / 3 - 1);
        }
        redrawButtons();
      } else if (mode === 'live' && msg.t === 'undo') {
        strokes = strokes.filter((x) => x.id !== msg.id);
        redraw();
      }
    }

    // ---------- quiet screen ----------
    // Left alone, the buttons fade out. The clock, their time and weather and their song stay where they
    // are, and alerts (doodles, hearts, invitations) still show.
    const shield = el('div', 'mb-layer mb-shield', home);
    shield.hidden = true;
    const idleAfter = opts.idleAfter === undefined ? 10000 : opts.idleAfter;
    let idleTimer, shieldX = 0;
    function setIdle(on) {
      stage.classList.toggle('idle', on);
      shield.hidden = !on;
      if (on) { more.hidden = true; song.classList.remove('big'); }
    }
    function wake() {
      clearTimeout(idleTimer);
      setIdle(false);
      if (idleAfter) idleTimer = setTimeout(() => { if (draw.hidden && picker.hidden) setIdle(true); else wake(); }, idleAfter);
    }
    // The first tap only brings the buttons back; a swipe still changes the photo.
    shield.addEventListener('pointerdown', (e) => { shieldX = e.clientX; });
    shield.addEventListener('click', (e) => { if (Math.abs(e.clientX - shieldX) < 30) wake(); });
    stage.addEventListener('pointerdown', () => { if (shield.hidden) wake(); });

    // ---------- chime ----------
    // Two soft notes when something arrives. Silent at night, and can be switched off under More.
    const chimeKey = 'mb-chime-' + opts.me;
    let chimeOn = true, audio = null;
    try { chimeOn = localStorage.getItem(chimeKey) !== 'off'; } catch (e) { /* demo */ }
    const Audio = window.AudioContext || window.webkitAudioContext;
    // Browsers only allow sound once the screen has been touched.
    stage.addEventListener('pointerdown', () => {
      if (!audio && Audio) audio = new Audio();
      if (audio && audio.state === 'suspended') audio.resume();
    });
    function chime() {
      if (!chimeOn || !dark.hidden) return;
      stage.dataset.chimes = (+stage.dataset.chimes || 0) + 1;
      if (!audio && Audio) audio = new Audio(); // a kiosk can allow this without a touch
      if (!audio || audio.state !== 'running') return;
      [[659.25, 0], [987.77, 0.18]].forEach(([freq, after]) => {
        const at = audio.currentTime + after, osc = audio.createOscillator(), gain = audio.createGain();
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.18, at + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.1);
        osc.connect(gain).connect(audio.destination);
        osc.start(at);
        osc.stop(at + 1.2);
      });
    }
    const chimeBtn = button(more, '', () => {
      chimeOn = !chimeOn;
      try { localStorage.setItem(chimeKey, chimeOn ? 'on' : 'off'); } catch (e) { /* demo */ }
      labelChime();
      chime();
    });
    const labelChime = () => { chimeBtn.textContent = chimeOn ? '🔔 Chime on' : '🔕 Chime off'; };
    labelChime();

    // ---------- logs ----------
    const log = opts.log;
    const note = (text) => { if (log) log.add(text); };
    function sendLog() {
      if (!log || !log.changed || !linked) return;
      log.changed = false;
      transport.sendState('log', { at: Date.now(), lines: log.lines() });
    }
    if (log) setInterval(sendLog, opts.logEvery || 15000);
    note('started');

    // ---------- connection ----------
    let linked = false, peerOn = false, sentNote = '';
    function refreshStatus() {
      const parts = [linked ? (peerOn ? them + ' is connected' : them + '’s screen is off') : 'No connection. Check Wi-Fi.'];
      if (sentNote) parts.push(sentNote);
      if (status.dataset.photos) parts.push(status.dataset.photos);
      status.textContent = parts.join('  ·  ');
    }
    let queue = Promise.resolve(); // handle broker messages one at a time
    const inOrder = (fn) => (arg) => { queue = queue.then(() => fn(arg)).catch((e) => console.warn(e)); };
    const handlers = {
      link: (on) => {
        if (on !== linked) note(on ? 'connected' : 'connection lost');
        linked = on;
        if (on) setTimeout(sendLog, 1000);
        refreshStatus();
        if (on) {
          flush(false); inOrder(reportSeen)(); sent = undefined; pollMusic();
          if (visit.at) transport.sendState('visit', visit);
          if (loves.length) transport.sendState('loves', loves);
        }
      },
      peer: (on) => {
        peerOn = on;
        if (!on) { invite.hidden = true; endLive(them + '’s screen went off'); }
        refreshStatus(); renderSong();
      },
      nowPlaying: (t) => {
        theirs = t && typeof t.title === 'string' && t.duration >= 0 ? t : null;
        theirsSince = Date.now();
        renderSong();
      },
      doodle: inOrder(async (d) => {
        if (!MB.validDoodle(d) || (await store.get('doodles', d.id))) return;
        const rec = { id: d.id, at: d.at, strokes: d.strokes, photo: d.photo, parent: d.parent, mine: false, seen: false };
        await store.put('doodles', rec);
        pending.push(rec);
        note('doodle arrived');
        updateAlert();
        chime();
      }),
      seen: inOrder(async (ids) => {
        let newly = false;
        for (const id of ids) {
          const d = await store.get('doodles', id);
          if (d && d.mine && !d.seen) {
            d.seen = d.delivered = true;
            await store.put('doodles', d);
            transport.clearDoodle(id);
            newly = true;
          }
        }
        if (newly) { sentNote = 'Your doodle was seen ✓'; say(them + ' saw your doodle ✓'); refreshStatus(); }
      }),
      tap: () => {
        if (!dark.hidden) return; // quiet hours
        glowOnce();
        chime();
        say(them + ' is thinking of you ♥', 6000);
      },
      live: onLive,
      state: (kind, data) => {
        if (kind === 'visit' && data && typeof data.date === 'string' && data.at > visit.at) {
          visit = { date: data.date, at: data.at };
          keepLocal('mb-visit-', visit);
          renderVisit();
        } else if (kind === 'loves' && Array.isArray(data)) {
          theirLoves = data.filter((l) => l && typeof l.id === 'string' && l.at > 0);
          showLove();
        }
      }
    };

    function glowOnce() {
      glow.classList.remove('tap');
      void glow.offsetWidth;
      glow.classList.add('tap');
      setTimeout(() => { glow.classList.remove('tap'); updateAlert(); }, 6100);
    }
    function tick() {
      clock.textContent = darkClock.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      renderAway();
      renderVisit();
    }
    tick();
    setInterval(tick, 5000);
    wake();
    onPhotoBtn.disabled = true;

    (async () => {
      // Show what is already saved before the network answers.
      const saved = await store.all('doodles');
      pending = saved.filter((d) => !d.mine && !d.seen).sort((a, b) => a.at - b.at);
      updateAlert();
      updateNight();
      try {
        const last = JSON.parse(localStorage.getItem('mb-list-' + opts.me) || '[]');
        const have = new Set((await store.all('photos')).map((r) => r.id));
        list = last.filter((p) => have.has(p.id));
        if (last.length) known = new Set(last.map((p) => p.id)); // so photos added while off show first
        if (list.length) advance();
      } catch (e) { /* nothing saved yet */ }
      transport.start(handlers);
      await sync();
      restartRotation();
      setInterval(sync, opts.syncEvery || 60000);
    })().catch((e) => say('Something went wrong: ' + e.message, 60000));

    return {
      sync: sync, el: stage, say: say, pollMusic: pollMusic,
      forceNight: (v) => { forced = v; awakeUntil = 0; updateNight(); }
    };
  };
})(window.MB = window.MB || {});
