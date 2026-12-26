// A short running log, kept on the screen and copied to the broker so it can be read from
// logs.html on a computer. Passwords, keys and sign-in codes are blanked before anything is kept.
(function (MB) {
  const KEY = 'mb-log', MAX = 80;
  const scrub = (s) => String(s)
    .replace(/((?:key|api_key|code|token|password|pass|secret)=)[^&\s"']+/gi, '$1***')
    .replace(/(Bearer |Basic )\S+/g, '$1***')
    .replace(/(wss?:\/\/)[^\/\s@]+@/g, '$1***@')
    .slice(0, 300);
  MB.logger = function () {
    let lines = [];
    try { lines = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { /* start fresh */ }
    const log = {
      changed: lines.length > 0,
      add(text) {
        const line = scrub(text), last = lines[lines.length - 1];
        if (last && last.text === line) { last.times = (last.times || 1) + 1; last.at = Date.now(); }
        else lines.push({ at: Date.now(), text: line });
        lines = lines.slice(-MAX);
        log.changed = true;
        try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch (e) { /* storage full */ }
      },
      lines: () => lines.slice()
    };
    return log;
  };
  // Also record anything the app warns about, and any crash.
  MB.captureErrors = function (log) {
    ['warn', 'error'].forEach((level) => {
      const plain = console[level].bind(console);
      console[level] = (...args) => {
        plain(...args);
        log.add(level + ': ' + args.map((a) => (a && a.message) || a).join(' '));
      };
    });
    window.addEventListener('error', (e) => log.add('crash: ' + e.message + ' (' + String(e.filename).split('/').pop() + ':' + e.lineno + ')'));
    window.addEventListener('unhandledrejection', (e) => log.add('crash: ' + ((e.reason && e.reason.message) || e.reason)));
  };
})(window.MB = window.MB || {});
