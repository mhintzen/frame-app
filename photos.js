// Photo sources. list() -> [{id, folder:'album'|'now', added, by}], load(id) -> data URL.
(function (MB) {
  // Real screens: the Apps Script in apps-script/Code.gs. It returns the album plus the
  // "Show now" folder belonging to this screen.
  MB.scriptPhotos = function (cfg) {
    const call = async (params) => {
      const q = new URLSearchParams(Object.assign({ key: cfg.photoKey, side: cfg.side }, params));
      const res = await fetch(cfg.photoUrl + '?' + q.toString());
      const body = await res.json();
      if (body.error) throw new Error(body.error);
      return body;
    };
    return {
      list: async () => (await call({ action: 'list' })).photos,
      load: async (id) => {
        const p = await call({ action: 'photo', id: id });
        return 'data:' + p.type + ';base64,' + p.data;
      }
    };
  };
})(window.MB = window.MB || {});
