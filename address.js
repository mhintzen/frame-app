// Accepts just the address shown in the EMQX console and adds the rest.
(function (MB) {
  MB.brokerAddress = function (s) {
    s = String(s || '').trim();
    return !s || /^wss?:\/\//i.test(s) ? s : 'wss://' + s.replace(/\/.*$/, '').replace(/:\d+$/, '') + ':8084/mqtt';
  };
})(window.MB = window.MB || {});
