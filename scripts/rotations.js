/* ==========================================================================
   HOOPS DYNASTY — rotations (the depth chart the game engine plays)
   save.rotations = { teamId: rotation }
   rotation = {
     version: 1,
     minutes:   { playerId: 0–48 }            // the 240-minute pool (5 spots × 48)
     positions: { playerId: { primary, secondary|null } }
     units: { starters: { PG, SG, SF, PF, C }, bench: {…}, closing: {…} }   // player ids
     foulAggression: 0–100                     // 0 conservative … 100 aggressive
     garbage: { enabled, margin (pts), minutes (left in the 4th) }
     savedOn: ISO date
   }
   A team without a saved rotation plays the coach's default (the engine's
   built-in rotation). A saved rotation is used only while it's valid for
   the current roster (exactly 240 minutes, full units of rostered players);
   after a trade or signing it falls back to the default until fixed.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () { return node ? require('./coaches.js') : root.HDCoaches; });
  if (node) module.exports = api;
  else root.HDRotations = api;
})(typeof self !== 'undefined' ? self : this, function (Coaches) {
  'use strict';

  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var TOTAL = 240, MAX = 48;
  // A player with a secondary position spends this share of his minutes there
  var SPLIT = { primary: 0.7, secondary: 0.3 };
  var UNITS = [
    { key: 'starters', label: 'Starting Five', desc: 'Opens the 1st and 3rd quarters (and overtime).' },
    { key: 'bench', label: 'Second Unit', desc: 'Preferred when the starters rest.' },
    { key: 'closing', label: 'Closing Lineup', desc: 'Crunch time: the last 5 minutes of a close 4th quarter (within 10).' }
  ];
  // Foul trouble: when a coach sits a player, by quarter (default fouls before sitting)
  // shift: conservative sits a foul earlier; aggressive leaves him in up to two fouls longer
  function foulShift(aggr) { return aggr <= 20 ? -1 : aggr < 60 ? 0 : aggr < 85 ? 1 : 2; }
  function foulRule(aggr, foulLimit) {
    var lim = foulLimit || 6, sh = foulShift(aggr);
    return { q1: lim - 4 + sh, q2: lim - 3 + sh, q3: lim - 2 + sh, q4: lim - 1 };   // late 4th: sits at lim − 1 (aggressive: never)
  }

  function roster(save, teamId) { return (save.players || []).filter(function (p) { return p.teamId === teamId; }); }

  /** The coach's default rotation for a team (what the engine plays without one). */
  function defaults(save, teamId) {
    var players = roster(save, teamId);
    var lu = (save.lineups || {})[teamId] || {};
    var starterIds = POSITIONS.map(function (k) { return lu[k]; }).filter(Boolean);
    var coach = Coaches() && save.coaches ? Coaches().forTeam(save, teamId) : null;
    var bench = players.filter(function (p) { return starterIds.indexOf(p.id) === -1; })
      .sort(function (a, b) { return (coach ? Coaches().minutesScore(coach, b) - Coaches().minutesScore(coach, a) : b.overall - a.overall) || a.id.localeCompare(b.id); });
    var order = starterIds.concat(bench.map(function (p) { return p.id; }));
    var size = coach ? Coaches().rotationSize(coach) : 9;
    var raw = [36, 34, 33, 32, 31, 26, 22, 18, 13, 9, 6].map(function (m, i) { return i < size ? m : i < size + 1 ? 4 : 0; });
    var sum = raw.slice(0, order.length).reduce(function (a, b) { return a + b; }, 0) || 1;
    var minutes = {}, total = 0;
    order.forEach(function (id, i) { var m = Math.round((raw[i] || 0) * TOTAL / sum); minutes[id] = Math.min(MAX, m); total += minutes[id]; });
    // rounding: settle the difference on the deepest players still in the rotation
    for (var k = order.length - 1; total !== TOTAL && k >= 0; k--) {
      var id2 = order[k];
      if (!minutes[id2] && total < TOTAL) continue;
      var adj = Math.max(-minutes[id2], Math.min(MAX - minutes[id2], TOTAL - total));
      minutes[id2] += adj; total += adj;
    }
    var positions = {};
    players.forEach(function (p) { positions[p.id] = { primary: p.position, secondary: null }; });
    var starters = {}; POSITIONS.forEach(function (k) { starters[k] = lu[k] || null; });
    var benchUnit = {}, used = {};
    // second unit: the top five reserves, each in his own position where possible
    var reserves = order.slice(5).filter(function (id) { return minutes[id] > 0; });
    POSITIONS.forEach(function (k) {
      var pick = reserves.filter(function (id) { return !used[id] && positions[id].primary === k; })[0];
      if (pick) { benchUnit[k] = pick; used[pick] = true; }
    });
    POSITIONS.forEach(function (k) { if (!benchUnit[k]) { var pick = reserves.filter(function (id) { return !used[id]; })[0] || null; benchUnit[k] = pick; if (pick) used[pick] = true; } });
    return {
      version: 1, minutes: minutes, positions: positions,
      units: { starters: starters, bench: benchUnit, closing: Object.assign({}, starters) },
      foulAggression: 50, garbage: { enabled: true, margin: 20, minutes: 5 }, savedOn: null
    };
  }

  /** The team's rotation as the user sees it: saved (fitted to today's roster) or the default. */
  function get(save, teamId) {
    var saved = save.rotations && save.rotations[teamId];
    if (!saved) return defaults(save, teamId);
    var rot = JSON.parse(JSON.stringify(saved));
    var ids = {}; roster(save, teamId).forEach(function (p) { ids[p.id] = p; });
    Object.keys(rot.minutes).forEach(function (id) { if (!ids[id]) delete rot.minutes[id]; });
    Object.keys(ids).forEach(function (id) {
      if (rot.minutes[id] == null) rot.minutes[id] = 0;
      if (!rot.positions[id]) rot.positions[id] = { primary: ids[id].position, secondary: null };
    });
    Object.keys(rot.positions).forEach(function (id) { if (!ids[id]) delete rot.positions[id]; });
    UNITS.forEach(function (u) { POSITIONS.forEach(function (k) { if (rot.units[u.key][k] && !ids[rot.units[u.key][k]]) rot.units[u.key][k] = null; }); });
    return rot;
  }

  /** -> { valid, total, delta, errors: [text], warnings: [text] } */
  function validate(save, teamId, rot) {
    var errors = [], warnings = [];
    var ids = {}; roster(save, teamId).forEach(function (p) { ids[p.id] = p; });
    var total = 0;
    Object.keys(rot.minutes).forEach(function (id) {
      var m = rot.minutes[id];
      if (!Number.isInteger(m) || m < 0 || m > MAX) errors.push('Minutes must be whole numbers from 0 to 48.');
      if (!ids[id]) errors.push('A player in the rotation is no longer on the team.');
      total += m;
    });
    var delta = total - TOTAL;
    if (delta > 0) errors.unshift(total + '/' + TOTAL + ' minutes allocated. Remove ' + delta + (delta === 1 ? ' minute.' : ' minutes.'));
    else if (delta < 0) errors.unshift(total + '/' + TOTAL + ' minutes allocated. Add ' + (-delta) + (delta === -1 ? ' minute.' : ' minutes.'));
    UNITS.forEach(function (u) {
      var list = POSITIONS.map(function (k) { return rot.units[u.key][k]; });
      if (list.some(function (id) { return !id || !ids[id]; })) errors.push(u.label + ': fill all five spots.');
      else if (new Set(list).size !== 5) errors.push(u.label + ': a player can only fill one spot.');
      else if (list.some(function (id) { return !(rot.minutes[id] > 0); })) errors.push(u.label + ': everyone in it needs minutes.');
      else POSITIONS.forEach(function (k) {
        var id = rot.units[u.key][k], ps = rot.positions[id] || {};
        if (ps.primary !== k && ps.secondary !== k) warnings.push(u.label + ': ' + ids[id].firstName + ' ' + ids[id].lastName + ' plays out of position at ' + k + '.');
      });
    });
    var sp = spill(rot);
    POSITIONS.forEach(function (k) { if (sp[k] < 30) warnings.push(k + ' is thin: only ' + Math.round(sp[k]) + ' minutes cover the position.'); });
    if (!(rot.foulAggression >= 0 && rot.foulAggression <= 100)) errors.push('Foul trouble setting is out of range.');
    var g = rot.garbage || {};
    if (!(g.margin >= 10 && g.margin <= 40 && g.minutes >= 1 && g.minutes <= 12)) errors.push('Garbage time settings are out of range.');
    return { valid: errors.length === 0, total: total, delta: delta, errors: errors, warnings: warnings };
  }

  /** Minutes covered at each position (secondary positions take a share). */
  function spill(rot) {
    var out = {}; POSITIONS.forEach(function (k) { out[k] = 0; });
    Object.keys(rot.minutes).forEach(function (id) {
      var m = rot.minutes[id], ps = rot.positions[id];
      if (!m || !ps) return;
      if (ps.secondary && ps.secondary !== ps.primary) { out[ps.primary] += m * SPLIT.primary; out[ps.secondary] += m * SPLIT.secondary; }
      else out[ps.primary] += m;
    });
    return out;
  }

  /** Store a valid rotation; the starting five also becomes the team's lineup. */
  function store(save, teamId, rot) {
    var check = validate(save, teamId, rot);
    if (!check.valid) return check;
    if (!save.rotations) save.rotations = {};
    rot.savedOn = save.calendar.currentDate;
    save.rotations[teamId] = JSON.parse(JSON.stringify(rot));
    save.lineups[teamId] = Object.assign({}, rot.units.starters);
    return check;
  }
  function reset(save, teamId) { if (save.rotations) delete save.rotations[teamId]; }

  /** What the engine needs (null: play the coach's default). */
  function forEngine(save, teamId) {
    if (!save.rotations || !save.rotations[teamId]) return null;
    var rot = get(save, teamId);
    if (!validate(save, teamId, rot).valid) return null;
    return {
      minutes: rot.minutes, positions: rot.positions,
      starters: POSITIONS.map(function (k) { return rot.units.starters[k]; }),
      bench: POSITIONS.map(function (k) { return rot.units.bench[k]; }),
      closing: POSITIONS.map(function (k) { return rot.units.closing[k]; }),
      foulAggression: rot.foulAggression, garbage: rot.garbage
    };
  }

  function isValid(save) {
    var r = save.rotations;
    if (r === undefined) return true;
    return !!r && typeof r === 'object' && Object.keys(r).every(function (id) { var x = r[id]; return x && x.minutes && x.units && x.positions; });
  }

  return { POSITIONS: POSITIONS, TOTAL: TOTAL, MAX: MAX, SPLIT: SPLIT, UNITS: UNITS, foulShift: foulShift, foulRule: foulRule,
    defaults: defaults, get: get, validate: validate, spill: spill, store: store, reset: reset, forEngine: forEngine, isValid: isValid };
});
