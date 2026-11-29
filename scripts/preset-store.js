/* ==========================================================================
   HOOPS DYNASTY — preset storage (the only code that touches preset storage)
   Presets live apart from dynasty saves, in their own IndexedDB database
   "hoops-dynasty-presets" (store "presets", keyed by preset id), so they
   survive deleting dynasties, refreshing, and reopening the game. Franchise
   presets can carry uploaded logos (data URLs), which is why IndexedDB is
   used rather than localStorage. If IndexedDB is unavailable (some private
   modes) the same API runs on localStorage ("hoopsDynasty.presets").

   API (window.HDPresetStore) — every method returns a Promise
     list(category)       -> presets[] (migrated to the current format)
     get(id)              -> preset | null
     put(preset)          -> preset   (validated; create or replace)
     remove(id)           -> void
     markUsed(id)         -> preset   (lastUsedAt = now)
     subscribe(fn)        -> unsubscribe
   ========================================================================== */
(function (root) {
  'use strict';

  var P = root.HDPresets;
  var DB_NAME = 'hoops-dynasty-presets';
  var DB_VERSION = 1;
  var LS_KEY = 'hoopsDynasty.presets';
  var listeners = [];

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function emit(e) { listeners.slice().forEach(function (fn) { try { fn(e); } catch (err) { /* ignore */ } }); }

  function StoreError(message) { this.name = 'StoreError'; this.message = message; }
  StoreError.prototype = Object.create(Error.prototype);
  function toError(err) {
    if (err instanceof StoreError) return err;
    var n = err && err.name;
    if (n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED') return new StoreError('There isn’t enough storage space on this device to save the preset.');
    return new StoreError('The preset couldn’t be saved. Please try again.');
  }

  function idb(db) {
    function tx(mode, work) {
      return new Promise(function (resolve, reject) {
        var t;
        try { t = db.transaction(['presets'], mode); } catch (err) { reject(toError(err)); return; }
        var result;
        t.oncomplete = function () { resolve(result); };
        t.onerror = function () { reject(toError(t.error)); };
        t.onabort = function () { reject(toError(t.error)); };
        work(t.objectStore('presets'), function (v) { result = v; });
      });
    }
    return {
      all: function () { return tx('readonly', function (s, set) { var r = s.getAll(); r.onsuccess = function () { set(r.result || []); }; }); },
      put: function (p) { return tx('readwrite', function (s) { s.put(p); }); },
      remove: function (id) { return tx('readwrite', function (s) { s.delete(id); }); }
    };
  }

  function ls() {
    var store;
    try { store = root.localStorage; } catch (e) { store = null; }
    function read() { try { return JSON.parse(store.getItem(LS_KEY) || '[]'); } catch (e) { return []; } }
    function write(list) {
      return new Promise(function (resolve, reject) {
        try { store.setItem(LS_KEY, JSON.stringify(list)); resolve(); } catch (err) { reject(toError(err)); }
      });
    }
    return {
      all: function () { return Promise.resolve(store ? read() : []); },
      put: function (p) { var l = read().filter(function (x) { return x.id !== p.id; }); l.push(p); return write(l); },
      remove: function (id) { return write(read().filter(function (x) { return x.id !== id; })); }
    };
  }

  var backendPromise = null;
  function backend() {
    if (backendPromise) return backendPromise;
    backendPromise = new Promise(function (resolve) {
      var factory;
      try { factory = root.indexedDB; } catch (e) { factory = null; }
      if (!factory) { resolve(ls()); return; }
      var req;
      try { req = factory.open(DB_NAME, DB_VERSION); } catch (e) { resolve(ls()); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('presets')) db.createObjectStore('presets', { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(idb(req.result)); };
      req.onerror = function () { resolve(ls()); };
      req.onblocked = function () { resolve(ls()); };
    });
    return backendPromise;
  }

  function all() {
    return backend().then(function (b) { return b.all(); }).then(function (rows) {
      return rows.map(function (p) { try { return P.migrate(p); } catch (e) { return null; } })
        .filter(function (p) { return p && P.validate(p).valid; });
    });
  }

  var api = {
    list: function (category) {
      return all().then(function (rows) { return rows.filter(function (p) { return !category || p.category === category; }); });
    },
    get: function (id) {
      return all().then(function (rows) { return clone(rows.filter(function (p) { return p.id === id; })[0] || null); });
    },
    put: function (preset) {
      var p = P.migrate(preset);
      var v = P.validate(p);
      if (!v.valid) return Promise.reject(new StoreError(v.errors[0]));
      return backend().then(function (b) { return b.put(clone(p)); }).then(function () { emit({ type: 'put', id: p.id }); return clone(p); });
    },
    remove: function (id) {
      return backend().then(function (b) { return b.remove(id); }).then(function () { emit({ type: 'remove', id: id }); });
    },
    markUsed: function (id) {
      return api.get(id).then(function (p) {
        if (!p) return null;
        p.lastUsedAt = new Date().toISOString();
        return api.put(p);
      });
    },
    subscribe: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },
    StoreError: StoreError
  };

  root.HDPresetStore = api;
})(typeof self !== 'undefined' ? self : this);
