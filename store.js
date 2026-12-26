// Small key/value store: IndexedDB on a real screen, memory in the demo.
(function (MB) {
  MB.memoryStore = function () {
    const data = { doodles: new Map(), photos: new Map() };
    return {
      get: async (s, id) => data[s].get(id),
      put: async (s, v) => { data[s].set(v.id, v); },
      del: async (s, id) => { data[s].delete(id); },
      all: async (s) => Array.from(data[s].values())
    };
  };
  MB.idbStore = function (name) {
    let db;
    const open = new Promise((ok, fail) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('doodles', { keyPath: 'id' });
        r.result.createObjectStore('photos', { keyPath: 'id' });
      };
      r.onsuccess = () => { db = r.result; ok(); };
      r.onerror = () => fail(r.error);
    });
    const run = async (s, mode, fn) => {
      await open;
      return new Promise((ok, fail) => {
        const tx = db.transaction(s, mode);
        const req = fn(tx.objectStore(s));
        tx.oncomplete = () => ok(req.result);
        tx.onerror = tx.onabort = () => fail(tx.error);
      });
    };
    return {
      get: (s, id) => run(s, 'readonly', (o) => o.get(id)),
      put: (s, v) => run(s, 'readwrite', (o) => o.put(v)),
      del: (s, id) => run(s, 'readwrite', (o) => o.delete(id)),
      all: (s) => run(s, 'readonly', (o) => o.getAll())
    };
  };
})(window.MB = window.MB || {});
