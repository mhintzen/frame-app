// The Apple Music side. Apple gives no free way to ask what someone is playing, so an app on their
// iPhone reports it to Last.fm, and this screen reads it from there. No sign-in on the screen.
(function (MB) {
  const URL_BASE = 'https://ws.audioscrobbler.com/2.0/';
  const NO_ART = '2a96cbd8b46e442fc41c2b86b821562f'; // Last.fm's grey star placeholder
  const RECENT = 30 * 60000;

  MB.lastfm = function (user, apiKey) {
    return {
      service: 'Apple Music', every: 10000, idle: 15000,
      needsLogin: () => false, daysLeft: () => Infinity, connect: () => {},
      // The current track; failing that, one finished in the last half hour (with playedAt); else null.
      async poll() {
        const res = await fetch(URL_BASE + '?' + new URLSearchParams({
          method: 'user.getrecenttracks', user: user, api_key: apiKey, format: 'json', limit: '1'
        }), { cache: 'no-store' });
        const body = await res.json();
        if (body.error) {
          const err = new Error('Last.fm: ' + body.message);
          if (body.error === 29) err.retryAfter = 60; // rate limited
          throw err;
        }
        const list = [].concat((body.recenttracks && body.recenttracks.track) || []);
        const item = list[0];
        if (!item) return null;
        const live = !!(item['@attr'] && item['@attr'].nowplaying === 'true');
        const playedAt = live ? 0 : Number(item.date && item.date.uts) * 1000;
        if (!live && !(Date.now() - playedAt < RECENT)) return null;
        const images = item.image || [];
        const art = images.length ? images[images.length - 1]['#text'] : '';
        const artist = item.artist['#text'] || item.artist.name || '';
        return {
          id: artist + ' - ' + item.name, title: item.name, artist: artist,
          album: (item.album && item.album['#text']) || '',
          art: art.indexOf(NO_ART) >= 0 ? '' : art,
          progress: 0, duration: 0, playing: live, playedAt: playedAt // Last.fm gives no position
        };
      }
    };
  };
})(window.MB = window.MB || {});
