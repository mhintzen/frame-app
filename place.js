// The other person's town: its time zone and current weather, from Open-Meteo (free, no key).
(function (MB) {
  MB.place = function (city) {
    const unit = /^en-US/.test(navigator.language) ? 'F' : 'C';
    const parts = city.split(',').map((s) => s.trim()).filter(Boolean);
    let spot = null;
    const json = async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error('weather service answered ' + res.status);
      return res.json();
    };
    async function find() { // "Portland" or "Portland, Maine"
      const found = (await json('https://geocoding-api.open-meteo.com/v1/search?count=20&name=' + encodeURIComponent(parts[0]))).results || [];
      const hint = (parts[1] || '').toLowerCase();
      const hit = hint ? found.find((r) => [r.admin1, r.country, r.country_code].some((v) => (v || '').toLowerCase() === hint)) : found[0];
      if (!hit) throw new Error('could not find ' + city);
      return hit;
    }
    return {
      // {name, tz, temp, unit, code, day}; temp is null when only the time is known.
      async get() {
        if (!spot) spot = await find();
        const out = { name: spot.name, tz: spot.timezone, temp: null, unit: unit };
        try {
          const now = (await json('https://api.open-meteo.com/v1/forecast?latitude=' + spot.latitude + '&longitude=' + spot.longitude +
            '&current=temperature_2m,weather_code,is_day' + (unit === 'F' ? '&temperature_unit=fahrenheit' : ''))).current;
          out.temp = Math.round(now.temperature_2m);
          out.code = now.weather_code;
          out.day = !!now.is_day;
        } catch (e) { console.warn('weather', e.message); }
        return out;
      }
    };
  };
  // World Meteorological Organization weather codes, as an icon and a word.
  MB.sky = function (code, day) {
    if (code === 0) return day ? '☀️ Clear' : '🌙 Clear';
    if (code <= 2) return day ? '🌤️ Partly cloudy' : '☁️ Partly cloudy';
    if (code === 3) return '☁️ Cloudy';
    if (code <= 48) return '🌫️ Fog';
    if (code <= 67 || (code >= 80 && code <= 82)) return '🌧️ Rain';
    if (code <= 86) return '🌨️ Snow';
    return '⛈️ Storm';
  };
})(window.MB = window.MB || {});
