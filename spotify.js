// Everything Spotify lives here, so the rest of the app keeps working if Spotify changes its rules.
// Sign-in is Authorization Code with PKCE: no secret, and the token stays on this screen.
(function (MB) {
  const AUTH = 'https://accounts.spotify.com/authorize';
  const TOKEN = 'https://accounts.spotify.com/api/token';
  const NOW = 'https://api.spotify.com/v1/me/player/currently-playing';
  const LIFE = 182 * 86400000; // a sign-in lasts 6 months from the day it was made
  const KEY = 'mb-spotify', PENDING = 'mb-spotify-pending';

  const b64url = (bytes) => btoa(String.fromCharCode.apply(null, bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const random = () => b64url(crypto.getRandomValues(new Uint8Array(48)));

  MB.spotify = function (clientId) {
    const redirect = location.origin + location.pathname;
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
    const write = (t) => (t ? localStorage.setItem(KEY, JSON.stringify(t)) : localStorage.removeItem(KEY));

    async function token(params) {
      const res = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams(Object.assign({ client_id: clientId }, params)) });
      const body = await res.json();
      if (!res.ok) {
        const err = new Error(body.error_description || body.error || 'Spotify sign-in failed');
        err.code = body.error;
        throw err;
      }
      return body;
    }
    const keep = (body, old) => {
      const t = {
        access: body.access_token,
        refresh: body.refresh_token || old.refresh,
        expires: Date.now() + body.expires_in * 1000,
        authorized: old.authorized || Date.now()
      };
      write(t);
      return t;
    };
    async function access() {
      let t = read();
      if (!t) return null;
      if (Date.now() < t.expires - 60000) return t.access;
      try {
        t = keep(await token({ grant_type: 'refresh_token', refresh_token: t.refresh }), t);
      } catch (e) {
        if (e.code === 'invalid_grant') { write(null); return null; } // needs a new sign-in, not a retry
        throw e;
      }
      return t.access;
    }

    return {
      service: 'Spotify',
      needsLogin: () => !read(),
      daysLeft: () => { const t = read(); return t ? Math.ceil((t.authorized + LIFE - Date.now()) / 86400000) : 0; },
      async connect() {
        const verifier = random(), state = random();
        localStorage.setItem(PENDING, JSON.stringify({ verifier: verifier, state: state }));
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
        location.assign(AUTH + '?' + new URLSearchParams({
          client_id: clientId, response_type: 'code', redirect_uri: redirect, state: state,
          scope: 'user-read-currently-playing', code_challenge_method: 'S256',
          code_challenge: b64url(new Uint8Array(hash))
        }));
      },
      // Call on page load: completes a sign-in if Spotify just sent us back.
      async finishLogin() {
        const q = new URLSearchParams(location.search);
        if (!q.get('code') && !q.get('error')) return;
        const pending = JSON.parse(localStorage.getItem(PENDING) || 'null');
        localStorage.removeItem(PENDING);
        history.replaceState(null, '', location.pathname);
        if (!pending || q.get('state') !== pending.state) throw new Error('Spotify sign-in did not match. Try again.');
        if (q.get('error')) throw new Error('Spotify sign-in was cancelled');
        keep(await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect, code_verifier: pending.verifier }), {});
      },
      // The current track, or null when nothing is playing.
      async poll() {
        const key = await access();
        if (!key) return null;
        const res = await fetch(NOW, { headers: { Authorization: 'Bearer ' + key } });
        if (res.status === 204) return null;
        if (res.status === 401) { const t = read(); if (t) { t.expires = 0; write(t); } return null; }
        if (!res.ok) {
          const err = new Error('Spotify answered ' + res.status);
          if (res.status === 429) err.retryAfter = Number(res.headers.get('Retry-After')) || 60;
          throw err;
        }
        const body = await res.json();
        const item = body.item;
        if (!item || body.currently_playing_type !== 'track') return null;
        const images = item.album.images || [];
        const art = images.filter((i) => i.width >= 300).pop() || images[0];
        return {
          id: item.id, title: item.name, artist: item.artists.map((a) => a.name).join(', '), album: item.album.name,
          art: art ? art.url : '', progress: body.progress_ms || 0, duration: item.duration_ms, playing: !!body.is_playing
        };
      }
    };
  };
})(window.MB = window.MB || {});
