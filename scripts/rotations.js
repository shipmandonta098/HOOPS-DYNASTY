/* ==========================================================================
   HOOPS DYNASTY — rotations (the depth chart the game engine plays)
   save.rotations = { teamId: rotation }
   rotation = {
     version: 1,
     minutes:   { playerId: 0–G }             // the 5 × G minute pool (G = game length: 4 × quarter)
     positions: { playerId: { primary, secondary|null } }
     units: { starters: { PG, SG, SF, PF, C }, bench: {…}, closing: {…} }   // player ids
     foulAggression: 0–100                     // 0 conservative … 100 aggressive
     garbage: { enabled, margin (pts), minutes (left in the 4th) }
     savedOn: ISO date
     review: { from, to }                     // set when a game-length change rescaled the minutes
   }                                          //   (regulation minutes before / after); cleared on save
   A team without a saved rotation plays the coach's default (the engine's
   built-in rotation). A saved rotation is used only while it's valid for
   the current roster (exactly 5 × G minutes, full units of rostered players);
   after a trade or signing it falls back to the default until fixed.
   coverInjuries()  a game some of the saved rotation's players miss (injured): each
                hole is covered from the user's own rotation (backup starts, takes his
                minutes) instead of dropping it; the saved rotation itself is unchanged.

   recommend()  the coaching staff's minutes for the next game (ability, fit,
                role, age, stamina, durability, energy, recent load and form,
                back-to-backs, phase). Advice only: never saved on its own.
                Starters are ranked by the coach's eye, not by position slot: the
                team's best player gets the biggest starter share (base 38 of 48,
                about 34–35 MPG once blowouts and rest are counted), the fifth
                starter the smallest (29).
   coverage()   can these minutes cover all five positions every minute?
                (max-flow over each player's eligible positions)
   feedback()   short, actionable notes on a draft rotation.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () { return node ? require('./coaches.js') : root.HDCoaches; },
    function () { return node ? require('./energy.js') : root.HDEnergy; },
    function () { return node ? require('./morale.js') : root.HDMorale; },
    function () { return node ? require('./schedule.js') : root.HDSchedule; });
  if (node) module.exports = api;
  else root.HDRotations = api;
})(typeof self !== 'undefined' ? self : this, function (Coaches, Energy, Morale, Schedule) {
  'use strict';
  // the person's own pronouns (scripts/personnel.js; they/them when no gender is on record)
  function Pers() { return typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js'); }  // eslint-disable-line no-undef

  function suspOf(save, p) { var S = save.suspensions ? (typeof module === 'object' && module.exports ? require('./suspensions.js') : (typeof self !== 'undefined' ? self.HDSuspensions : null)) : null, x = S && S.active(save, p.id); return x ? S.label(x).replace(/^Suspended · /, '') : null; }
  function matOut(save, p) { var M = typeof module === 'object' && module.exports ? require('./maternity.js') : (typeof self !== 'undefined' ? self.HDMaternity : null); return !!(M && M.isOut(save, p)); }
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var TOTAL = 240, MAX = 48;          // regulation 48-minute game; see gameMinutes(save)
  /** Regulation game length in minutes (custom quarter lengths: 4 × 10 = 40 → 200-minute pool). */
  function gameMinutes(save) { var q = save && save.league && save.league.rules ? Number(save.league.rules.quarterMinutes) : 12; return 4 * (q > 0 ? q : 12); }
  function totals(save) { var g = gameMinutes(save); return { game: g, total: 5 * g, max: g }; }

  /**
   * A saved rotation on a new game length (HDDynasty.changeRules, quarter length):
   * every player's minutes scale by to/from, each capped at the new game length,
   * whole minutes summing to exactly 5 × to. Units, positions and tactics stay.
   * Marked for review; returns a new rotation.
   */
  function rescale(rot, from, to) {
    if (!rot || !rot.minutes || !(from > 0) || !(to > 0) || from === to) return rot;
    var out = JSON.parse(JSON.stringify(rot)), ids = Object.keys(out.minutes), TOTAL = 5 * to, MAX = to;
    var want = {}, total = 0;
    ids.forEach(function (id) { want[id] = Math.min(MAX, (Number(out.minutes[id]) || 0) * to / from); });
    // whole minutes: round down, then hand the remainder to the largest fractions (never past MAX)
    ids.forEach(function (id) { out.minutes[id] = Math.floor(want[id]); total += out.minutes[id]; });
    var byFrac = ids.slice().sort(function (a, b) { return (want[b] - Math.floor(want[b])) - (want[a] - Math.floor(want[a])) || want[b] - want[a]; });
    for (var k = 0; total < TOTAL && k < byFrac.length * 2; k++) {
      var id = byFrac[k % byFrac.length];
      if (out.minutes[id] < MAX && (want[id] > 0 || k >= byFrac.length)) { out.minutes[id]++; total++; }
    }
    for (var j = ids.length - 1; total > TOTAL && j >= 0; j--) { var id2 = byFrac[j]; if (out.minutes[id2] > 0) { out.minutes[id2]--; total--; } }
    if (out.garbage && out.garbage.minutes > to / 4) out.garbage.minutes = Math.max(1, Math.round(to / 4));
    out.review = { from: rot.review ? rot.review.from : from, to: to };
    return out;
  }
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
    var rank = function (a, b) { return (coach ? Coaches().minutesScore(coach, b) - Coaches().minutesScore(coach, a) : b.overall - a.overall) || a.id.localeCompare(b.id); };
    var bench = players.filter(function (p) { return starterIds.indexOf(p.id) === -1; }).sort(rank);
    // starters ranked like the bench: the best player gets the biggest share, whatever his slot (as recommend())
    var byId = {}; players.forEach(function (p) { byId[p.id] = p; });
    var startRanked = starterIds.filter(function (id) { return byId[id]; }).map(function (id) { return byId[id]; }).sort(rank).map(function (p) { return p.id; });
    var order = startRanked.concat(bench.map(function (p) { return p.id; }));
    var size = coach ? Coaches().rotationSize(coach) : 9;
    var raw = REC.template.slice(0, 11).map(function (m, i) { return i < size ? m : i < size + 1 ? 4 : 0; });
    var sum = raw.slice(0, order.length).reduce(function (a, b) { return a + b; }, 0) || 1;
    var T = totals(save), TOTAL = T.total, MAX = T.max;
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
    // a short rotation (8 men) has too few reserves: the starter at that spot fills in (a unit is a group, not a depth chart)
    POSITIONS.forEach(function (k) { if (!benchUnit[k] && starters[k] && !used[starters[k]]) { benchUnit[k] = starters[k]; used[starters[k]] = true; } });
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
    var errors = [], warnings = [], T = totals(save), TOTAL = T.total, MAX = T.max;
    var ids = {}; roster(save, teamId).forEach(function (p) { ids[p.id] = p; });
    var total = 0;
    Object.keys(rot.minutes).forEach(function (id) {
      var m = rot.minutes[id];
      if (!Number.isInteger(m) || m < 0 || m > MAX) errors.push('Minutes must be whole numbers from 0 to ' + MAX + '.');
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
    if (delta === 0) {
      var cov = coverage(rot, T.game);
      cov.notes.forEach(function (n) { warnings.push(n); });
    }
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
    delete rot.review;                                   // reviewed: saved on the current game length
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

  /**
   * A saved rotation (forEngine shape) for a game some of its players miss (injured):
   * each hole is covered from the user's own rotation instead of dropping it.
   *   starter out  -> his bench-unit counterpart starts, else the healthy player the
   *                   rotation plays most at that spot (primary/secondary position)
   *   his minutes  -> to his replacement (up to the game length); any excess is shared
   *                   by the healthy players in the rotation at his spot, in proportion
   *                   to their minutes, then by the whole healthy rotation
   *   unit holes   -> the next healthy player at that spot not already in the unit
   * A player saved at 0 minutes stays out unless nobody else can fill the spot; a
   * capped player keeps his cap unless he's the backup at the injured spot.
   * Pure and deterministic (no randomness). -> a new forEngine object, or null when
   * the healthy roster can't cover the game (the caller then uses its fallback).
   */
  function coverInjuries(save, teamId, R, outIds) {
    if (!R) return null;
    var out = {}; (outIds || []).forEach(function (id) { out[id] = 1; });
    var hurt = Object.keys(R.minutes).filter(function (id) { return out[id]; }).concat(['starters', 'bench', 'closing'].reduce(function (a, u) {
      return a.concat(R[u].filter(function (id) { return out[id] && !(id in R.minutes); }));
    }, []));
    var inUnits = function (id) { return ['starters', 'bench', 'closing'].some(function (u) { return R[u].indexOf(id) !== -1; }); };
    hurt = hurt.filter(function (id, i) { return hurt.indexOf(id) === i && ((R.minutes[id] || 0) > 0 || inUnits(id)); });
    if (!hurt.length) return R;
    var MAX = totals(save).max, TOT = totals(save).total;
    var byId = {}; roster(save, teamId).forEach(function (p) { byId[p.id] = p; });
    var m = Object.assign({}, R.minutes), units = { starters: R.starters.slice(), bench: R.bench.slice(), closing: R.closing.slice() };
    var healthy = Object.keys(byId).filter(function (id) { return !out[id]; });
    if (healthy.length < 5) return null;
    var pos = function (id) { return R.positions[id] || { primary: byId[id] && byId[id].position, secondary: null }; };
    var covers = function (id, k) { var ps = pos(id); return ps.primary === k || ps.secondary === k; };
    // most-played healthy players first: at the spot, then anyone; overall and id break ties
    function ranked(k) {
      return healthy.slice().sort(function (a, b) {
        return (covers(b, k) ? 1 : 0) - (covers(a, k) ? 1 : 0) || (m[b] || 0) - (m[a] || 0) || (byId[b].overall || 0) - (byId[a].overall || 0) || (a < b ? -1 : 1);
      });
    }
    // whole minutes to `ids` in proportion to their minutes (largest remainder), each capped at MAX
    function spread(ids, amount) {
      for (var pass = 0; amount > 0 && pass < 6; pass++) {
        var room = ids.filter(function (id) { return (m[id] || 0) < MAX; });
        if (!room.length) break;
        var w = room.map(function (id) { return Math.max(1, m[id] || 0); }), tw = w.reduce(function (a, b) { return a + b; }, 0);
        var give = room.map(function (id, i) { return Math.min(MAX - (m[id] || 0), Math.floor(amount * w[i] / tw)); });
        var rem = room.map(function (id, i) { return amount * w[i] / tw - Math.floor(amount * w[i] / tw); });
        var given = give.reduce(function (a, b) { return a + b; }, 0);
        var order = room.map(function (id, i) { return i; }).sort(function (a, b) { return rem[b] - rem[a] || (room[a] < room[b] ? -1 : 1); });
        for (var j = 0; given < amount && j < order.length; j++) { var i2 = order[j]; if ((m[room[i2]] || 0) + give[i2] < MAX) { give[i2]++; given++; } }
        room.forEach(function (id, i) { m[id] = (m[id] || 0) + give[i]; });
        amount -= given;
      }
      return amount;
    }
    // the most-played first, so a starter's hole is settled before a reserve's
    hurt.sort(function (a, b) { return (R.minutes[b] || 0) - (R.minutes[a] || 0) || (a < b ? -1 : 1); });
    for (var h = 0; h < hurt.length; h++) {
      var x = hurt[h], left = m[x] || 0; m[x] = 0;
      var si = units.starters.indexOf(x), bi = units.bench.indexOf(x), ci = units.closing.indexOf(x);
      var k = si !== -1 ? POSITIONS[si] : bi !== -1 ? POSITIONS[bi] : ci !== -1 ? POSITIONS[ci] : pos(x).primary;
      var cand = ranked(k);
      var to = null;
      if (si !== -1) {
        var sub = units.bench[si] && !out[units.bench[si]] && units.starters.indexOf(units.bench[si]) === -1 ? units.bench[si] : null;
        to = sub || cand.filter(function (id) { return units.starters.indexOf(id) === -1; })[0];
        if (!to) return null;
        units.starters[si] = to;
        // the player moving up plays the starter's minutes instead of his own (the larger of the two), not
        // both; his old minutes go to the reserve who fills his place in the second unit
        var own = m[to] || 0;
        if (own > 0 && left > 0) {
          var keep = Math.max(own, left), freed = own + left - keep;
          m[to] = keep; left = 0;
          var bj = units.bench.indexOf(to);
          // only players already in the rotation (a player saved at 0 minutes stays out): a reserve not in the
          // second unit (at the spot first), else a starter doubling in it
          var free = function (id) { return id !== to && (m[id] || 0) > 0 && units.bench.indexOf(id) === -1; };
          var fill = cand.filter(function (id) { return free(id) && units.starters.indexOf(id) === -1 && covers(id, k); })[0]
            || cand.filter(function (id) { return free(id) && units.starters.indexOf(id) === -1; })[0]
            || cand.filter(function (id) { return free(id); })[0];
          if (bj !== -1 && fill) units.bench[bj] = fill;
          // the freed minutes: shared by the reserves in the rotation in proportion to their minutes (at the
          // spot first), then by everyone in it; never to one player, never to a player saved at 0
          if (freed > 0) {
            var bench = function (id) { return id !== to && (m[id] || 0) > 0 && units.starters.indexOf(id) === -1; };
            freed = spread(healthy.filter(function (id) { return bench(id) && covers(id, k); }), freed);
            if (freed > 0) freed = spread(healthy.filter(bench), freed);
            if (freed > 0) freed = spread(healthy.filter(function (id) { return id !== to && (m[id] || 0) > 0; }), freed);
            if (freed > 0) return null;
          }
        }
      } else if (left > 0) {
        // a reserve's minutes: the next player at his spot who isn't starting (else anyone at it)
        to = cand.filter(function (id) { return (m[id] || 0) > 0 && units.starters.indexOf(id) === -1 && covers(id, k); })[0] || cand[0];
      }
      if (left > 0) {
        var take = Math.min(left, MAX - (m[to] || 0)); m[to] = (m[to] || 0) + take; left -= take;
        if (left > 0) left = spread(healthy.filter(function (id) { return (m[id] || 0) > 0 && covers(id, k); }), left);
        if (left > 0) left = spread(healthy.filter(function (id) { return (m[id] || 0) > 0; }), left);
        if (left > 0) left = spread(healthy, left);
        if (left > 0) return null;
      }
      ['bench', 'closing'].forEach(function (u) {
        var i = units[u].indexOf(x);
        if (i === -1) return;
        var pref = (u === 'closing' ? [units.starters[i]] : []).concat(cand);
        units[u][i] = pref.filter(function (id) { return id && !out[id] && units[u].indexOf(id) === -1 && (m[id] || 0) > 0; })[0] || null;
      });
    }
    // still a playable rotation: the full minute pool, five healthy players with minutes in every unit
    var total = Object.keys(m).reduce(function (a, id) { return a + (m[id] || 0); }, 0);
    var unitsOk = ['starters', 'bench', 'closing'].every(function (u) {
      return units[u].length === 5 && units[u].every(function (id) { return id && !out[id] && (m[id] || 0) > 0; }) && new Set(units[u]).size === 5;
    });
    if (total !== TOT || !unitsOk || Object.keys(m).some(function (id) { return out[id] && m[id] > 0; })) return null;
    return Object.assign({}, R, { minutes: m, starters: units.starters, bench: units.bench, closing: units.closing, covered: hurt.slice() });
  }

  /* --- positional coverage ---------------------------------------------------- */

  var ADJ = { PG: ['SG'], SG: ['PG', 'SF'], SF: ['SG', 'PF'], PF: ['SF', 'C'], C: ['PF'] };
  // Max flow: players (their minutes) -> eligible positions -> each position needs G minutes
  function flow(players, G) {
    var n = players.length, cap = players.map(function (p) { return p.m; }), need = POSITIONS.map(function () { return G; });
    var assign = players.map(function () { return POSITIONS.map(function () { return 0; }); });
    var total = 0;
    // augmenting paths in a tiny bipartite graph (≤ 15 × 5): BFS from players with spare minutes
    for (var guard = 0; guard < 400; guard++) {
      var prev = {}, queue = [], found = -1;
      for (var i = 0; i < n; i++) if (cap[i] > 1e-9) { queue.push('p' + i); prev['p' + i] = 'src'; }
      while (queue.length && found < 0) {
        var u = queue.shift();
        if (u[0] === 'p') {
          var pi = +u.slice(1);
          players[pi].elig.forEach(function (k) { var ki = POSITIONS.indexOf(k), key = 'k' + ki; if (!(key in prev)) { prev[key] = u; queue.push(key); } });
        } else {
          var ki2 = +u.slice(1);
          if (need[ki2] > 1e-9) { found = ki2; break; }
          for (var j = 0; j < n; j++) if (assign[j][ki2] > 1e-9 && !(('p' + j) in prev)) { prev['p' + j] = u; queue.push('p' + j); }   // reroute
        }
      }
      if (found < 0) break;
      // bottleneck
      var path = [], v = 'k' + found;
      while (v !== 'src') { path.unshift(v); v = prev[v]; }
      var b = need[found];
      for (var x = 0; x < path.length; x++) {
        if (path[x][0] === 'p' && x === 0) b = Math.min(b, cap[+path[x].slice(1)]);
        if (path[x][0] === 'k' && x + 1 < path.length) b = Math.min(b, assign[+path[x + 1].slice(1)][+path[x].slice(1)]);
      }
      if (!(b > 1e-9)) break;
      cap[+path[0].slice(1)] -= b; need[found] -= b; total += b;
      for (var y = 0; y + 1 < path.length; y++) {
        var a1 = path[y], a2 = path[y + 1];
        if (a1[0] === 'p') assign[+a1.slice(1)][+a2.slice(1)] += b; else assign[+a2.slice(1)][+a1.slice(1)] -= b;
      }
    }
    return { total: total, assign: assign, short: need };
  }
  /**
   * Can these minutes put a real PG, SG, SF, PF and C on the floor every
   * minute? Eligible spots: primary, secondary and any unit spot the coach
   * assigned. If not, neighbouring spots (small ball, positionless lineups)
   * fill the gap and the out-of-position minutes are reported.
   * -> { ok, strict, minutes{PG..C}, outOfPosition, shortage{pos: min}, notes[] }
   */
  function coverage(rot, G) {
    G = G || MAX;
    var unitPos = {};
    UNITS.forEach(function (u) { POSITIONS.forEach(function (k) { var id = rot.units && rot.units[u.key][k]; if (id) (unitPos[id] = unitPos[id] || {})[k] = true; }); });
    var ids = Object.keys(rot.minutes).filter(function (id) { return rot.minutes[id] > 0; });
    var mk = function (wide) {
      return ids.map(function (id) {
        var ps = rot.positions[id] || {}, e = {};
        if (ps.primary) e[ps.primary] = true; if (ps.secondary) e[ps.secondary] = true;
        Object.keys(unitPos[id] || {}).forEach(function (k) { e[k] = true; });
        if (wide) Object.keys(e).forEach(function (k) { (ADJ[k] || []).forEach(function (a) { e[a] = true; }); });
        return { id: id, m: Math.min(rot.minutes[id], G), elig: Object.keys(e) };
      });
    };
    var tot = 5 * G, strict = flow(mk(false), G), notes = [], res = strict, out = 0, ok = true;
    if (strict.total < tot - 0.5) {
      var wide = flow(mk(true), G);
      out = Math.max(0, wide.total - strict.total);
      res = wide;
      if (wide.total < tot - 0.5) ok = false;
    }
    var minutes = {}, shortage = {};
    POSITIONS.forEach(function (k, ki) { minutes[k] = G - res.short[ki]; if (res.short[ki] > 0.5) shortage[k] = Math.round(res.short[ki]); });
    if (!ok) Object.keys(shortage).forEach(function (k) { notes.push(k + ' is short ' + shortage[k] + ' minute' + (shortage[k] === 1 ? '' : 's') + ': no one in the rotation can play there that long.'); });
    else if (out > G * 0.5) {
      var thin = POSITIONS.filter(function (k, ki) { return strict.short[ki] > 2; }).map(function (k, j, arr) { return k + ' (' + Math.round(strict.short[POSITIONS.indexOf(k)]) + ')'; });
      notes.push('About ' + Math.round(out) + ' minutes would be played out of position' + (thin.length ? ' at ' + thin.join(', ') : '') + ': small-ball / positionless lineups. Add a natural option or set secondary positions.');
    }
    return { ok: ok, strict: strict.total >= tot - 0.5, minutes: minutes, outOfPosition: Math.round(out), shortage: shortage, notes: notes };
  }

  /* --- coach recommendations ----------------------------------------------------- */

  var REC = {
    // base minutes (48-minute game) by depth: starters ranked best-first, then the bench as ranked
    template: [38, 36, 34, 31, 29, 23, 19, 15, 11, 8, 6, 4, 2],
    size: { preseason: [11, 12], regular: [9, 11], playoffs: [8, 10] },
    cap: { preseason: 0.6, regular: 0.8, playoffs: 0.875 },             // share of the game one player may play
    starterBoost: { preseason: 0.75, regular: 1, playoffs: 1.08 },
    energy: [[90, 1], [80, 0.97], [70, 0.92], [55, 0.84], [35, 0.72], [0, 0.6]],
    b2b: 0.94, b2bAge: 30, ageFrom: 32, agePerYear: 0.015,
    heavyLoad: 38, heavyLoadMult: 0.95, form: 0.06, durability: 45
  };
  function interp(tbl, x) { for (var i = 1; i < tbl.length; i++) if (x >= tbl[i][0]) { var a = tbl[i - 1], b = tbl[i]; return b[1] + (a[1] - b[1]) * (Math.min(x, a[0]) - b[0]) / (a[0] - b[0]); } return tbl[tbl.length - 1][1]; }

  /** The team's next unplayed game (phase, back-to-back, nights of rest). */
  function nextGameContext(save, teamId) {
    var S = Schedule(); if (!S || !save.schedule) return null;
    var today = save.calendar.currentDate, g = null;
    try {
      g = S.teamGames(save, save.calendar.seasonYear, teamId).filter(function (x) { return x.status !== 'final' && x.date >= today; })
        .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })[0] || null;
    } catch (e) { g = null; }
    if (!g) return null;
    var c = null; try { c = S.context(save, g, teamId); } catch (e) { c = null; }
    var nights = Math.max(0, Math.round((Date.parse(g.date) - Date.parse(today)) / 864e5));
    return { game: g, phase: g.phase, backToBack: c && c.restDays === 0, nights: nights, travelMiles: c ? c.travelMiles : 0 };
  }
  function phaseKey(p) { return p === 'preseason' ? 'preseason' : p === 'playoffs' || p === 'postseason' || p === 'play-in' ? 'playoffs' : 'regular'; }
  function formScore(save, p) {
    var S = save.stats && save.stats.season && save.stats.season.players && save.stats.season.players[p.id];
    if (!S || !(S.gp >= 5) || !(S.min > 60)) return 0;
    var per36 = (S.pts + 1.2 * S.reb + 1.5 * S.ast + 2 * (S.stl + S.blk) - S.tov - 0.7 * (S.fga - S.fgm)) / S.min * 36;
    var expect = 6 + (p.overall - 50) * 0.55;            // rough production for his rating
    return Math.max(-1, Math.min(1, (per36 - expect) / 8));
  }

  /**
   * The coaching staff's recommended minutes for the next game.
   * opts: { phase, rot (draft: its starters/positions are respected) }
   * -> { minutes{id}, total, game, size, phase, context, notes{id:[text]}, energy{id}, coverage }
   */
  function recommend(save, teamId, opts) {
    opts = opts || {};
    var T = totals(save), G = T.game, players = roster(save, teamId);
    var ctx = nextGameContext(save, teamId) || {};
    if (opts.nights != null) ctx = Object.assign({}, ctx, { nights: opts.nights });      // planning: assume this much rest
    var ph = phaseKey(opts.phase || ctx.phase || save.calendar.phase);
    var coach = Coaches() && save.coaches ? Coaches().forTeam(save, teamId) : null;
    var rot = opts.rot || get(save, teamId);
    var starters = POSITIONS.map(function (k) { return rot.units.starters[k]; }).filter(Boolean);
    var E = Energy(), notes = {}, energy = {};
    var note = function (id, t) { (notes[id] = notes[id] || []).push(t); };
    var Inj = typeof module === 'object' && module.exports ? require('./injuries.js') : (typeof self !== 'undefined' ? self.HDInjuries : null);
    var avail = players.filter(function (p) { return !(Inj ? Inj.isOut(save, p) : false); });
    players.filter(function (p) { return avail.indexOf(p) === -1; }).forEach(function (p) { var st = Inj && Inj.status(save, p); note(p.id, st ? 'Injured: ' + Inj.name(st.code, st.side) + ' (' + st.label + ').' : save.maternity && matOut(save, p) ? 'Unavailable: maternity leave.' : suspOf(save, p) ? 'Unavailable: suspended (' + suspOf(save, p) + ').' : 'Unavailable.'); });
    // the energy each player should carry into the next game
    avail.forEach(function (p) {
      var e = E ? E.energyOf(p) : 100;
      if (E && ctx.nights > 0) e = E.projected(p, ctx.nights);
      energy[p.id] = Math.round(e);
    });
    // ranking: starters first, then the bench by the coach's eye (+ form)
    var value = function (p) { return (coach ? Coaches().minutesScore(coach, p) : p.overall) + formScore(save, p) * 3; };
    var bench = avail.filter(function (p) { return starters.indexOf(p.id) === -1; }).sort(function (a, b) { return value(b) - value(a) || a.id.localeCompare(b.id); });
    // starters are ranked too: the team's best player takes the biggest starter share, not the PG slot
    var starting = starters.map(function (id) { return avail.filter(function (p) { return p.id === id; })[0]; }).filter(Boolean)
      .sort(function (a, b) { return value(b) - value(a) || a.id.localeCompare(b.id); });
    var order = starting.concat(bench);
    var lim = REC.size[ph], size = Math.max(lim[0], Math.min(lim[1], (coach ? Coaches().rotationSize(coach) : 9) + (ph === 'playoffs' ? -1 : ph === 'preseason' ? 2 : 0)));
    size = Math.min(size, order.length);
    var cap = Math.floor(G * REC.cap[ph]), raw = {};
    // back from maternity leave (scripts/maternity.js): a minutes restriction that eases over the return window
    var Mat = save.maternity ? (typeof module === 'object' && module.exports ? require('./maternity.js') : (typeof self !== 'undefined' ? self.HDMaternity : null)) : null, lim = {};
    if (Mat) avail.forEach(function (p) { var m = Mat.minutesCap(save, p, G); if (m != null && m < cap) { lim[p.id] = m; note(p.id, 'Returning from maternity leave: minutes restriction (' + m + ').'); } });
    var capOf = function (id) { return lim[id] != null ? lim[id] : cap; };
    order.forEach(function (p, i) {
      if (i >= size) { raw[p.id] = 0; return; }
      var m = REC.template[i] * (i < 5 ? REC.starterBoost[ph] : 1);
      // bench depth follows talent: a reserve far better than the 8th man gets more
      var a = p.attributes || {}, st = typeof a.stamina === 'number' ? a.stamina : 60;
      var mult = 1 + (st - 60) / 400;                                          // stamina: ±10%
      var ef = interp(REC.energy, energy[p.id]);
      mult *= ef;
      if (ef < 0.95) note(p.id, 'Energy ' + energy[p.id] + ': minutes trimmed.');
      if (p.age >= REC.ageFrom) { mult *= Math.max(0.85, 1 - (p.age - REC.ageFrom + 1) * REC.agePerYear); }
      if (ctx.backToBack && i < 5 && p.age >= REC.b2bAge && ph !== 'playoffs') { mult *= REC.b2b; note(p.id, 'Back-to-back: veteran minutes managed.'); }
      var recent = E ? E.recentMpg(p, 5) : null;
      if (recent != null && recent > REC.heavyLoad && ph !== 'playoffs') { mult *= REC.heavyLoadMult; note(p.id, 'Heavy recent load (' + recent.toFixed(1) + ' MPG).'); }
      if (typeof a.durability === 'number' && a.durability < REC.durability && recent != null && recent > 30) mult *= 0.97;
      var f = formScore(save, p);
      mult *= 1 + f * REC.form;
      if (f > 0.5) note(p.id, 'Playing well: earned a few more minutes.');
      raw[p.id] = m * mult * G / 48;
    });
    // fit the pool: scale to 5 × G with each player capped (water-filling), then whole minutes
    var ids = order.map(function (p) { return p.id; }).filter(function (id) { return raw[id] > 0; });
    var minutes = {}; order.forEach(function (p) { minutes[p.id] = 0; });
    var fixed = {}, left = T.total;
    for (var it = 0; it < 6; it++) {
      var free = ids.filter(function (id) { return !fixed[id]; }), sum = free.reduce(function (s, id) { return s + raw[id]; }, 0) || 1;
      var k = left / sum, capped = false;
      free.forEach(function (id) { if (raw[id] * k > capOf(id)) { fixed[id] = capOf(id); left -= capOf(id); capped = true; } });
      if (!capped) { free.forEach(function (id) { fixed[id] = raw[id] * k; }); break; }
    }
    var exact = ids.map(function (id) { return { id: id, v: Math.min(capOf(id), fixed[id] || 0) }; }), tot = 0;
    exact.forEach(function (x) { minutes[x.id] = Math.floor(x.v); tot += minutes[x.id]; });
    exact.sort(function (a, b) { return (b.v - Math.floor(b.v)) - (a.v - Math.floor(a.v)); });
    for (var r = 0; tot < T.total && r < exact.length * 2; r++) { var x = exact[r % exact.length]; if (minutes[x.id] < capOf(x.id)) { minutes[x.id]++; tot++; } }
    // positional coverage: if the plan can't field every position, shift minutes toward the gap
    var draft = { minutes: minutes, positions: rot.positions, units: rot.units };
    var cov = coverage(draft, G);
    for (var fix = 0; !cov.ok && fix < 12; fix++) {
      var posK = Object.keys(cov.shortage)[0];
      var cand = avail.filter(function (p) { var ps = rot.positions[p.id] || {}; return (ps.primary === posK || ps.secondary === posK) && minutes[p.id] < capOf(p.id); })
        .sort(function (a, b) { return value(b) - value(a); })[0];
      var donor = order.slice().reverse().filter(function (p) { var ps = rot.positions[p.id] || {}; return minutes[p.id] > 0 && ps.primary !== posK && ps.secondary !== posK; })[0];
      if (!cand || !donor) break;
      var mv = Math.min(cov.shortage[posK], capOf(cand.id) - minutes[cand.id], minutes[donor.id]);
      minutes[cand.id] += mv; minutes[donor.id] -= mv;
      note(cand.id, 'More minutes to cover ' + posK + '.');
      cov = coverage(draft, G);
    }
    return { minutes: minutes, total: Object.keys(minutes).reduce(function (s, id) { return s + minutes[id]; }, 0), game: G, cap: cap,
      size: Object.keys(minutes).filter(function (id) { return minutes[id] > 0; }).length, phase: ph, context: ctx, notes: notes, energy: energy, coverage: cov };
  }

  /** Apply recommended minutes to a draft (units keep valid: anyone in a unit keeps ≥ 1 minute). Never saves. */
  function applyRecommendation(save, teamId, draft, rec) {
    rec = rec || recommend(save, teamId, { rot: draft });
    var out = JSON.parse(JSON.stringify(draft));
    Object.keys(out.minutes).forEach(function (id) { out.minutes[id] = rec.minutes[id] || 0; });
    // a unit member the staff wouldn't play: swap in the best player with minutes
    // who isn't in that unit yet (natural position first); else keep him at 1 minute
    UNITS.forEach(function (u) { POSITIONS.forEach(function (k) {
      var id = out.units[u.key][k];
      if (id && out.minutes[id] > 0) return;
      var inUnit = POSITIONS.map(function (x) { return out.units[u.key][x]; });
      var pool = Object.keys(out.minutes).filter(function (x) { return out.minutes[x] > 0 && inUnit.indexOf(x) === -1; });
      var fits = function (x) { var ps = out.positions[x] || {}; return ps.primary === k || ps.secondary === k; };
      pool.sort(function (a, b) { return (fits(b) - fits(a)) || (u.key === 'bench' ? out.minutes[a] - out.minutes[b] : out.minutes[b] - out.minutes[a]); });
      if (pool[0]) { out.units[u.key][k] = pool[0]; return; }
      if (!id) return;
      var top = Object.keys(out.minutes).sort(function (a, b) { return out.minutes[b] - out.minutes[a]; })[0];
      if (top && out.minutes[top] > 1) { out.minutes[top]--; out.minutes[id] = 1; }
    }); });
    return out;
  }

  /**
   * Coach's notes on a draft rotation: specific, from real data, no repeats.
   * -> [{ level: 'warn' | 'info' | 'good', playerId?, text }]
   */
  function feedback(save, teamId, draft, rec) {
    rec = rec || recommend(save, teamId, { rot: draft });
    var out = [], seen = {}, M = Morale(), byId = {};
    roster(save, teamId).forEach(function (p) { byId[p.id] = p; });
    var push = function (level, text, pid) { if (seen[text]) return; seen[text] = 1; out.push({ level: level, text: text, playerId: pid || null }); };
    var name = function (p) { return p.firstName + ' ' + p.lastName; };
    var ids = Object.keys(draft.minutes);
    var cov = coverage(draft, rec.game);
    cov.notes.forEach(function (n) { push('warn', n); });
    // fatigue: heavy minutes for a tired player
    ids.map(function (id) { return byId[id]; }).filter(Boolean)
      .filter(function (p) { return draft.minutes[p.id] >= rec.game * 0.55 && rec.energy[p.id] < 75; })
      .sort(function (a, b) { return rec.energy[a.id] - rec.energy[b.id]; }).slice(0, 2)
      .forEach(function (p) {
        var t = Energy() ? Energy().tier(rec.energy[p.id]).label.toLowerCase() : 'tired';
        push('warn', name(p) + ' is ' + t + ' (' + rec.energy[p.id] + ' energy). ' + draft.minutes[p.id] + ' minutes is a heavy load; the staff suggests about ' + rec.minutes[p.id] + '.', p.id);
      });
    // big gaps from the staff's plan
    ids.map(function (id) { return byId[id]; }).filter(Boolean)
      .map(function (p) { return { p: p, d: draft.minutes[p.id] - (rec.minutes[p.id] || 0) }; })
      .filter(function (x) { return Math.abs(x.d) >= Math.max(6, rec.game / 8); })
      .sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); }).slice(0, 2)
      .forEach(function (x) {
        if (x.d > 0) push('info', name(x.p) + ' is ' + x.d + ' minutes above the staff’s plan (' + rec.minutes[x.p.id] + ').', x.p.id);
        else if ((rec.minutes[x.p.id] || 0) >= rec.game * 0.4) push('info', name(x.p) + ' is ' + (-x.d) + ' minutes below the staff’s plan; ' + Pers().pronoun(x.p, 'subject') + Pers().verb(x.p, '’s', '’re') + ' one of your better options (' + x.p.overall + ' OVR).', x.p.id);
      });
    // morale: a player whose expectation is far above his minutes (only if it's already hurting)
    if (M && M.roleExpectation) {
      ids.map(function (id) { return byId[id]; }).filter(Boolean).forEach(function (p) {
        var exp = M.roleExpectation(save, p), m = draft.minutes[p.id] * 48 / rec.game, mor = p.condition && typeof p.condition.morale === 'number' ? p.condition.morale : 70;
        if (exp.min >= 12 && m < exp.min - 4 && mor < 70) push('warn', name(p) + ' expects ' + exp.min + '–' + exp.max + ' MPG as a ' + exp.label.toLowerCase() + ' and ' + Pers().pronoun(p, 'possessive') + ' morale is ' + Math.round(mor) + '. At ' + draft.minutes[p.id] + ' minutes it will keep sliding.', p.id);
      });
    }
    // rotation size for the phase
    var size = ids.filter(function (id) { return draft.minutes[id] > 0; }).length, lim = REC.size[rec.phase];
    if (size > lim[1] + 1) push('info', size + ' players get minutes. That’s a deep rotation for the ' + (rec.phase === 'playoffs' ? 'playoffs' : rec.phase === 'preseason' ? 'preseason' : 'regular season') + ' (' + lim[0] + '–' + lim[1] + ' is typical).');
    else if (size < lim[0] - 1) push('warn', 'Only ' + size + ' players get minutes. Expect heavy fatigue over a stretch of games.');
    if (rec.context && rec.context.backToBack && rec.phase !== 'playoffs') push('info', 'The next game is the second night of a back-to-back: the staff trimmed veterans’ minutes.');
    if (!out.length) push('good', 'This rotation fits the staff’s plan: positions covered and workloads in a sensible range.');
    return out.slice(0, 6);
  }

  function isValid(save) {
    var r = save.rotations;
    if (r === undefined) return true;
    return !!r && typeof r === 'object' && Object.keys(r).every(function (id) { var x = r[id]; return x && x.minutes && x.units && x.positions; });
  }

  return { POSITIONS: POSITIONS, TOTAL: TOTAL, MAX: MAX, SPLIT: SPLIT, UNITS: UNITS, REC: REC, foulShift: foulShift, foulRule: foulRule,
    gameMinutes: gameMinutes, totals: totals, rescale: rescale, coverage: coverage, recommend: recommend, applyRecommendation: applyRecommendation, feedback: feedback, nextGameContext: nextGameContext,
    defaults: defaults, get: get, validate: validate, spill: spill, store: store, reset: reset, forEngine: forEngine, coverInjuries: coverInjuries, isValid: isValid };
});
