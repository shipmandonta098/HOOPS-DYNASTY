/* ==========================================================================
   HOOPS DYNASTY — save manager (the only code that touches dynasty storage)

   STORAGE
     IndexedDB database "hoops-dynasty" (v2) with three object stores:
       dynasties  — the save, keyed by dynasty id, without its completed seasons
       archives   — each completed season's archived rosters, league stats and
                    schedule (HDDynasty.splitArchive), keyed "<id>|v<schema>|rh:2025";
                    written once (they never change after the rollover) and
                    rewritten after a schema migration or an import that replaces
       summaries  — the small card view (HDDynasty.summarize), same key
     All are written in ONE transaction, and a write only resolves after
     the transaction commits, so success is never reported for a failed save.
     Reading joins the save back together (HDDynasty.joinArchive); saves
     written before v2 (one complete record) load as they are.

     If IndexedDB is unavailable (some private-browsing modes), the same API
     runs on localStorage instead (keys "hoopsDynasty.dynasty.<id>" plus an
     index "hoopsDynasty.dynasties"). Display preferences
     ("hoopsDynasty.preferences") are never read or written here.

   MIGRATION
     Before this system, a single dynasty lived in localStorage under
     "hoopsDynasty.save" (format 1). On first start it is upgraded to the
     current format and stored as its own dynasty (same id, all data kept).
     Only after that write commits is the old key renamed to
     "hoopsDynasty.save.legacy" (kept as a backup, never re-imported).
     Saves from older formats already in storage are upgraded once at
     start-up (HDDynasty.migrate) and written back, so generated data such
     as rosters and owners is created exactly once and then persisted. A
     save that can't be upgraded is left untouched.

   API (window.HDSaves) — every method returns a Promise
     ready()                 -> backend name ('indexeddb' | 'localstorage')
     list()                  -> summaries[]
     get(id)                 -> full dynasty (deep copy) | null
     has(id)                 -> boolean
     mostRecent()            -> summary of the most recently played | null
     create(dynasty)         -> summary   (rejects if the id already exists)
     update(dynasty)         -> summary   (rejects if it doesn't exist)
     markPlayed(id)          -> full dynasty with lastPlayedAt = now
     remove(id)              -> void
     exportFile(id)          -> { filename, text }   (read-only)
     parseImport(text)       -> dynasty   (throws HDDynasty.ImportError)
     importDynasty(d, mode)  -> summary   mode: 'new' | 'replace' | 'separate'
     subscribe(fn)           -> unsubscribe; fn({ type, id }) after changes
     snapshot(dynasty, label, opts)-> snapshot meta   (a recovery point: Commissioner Mode)
     snapshots(id)              -> meta[] newest first: { key, label, createdAt, date, seasonYear }
     restoreSnapshot(id, key)   -> full dynasty, written back   (rejects 'invalid' for a snapshot
                                   from an earlier season: its archived seasons no longer line up)
     removeSnapshot(key)        -> void

   RECOVERY SNAPSHOTS  the dynasty's hot record (HDDynasty.splitArchive) as it
   stood, keyed "snap|<id>|<time>" in the archives store (outside "<id>|", so
   saving never prunes them) or "hoopsDynasty.snap.<id>" in localStorage. The
   newest SNAP_KEEP per dynasty are kept; remove(id) deletes them too.
   snapshot(dynasty, label, { undo: true }) saves a Commissioner undo point:
   the newest UNDO_KEEP of those are kept on their own budget (they never push
   out a recovery point) and snapshots() doesn't list them. A
   restore joins the snapshot with the dynasty's current archived seasons, so
   only a snapshot from the current season can be restored.

   Failures reject with SaveError { code: 'unavailable' | 'quota' |
   'exists' | 'not-found' | 'invalid' | 'failed', message }.
   ========================================================================== */
(function (root) {
  'use strict';

  var D = root.HDDynasty;

  var DB_NAME = 'hoops-dynasty';
  var DB_VERSION = 2;
  var LEGACY_KEY = 'hoopsDynasty.save';
  var LEGACY_BACKUP_KEY = 'hoopsDynasty.save.legacy';
  var LS_PREFIX = 'hoopsDynasty.dynasty.';
  var LS_INDEX = 'hoopsDynasty.dynasties';
  var LS_SNAP = 'hoopsDynasty.snap.';
  var SNAP_KEEP = 5;
  var UNDO_KEEP = 10;   // Commissioner undo points (opts.undo): pruned on their own, never listed as recovery points

  /* --- Errors ---------------------------------------------------------------- */

  var MESSAGES = {
    unavailable: 'Saving isn’t available in this browser (storage is blocked or in private mode).',
    quota: 'There isn’t enough storage space on this device to save.',
    exists: 'A dynasty with this ID already exists.',
    'not-found': 'That dynasty couldn’t be found. It may have been deleted.',
    invalid: 'This dynasty’s data is invalid and wasn’t saved.',
    failed: 'The save couldn’t be completed. Please try again.'
  };

  function SaveError(code, message) {
    this.name = 'SaveError';
    this.code = code;
    this.message = message || MESSAGES[code] || MESSAGES.failed;
  }
  SaveError.prototype = Object.create(Error.prototype);

  function toSaveError(err) {
    if (err instanceof SaveError) return err;
    var name = err && err.name;
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return new SaveError('quota');
    if (name === 'SecurityError' || name === 'InvalidStateError') return new SaveError('unavailable');
    return new SaveError('failed');
  }

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  /* --- IndexedDB backend --------------------------------------------------- */

  function idbBackend(db) {
    function tx(stores, mode, work) {
      return new Promise(function (resolve, reject) {
        var t;
        try { t = db.transaction(stores, mode); } catch (err) { reject(toSaveError(err)); return; }
        var result, failure;
        t.oncomplete = function () { resolve(result); };            // committed
        t.onerror = function () { reject(toSaveError(failure || t.error)); };
        t.onabort = function () { reject(toSaveError(failure || t.error)); };
        // fail(): an error thrown inside a request callback aborts the transaction with that error
        var fail = function (err) { failure = err; try { t.abort(); } catch (e) { reject(toSaveError(err)); } };
        try {
          work(t, function (value) { result = value; }, fail);
        } catch (err) {
          try { t.abort(); } catch (e) { /* already finished */ }
          reject(toSaveError(err));
        }
      });
    }
    function request(req, set, map) {
      req.onsuccess = function () { set(map ? map(req.result) : req.result); };
    }
    return {
      name: 'indexeddb',
      get: function (id) {
        return tx(['dynasties', 'archives'], 'readonly', function (t, set, fail) {
          var req = t.objectStore('dynasties').get(id);
          req.onsuccess = function () {
            var hot = req.result || null;
            if (!hot || !hot.coldParts || !hot.coldParts.length) { if (hot) delete hot.coldParts; set(hot); return; }
            // the completed seasons written with this record's schema version
            var prefix = id + '|v' + hot.schemaVersion + '|', parts = {};
            var all = t.objectStore('archives').getAll(range(id));
            all.onsuccess = function () {
              all.result.forEach(function (r) { if (r.key.indexOf(prefix) === 0) parts[r.key.slice(prefix.length)] = r.data; });
              try { set(D.joinArchive(hot, parts)); }   // a missing part throws: the read fails, nothing is lost
              catch (err) { fail(err); }
            };
          };
        });
      },
      // whether a dynasty is stored, without reading (and deserializing) the whole record
      exists: function (id) {
        return tx(['dynasties'], 'readonly', function (t, set) {
          request(t.objectStore('dynasties').count(id), set, function (n) { return n > 0; });
        });
      },
      list: function () {
        return tx(['summaries'], 'readonly', function (t, set) {
          request(t.objectStore('summaries').getAll(), set);
        });
      },
      // opts.fresh: rewrite every completed season (an import replacing a save with the same id)
      put: function (dynasty, summary, opts) {
        var split = D.splitArchive(dynasty), id = dynasty.id, version = dynasty.schemaVersion;
        return tx(['dynasties', 'summaries', 'archives'], 'readwrite', function (t, set, fail) {
          var arch = t.objectStore('archives');
          var keys = arch.getAllKeys(range(id));
          keys.onsuccess = function () { try { save(); } catch (err) { fail(err); } };
          function save() {
            var have = {}, want = {};
            keys.result.forEach(function (k) { have[k] = true; });
            split.parts.forEach(function (p) {
              var key = id + '|v' + version + '|' + p.key;
              want[key] = true;
              if (!have[key] || (opts && opts.fresh)) store(arch, { key: key, data: p.data });   // new, migrated or replaced
            });
            keys.result.forEach(function (k) { if (!want[k]) arch.delete(k); });               // stale versions / removed seasons
            store(t.objectStore('dynasties'), split.hot);
            t.objectStore('summaries').put(summary);
          }
        });
      },
      remove: function (id) {
        return tx(['dynasties', 'summaries', 'archives'], 'readwrite', function (t) {
          t.objectStore('dynasties').delete(id);
          t.objectStore('summaries').delete(id);
          t.objectStore('archives').delete(range(id));
          t.objectStore('archives').delete(range('snap|' + id));
        });
      },
      snapPut: function (rec) {
        return tx(['archives'], 'readwrite', function (t) { store(t.objectStore('archives'), rec); });
      },
      snapAll: function (id) {
        return tx(['archives'], 'readonly', function (t, set) { request(t.objectStore('archives').getAll(range('snap|' + id)), set); });
      },
      snapDelete: function (key) {
        return tx(['archives'], 'readwrite', function (t) { t.objectStore('archives').delete(key); });
      }
    };
  }
  // Every archive record of one dynasty ("<id>|…")
  function range(id) { return IDBKeyRange.bound(id + '|', id + '|\uffff'); }
  // put() stores its own structured clone; anything that can't be cloned falls back to plain JSON
  function store(os, value) {
    try { os.put(value); }
    catch (err) { if (err && err.name === 'DataCloneError') os.put(clone(value)); else throw err; }
  }

  function openIndexedDB() {
    return new Promise(function (resolve, reject) {
      var idb;
      try { idb = root.indexedDB; } catch (err) { idb = null; }
      if (!idb) { reject(new SaveError('unavailable')); return; }
      var req;
      try { req = idb.open(DB_NAME, DB_VERSION); } catch (err) { reject(toSaveError(err)); return; }
      var timer = setTimeout(function () { reject(new SaveError('unavailable')); }, 4000);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('dynasties')) db.createObjectStore('dynasties', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('summaries')) db.createObjectStore('summaries', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('archives')) db.createObjectStore('archives', { keyPath: 'key' });
      };
      req.onsuccess = function () {
        clearTimeout(timer);
        var db = req.result;
        // Another tab upgrading the schema later: let it, then reload state.
        db.onversionchange = function () { db.close(); };
        resolve(idbBackend(db));
      };
      req.onerror = function () { clearTimeout(timer); reject(toSaveError(req.error)); };
      req.onblocked = function () { /* wait; the timeout handles a stuck open */ };
    });
  }

  /* --- localStorage fallback backend ------------------------------------- */

  function lsBackend(ls) {
    function readIndex() {
      try { return JSON.parse(ls.getItem(LS_INDEX) || '[]'); } catch (err) { return []; }
    }
    return {
      name: 'localstorage',
      get: function (id) {
        return Promise.resolve().then(function () {
          var raw = ls.getItem(LS_PREFIX + id);
          return raw ? JSON.parse(raw) : null;
        });
      },
      exists: function (id) {
        return Promise.resolve().then(function () { return ls.getItem(LS_PREFIX + id) !== null; });
      },
      list: function () {
        return Promise.resolve().then(readIndex);
      },
      put: function (dynasty, summary) {
        return Promise.resolve().then(function () {
          var key = LS_PREFIX + dynasty.id;
          var previous = ls.getItem(key);
          try {
            ls.setItem(key, JSON.stringify(dynasty));
            var index = readIndex().filter(function (s) { return s.id !== summary.id; });
            index.push(summary);
            ls.setItem(LS_INDEX, JSON.stringify(index));
          } catch (err) {
            // roll back so the dynasty and index never disagree
            try { if (previous === null) ls.removeItem(key); else ls.setItem(key, previous); } catch (e) { /* ignore */ }
            throw toSaveError(err);
          }
        });
      },
      remove: function (id) {
        return Promise.resolve().then(function () {
          try {
            ls.setItem(LS_INDEX, JSON.stringify(readIndex().filter(function (s) { return s.id !== id; })));
            ls.removeItem(LS_PREFIX + id);
            ls.removeItem(LS_SNAP + id);
          } catch (err) { throw toSaveError(err); }
        });
      },
      snapPut: function (rec) {
        return Promise.resolve().then(function () {
          var all = readSnaps(rec.id).filter(function (r) { return r.key !== rec.key; }).concat([rec]);
          try { ls.setItem(LS_SNAP + rec.id, JSON.stringify(all)); } catch (err) { throw toSaveError(err); }
        });
      },
      snapAll: function (id) { return Promise.resolve().then(function () { return readSnaps(id); }); },
      snapDelete: function (key) {
        return Promise.resolve().then(function () {
          var id = key.split('|')[1], all = readSnaps(id).filter(function (r) { return r.key !== key; });
          try { ls.setItem(LS_SNAP + id, JSON.stringify(all)); } catch (err) { throw toSaveError(err); }
        });
      }
    };
    function readSnaps(id) { try { return JSON.parse(ls.getItem(LS_SNAP + id) || '[]'); } catch (err) { return []; } }
  }

  function localStorageOrNull() {
    try {
      var ls = root.localStorage;
      var probe = 'hoopsDynasty.__probe';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    } catch (err) {
      return null;
    }
  }

  /* --- Manager ------------------------------------------------------------- */

  var backendPromise = null;
  var listeners = [];

  function emit(event) {
    listeners.slice().forEach(function (fn) {
      try { fn(event); } catch (err) { /* a broken listener must not break saving */ }
    });
  }

  function backend() {
    if (!backendPromise) {
      backendPromise = openIndexedDB()
        .catch(function () {
          var ls = localStorageOrNull();
          if (!ls) throw new SaveError('unavailable');
          return lsBackend(ls);
        })
        .then(function (b) {
          return migrateLegacy(b)
            .then(function () { return upgradeStored(b); })
            .then(function () { return b; });
        });
    }
    return backendPromise;
  }

  // One-time move of the pre-multi-save single slot into the new storage.
  function migrateLegacy(b) {
    var ls = localStorageOrNull();
    var raw = null;
    try { raw = ls && ls.getItem(LEGACY_KEY); } catch (err) { raw = null; }
    if (!raw) return Promise.resolve();

    var dynasty;
    try {
      dynasty = D.migrate(JSON.parse(raw));
      if (!D.validateDynasty(dynasty).valid) throw new Error('invalid');
    } catch (err) {
      // Unreadable legacy data: leave it exactly where it is, untouched.
      if (root.console) console.warn('[Hoops Dynasty] A legacy save could not be migrated and was left in place.');
      return Promise.resolve();
    }

    return b.get(dynasty.id).then(function (existing) {
      return existing ? null : b.put(dynasty, D.summarize(dynasty));
    }).then(function () {
      // Committed: keep the original as a backup under a key we never import.
      try {
        ls.setItem(LEGACY_BACKUP_KEY, raw);
        ls.removeItem(LEGACY_KEY);
      } catch (err) { /* backup failed: the legacy key stays; migration is idempotent */ }
    }).catch(function () {
      if (root.console) console.warn('[Hoops Dynasty] Legacy save migration will be retried next start.');
    });
  }

  // Upgrade every stored save that predates the current format, persisting
  // the result. Failures leave the original save exactly as it was.
  function upgradeStored(b) {
    return b.list().then(function (rows) {
      var stale = rows.filter(function (r) { return r.schemaVersion !== D.SCHEMA_VERSION; });
      return stale.reduce(function (chain, row) {
        return chain.then(function () {
          return b.get(row.id).then(function (raw) {
            if (!raw || raw.schemaVersion === D.SCHEMA_VERSION) return null;
            var upgraded = D.migrate(raw);
            if (!D.validateDynasty(upgraded).valid) throw new Error('invalid after migration');
            return b.put(upgraded, D.summarize(upgraded));
          }).catch(function () {
            if (root.console) console.warn('[Hoops Dynasty] Save ' + row.id + ' could not be upgraded and was left unchanged.');
          });
        });
      }, Promise.resolve());
    });
  }

  // Read + upgrade older formats transparently (safety net; start-up
  // upgrade normally means everything is already current).
  function loadFull(b, id) {
    return b.get(id).then(function (raw) {
      if (!raw) return null;
      return raw.schemaVersion === D.SCHEMA_VERSION ? raw : D.migrate(raw);
    });
  }

  function write(b, dynasty, opts) {
    var check = D.validateDynasty(dynasty);
    if (!check.valid) return Promise.reject(new SaveError('invalid', MESSAGES.invalid + ' (' + check.errors[0] + ')'));
    var summary = D.summarize(dynasty);
    // both backends copy as they store (IndexedDB clones, localStorage stringifies): no extra deep copy here
    return b.put(dynasty, summary, opts).then(function () { return summary; });
  }

  function snapMeta(r) { return { key: r.key, label: r.label, createdAt: r.createdAt, date: r.date, seasonYear: r.seasonYear }; }
  function byRecent(a, b) {
    return (Date.parse(b.lastPlayedAt) || 0) - (Date.parse(a.lastPlayedAt) || 0);
  }

  var api = {
    SaveError: SaveError,

    ready: function () {
      return backend().then(function (b) { return b.name; });
    },

    list: function () {
      return backend().then(function (b) { return b.list(); }).then(function (rows) {
        return rows.slice().sort(byRecent);
      });
    },

    get: function (id) {
      return backend().then(function (b) { return loadFull(b, id); });
    },

    has: function (id) {
      return backend().then(function (b) { return b.exists(id); });
    },

    mostRecent: function () {
      return api.list().then(function (rows) { return rows[0] || null; });
    },

    create: function (dynasty) {
      return backend().then(function (b) {
        return b.exists(dynasty.id).then(function (existing) {
          if (existing) throw new SaveError('exists');   // never overwrite on create
          return write(b, dynasty);
        });
      }).then(function (summary) {
        emit({ type: 'create', id: dynasty.id });
        return summary;
      });
    },

    update: function (dynasty) {
      return backend().then(function (b) {
        return b.exists(dynasty.id).then(function (existing) {
          if (!existing) throw new SaveError('not-found');
          // write() stores a deep copy; a shallow copy here keeps the caller's object untouched
          var next = Object.assign({}, dynasty, { updatedAt: new Date().toISOString() });
          return write(b, next);
        });
      }).then(function (summary) {
        emit({ type: 'update', id: dynasty.id });
        return summary;
      });
    },

    markPlayed: function (id) {
      var result;
      return backend().then(function (b) {
        return loadFull(b, id).then(function (dynasty) {
          if (!dynasty) throw new SaveError('not-found');
          dynasty.lastPlayedAt = new Date().toISOString();
          result = dynasty;
          return write(b, dynasty);
        });
      }).then(function () {
        emit({ type: 'played', id: id });
        return result;                       // freshly read from storage: nothing else holds it
      });
    },

    remove: function (id) {
      return backend().then(function (b) {
        return b.exists(id).then(function (existing) {
          if (!existing) throw new SaveError('not-found');
          return b.remove(id);
        });
      }).then(function () {
        emit({ type: 'remove', id: id });
      });
    },

    // Recovery snapshots (Commissioner Mode): see RECOVERY SNAPSHOTS above
    snapshot: function (dynasty, label, opts) {
      var undo = !!(opts && opts.undo);
      return backend().then(function (b) {
        if (!dynasty || !dynasty.id || !dynasty.calendar) throw new SaveError('invalid');
        var now = Date.now(), rec = {
          key: 'snap|' + dynasty.id + '|' + String(now).padStart(15, '0'), snap: true, id: dynasty.id, label: String(label || 'Recovery point'),
          createdAt: new Date(now).toISOString(), date: dynasty.calendar.currentDate, seasonYear: dynasty.calendar.seasonYear,
          schemaVersion: dynasty.schemaVersion, data: D.splitArchive(clone(dynasty)).hot
        };
        if (undo) rec.undo = true;
        return b.snapPut(rec).then(function () { return b.snapAll(dynasty.id); }).then(function (all) {
          var old = all.filter(function (x) { return !!x.undo === undo; }).sort(function (x, y) { return x.key < y.key ? 1 : -1; }).slice(undo ? UNDO_KEEP : SNAP_KEEP);
          return old.reduce(function (c, r) { return c.then(function () { return b.snapDelete(r.key); }); }, Promise.resolve());
        }).then(function () { return snapMeta(rec); });
      });
    },
    snapshots: function (id) {
      return backend().then(function (b) { return b.snapAll(id); }).then(function (all) {
        return all.filter(function (x) { return !x.undo; }).sort(function (x, y) { return x.key < y.key ? 1 : -1; }).map(snapMeta);
      });
    },
    restoreSnapshot: function (id, key) {
      return backend().then(function (b) {
        return Promise.all([b.snapAll(id), loadFull(b, id)]).then(function (r) {
          var rec = r[0].filter(function (x) { return x.key === key; })[0], current = r[1];
          if (!rec || !current) throw new SaveError('not-found');
          if (rec.seasonYear !== current.calendar.seasonYear) throw new SaveError('invalid', 'That snapshot is from an earlier season and can’t be restored.');
          var parts = {};
          D.splitArchive(current).parts.forEach(function (p) { parts[p.key] = p.data; });
          var restored = D.joinArchive(clone(rec.data), parts);
          if (restored.schemaVersion !== D.SCHEMA_VERSION) restored = D.migrate(restored);
          var check = D.validateDynasty(restored);
          if (!check.valid) throw new SaveError('invalid');
          return write(b, restored).then(function () { emit({ type: 'update', id: id }); return clone(restored); });
        });
      });
    },
    removeSnapshot: function (key) {
      return backend().then(function (b) { return b.snapDelete(key); });
    },

    exportFile: function (id) {
      return api.get(id).then(function (dynasty) {
        if (!dynasty) throw new SaveError('not-found');
        return {
          filename: D.exportFilename(dynasty),
          text: JSON.stringify(D.exportPayload(dynasty), null, 2)
        };
      });
    },

    parseImport: function (text) {
      return Promise.resolve().then(function () { return D.parseExport(text); });
    },

    /**
     * mode 'new'      — id must be free
     * mode 'replace'  — overwrite the save with the same id (user confirmed)
     * mode 'separate' — store under a fresh id; the original stays untouched
     */
    importDynasty: function (dynasty, mode) {
      var next = clone(dynasty);
      return backend().then(function (b) {
        return b.exists(next.id).then(function (existing) {
          if (mode === 'separate') {
            next.id = D.makeId();
            if (D.rebindNews) D.rebindNews(next);     // its news follows the new id
          } else if (mode === 'replace') {
            if (!existing) mode = 'new';
          } else if (existing) {
            throw new SaveError('exists');
          }
          return write(b, next, { fresh: mode === 'replace' });
        });
      }).then(function (summary) {
        emit({ type: 'import', id: next.id, mode: mode });
        return summary;
      });
    },

    subscribe: function (fn) {
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (l) { return l !== fn; }); };
    }
  };

  root.HDSaves = api;
})(typeof self !== 'undefined' ? self : this);
