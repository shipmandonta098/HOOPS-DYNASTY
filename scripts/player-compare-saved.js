/* ==========================================================================
   HOOPS DYNASTY — Player Comparisons: saved comparisons (model: no DOM, no randomness)
   The only thing Player Comparisons stores. A saved comparison is a pair of
   permanent player ids with a name; everything shown for it is recomputed from
   the records when it's opened, so it never goes stale. A player who has left
   every pool (never happens today: retired players are archived) is reported
   missing rather than dropped.

   Stored in the save (schema 49):
     save.playerCompare = { version: 1, nextId, saved: [Saved] }   newest first, at most MAX
     Saved = { id: 'pcs-N', a: playerId, b: playerId, name, created (league date) }

   API:
     ensure(save) / isValid(store)
     list(save)                      -> [Saved & { aName, bName, missing: bool }]
     add(save, a, b, name)           -> Saved (the same pair again renames and moves it to the top)
     rename(save, id, name) / remove(save, id) -> bool
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPlayerCompareSaved = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = 1, MAX = 25, NAME_MAX = 60;
  var node = typeof module === 'object' && module.exports;
  var G = typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : {};
  function PC() { try { return node ? require('./player-compare.js') : G.HDPlayerCompare; } catch (e) { return null; } }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clean(name) { return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, NAME_MAX); }

  function ensure(save) {
    var s = save.playerCompare;
    if (!isObj(s)) s = save.playerCompare = {};
    if (s.version !== VERSION) s.version = VERSION;
    if (!Array.isArray(s.saved)) s.saved = [];
    if (!Number.isInteger(s.nextId) || s.nextId < 1) s.nextId = 1;
    return s;
  }
  function isValid(s) {
    if (s === undefined) return true;
    if (!isObj(s) || !Array.isArray(s.saved) || !Number.isInteger(s.nextId)) return false;
    return s.saved.length <= MAX && s.saved.every(function (x) {
      return isObj(x) && typeof x.id === 'string' && typeof x.a === 'string' && typeof x.b === 'string' && x.a !== x.b && typeof x.name === 'string' && typeof x.created === 'string';
    });
  }
  function nameFor(save, id) { var x = PC() ? PC().find(save, id) : null; return x ? PC().nameOf(x.player) : null; }

  function list(save) {
    var s = save.playerCompare;
    if (!s || !Array.isArray(s.saved)) return [];
    return s.saved.map(function (x) {
      var an = nameFor(save, x.a), bn = nameFor(save, x.b);
      return { id: x.id, a: x.a, b: x.b, name: x.name, created: x.created, aName: an, bName: bn, missing: !an || !bn };
    });
  }
  function add(save, a, b, name) {
    if (!a || !b || a === b) return null;
    var s = ensure(save), nm = clean(name);
    var same = s.saved.filter(function (x) { return (x.a === a && x.b === b) || (x.a === b && x.b === a); })[0];
    if (same) {
      s.saved.splice(s.saved.indexOf(same), 1);
      same.a = a; same.b = b; if (nm) same.name = nm;
      s.saved.unshift(same);
      return same;
    }
    if (!nm) nm = [nameFor(save, a), nameFor(save, b)].map(function (n) { return n || 'Unknown player'; }).join(' vs ');
    var rec = { id: 'pcs-' + s.nextId++, a: a, b: b, name: nm, created: save.calendar.currentDate };
    s.saved.unshift(rec);
    if (s.saved.length > MAX) s.saved.length = MAX;
    return rec;
  }
  function rename(save, id, name) {
    var s = save.playerCompare, nm = clean(name);
    var x = s && s.saved.filter(function (r) { return r.id === id; })[0];
    if (!x || !nm) return false;
    x.name = nm;
    return true;
  }
  function remove(save, id) {
    var s = save.playerCompare;
    if (!s) return false;
    var i = s.saved.map(function (r) { return r.id; }).indexOf(id);
    if (i === -1) return false;
    s.saved.splice(i, 1);
    return true;
  }

  return { VERSION: VERSION, MAX: MAX, ensure: ensure, isValid: isValid, list: list, add: add, rename: rename, remove: remove };
});
