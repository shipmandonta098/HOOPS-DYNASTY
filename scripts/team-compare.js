/* ==========================================================================
   HOOPS DYNASTY — team comparisons (scripts/team-compare.js, HDTeamCompare)
   Analysis only: reads players, rotations, injuries and energy, never writes the
   save, never draws random numbers, never changes a rating. UI: scripts/team-compare-ui.js.

   Team attributes (0–100, the player attribute scale)
     value(key) = Σ w_i · a_i(key) / Σ w_i over the scope's players, w_i = scope × role
     scope weight   rotation  minutes in the effective rotation (saved and valid → that,
                              otherwise the coach's default the engine plays): a 36-minute
                              starter counts four times a 9-minute reserve; any game length
                    starters  the five starters, equal weight
                    roster    every rostered player, equal weight
     role weight    0.15 + 0.45 × positional prior + 0.4 × tendency/100 for role skills only
                    (ball handling, passing, rim protection, on-ball defence, rebounding,
                    shot-type scoring). A center's ball handling still counts, just less
                    than the point guard's, and a center who really runs pick-and-roll
                    (high pnrHandler / passFirst tendencies) counts nearly fully, so
                    unconventional players aren't excluded. Free throws, athleticism and
                    the mental ratings weigh by scope only.
     Categories = the attribute groups (scripts/player-attributes.js) plus Mental
     (scripts/player-mental.js); Defensive Consistency sits under Defense. A category
     value is the mean of its team attribute values.
   Modes
     baseline     the roster as built: injuries and fatigue ignored
     game-ready   injured players (HDInjuries) are removed and their rotation minutes
                  shared out over the healthy players in proportion (never above the game
                  length); starters come from HDInjuries.gameRoster; attributes are read
                  through HDEnergy.effective (fatigue). The stored ratings are untouched.
   League context: every team is profiled with the same scope and mode; ranks (1 = best)
   and z-scores (league mean / SD) work for any league size.
   Strengths / weaknesses: top / bottom 20% of the league and |z| ≥ 0.75, categories
   first, the strongest four. Matchup advantages (one team's offence against the
   other's defence, z gap ≥ 1) are kept apart: they describe the pairing, not the team.
   Positional matchups: the projected starters slot by slot (PG…C) with a projected edge
   that blends overall with the slot's offence-vs-defence attributes; labelled projected.
   Results are cached per save, date, scope, mode and a roster / rotation / condition
   signature, so a roster move, rotation edit, injury or new day recomputes.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    function g(n, f) { return node ? require('./' + f) : root[n]; }
    return {
      Attr: g('HDPlayerAttributes', 'player-attributes.js'), Mental: g('HDPlayerMental', 'player-mental.js'),
      Roster: g('HDRoster', 'roster.js'), Rot: g('HDRotations', 'rotations.js'), Energy: g('HDEnergy', 'energy.js'),
      Inj: g('HDInjuries', 'injuries.js'), Schedule: g('HDSchedule', 'schedule.js'), Season: g('HDSeason', 'season.js'),
      Coaches: g('HDCoaches', 'coaches.js'), PR: g('HDPlayerRatings', 'player-ratings.js'), Identity: g('HDPlayerIdentity', 'player-identity.js'),
      LS: g('HDLeagueStats', 'league-stats.js'), CS: g('HDCareerStats', 'career-stats.js')
    };
  });
  if (node) module.exports = api;
  else root.HDTeamCompare = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var SCOPES = [
    { id: 'rotation', label: 'Active Rotation' },
    { id: 'starters', label: 'Starting Five' },
    { id: 'roster', label: 'Full Roster' }
  ];
  var MODES = [
    { id: 'baseline', label: 'Baseline', note: 'Ratings as built: injuries and fatigue ignored.' },
    { id: 'ready', label: 'Game-ready', note: 'Injured players removed and their minutes shared out; ratings adjusted for fatigue. Stored ratings never change.' }
  ];
  var CONFIG = {
    role: { base: 0.15, prior: 0.45, tendency: 0.4 },
    strengthShare: 0.2, strengthZ: 0.75, listMax: 4,
    advantageZ: 1.0,
    depthMinutes: 10,            // a rotation player: ≥ 10 of 48 minutes (scaled to the game length)
    slot: { even: 2, ovr: 0.5, att: 0.25, heightNote: 3, ovrNote: 8, defNote: 10 }
  };

  // Positional priors (how much the position owns the skill) and the tendencies that show the role
  var PRIORS = {
    handle: { PG: 1, SG: 0.7, SF: 0.5, PF: 0.3, C: 0.2 },
    rim: { PG: 0.1, SG: 0.2, SF: 0.4, PF: 0.8, C: 1 },
    perim: { PG: 1, SG: 1, SF: 0.9, PF: 0.5, C: 0.25 },
    glass: { PG: 0.3, SG: 0.35, SF: 0.55, PF: 0.9, C: 1 },
    flat: { PG: 0.6, SG: 0.6, SF: 0.6, PF: 0.6, C: 0.6 }
  };
  var ROLE = {
    ballHandling: ['handle', ['pnrHandler', 'passFirst', 'driveKick']],
    pass: ['handle', ['pnrHandler', 'passFirst', 'driveKick']],
    interiorDefense: ['rim', ['helpBlock']], blocks: ['rim', ['helpBlock']],
    perimeterDefense: ['perim', ['onBallPressure']], steal: ['perim', ['gamble', 'onBallPressure']],
    defensiveRebounding: ['glass', ['boxOut']], offensiveRebounding: ['glass', ['crashGlass']],
    threePoint: ['flat', ['threePoint']], midRange: ['flat', ['midRange']],
    dunk: ['flat', ['rimAttack', 'drive']], layups: ['flat', ['rimAttack', 'drive']], lowPost: ['flat', ['postUp']]
  };
  var MENTAL_KEYS = ['iq', 'clutch', 'defConsistency', 'discipline'];

  function catalog() {
    var d = deps(), groups = d.Attr.GROUPS.map(function (g) {
      return { id: g.id, label: g.label, keys: d.Attr.ATTRIBUTES.filter(function (a) { return a.group === g.id; }).map(function (a) { return a.key; }) };
    });
    groups.forEach(function (g) { if (g.id === 'defense') g.keys.push('defConsistency'); });
    groups.push({ id: 'mental', label: 'Mental', keys: ['iq', 'clutch', 'discipline'] });
    return groups;
  }
  function labelOf(key) {
    var d = deps(), a = d.Attr.ATTRIBUTES.filter(function (x) { return x.key === key; })[0];
    if (a) return a.label;
    var m = d.Mental.MENTAL.filter(function (x) { return x.key === key; })[0];
    return m ? m.label : key;
  }
  function allKeys() { return deps().Attr.KEYS.concat(MENTAL_KEYS); }
  function isMental(k) { return MENTAL_KEYS.indexOf(k) !== -1; }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function r1(v) { return v == null ? null : Math.round(v * 10) / 10; }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function rosterOf(save, id) { return (save.players || []).filter(function (p) { return p.teamId === id; }); }
  function nameOf(p) { var I = deps().Identity; return I && I.fullName ? I.fullName(p) : ((p.firstName || '') + ' ' + (p.lastName || '')).trim(); }
  function today(save) { return save.calendar.currentDate; }
  function gameLength(save) { return deps().Rot.gameMinutes(save); }

  /** One player's raw value of a key (attribute or mental), fatigue-adjusted in game-ready mode. */
  function rawValue(p, key, ready) {
    var v = isMental(key) ? (p.mental ? p.mental[key] : null) : (p.attributes ? p.attributes[key] : null);
    if (typeof v !== 'number') return null;
    return ready && !isMental(key) ? deps().Energy.effective(v, key, deps().Energy.energyOf(p)) : v;
  }
  /** Role weight of a player for a key, given the position they play. */
  function roleWeight(p, key, pos) {
    var spec = ROLE[key];
    if (!spec) return 1;
    var prior = PRIORS[spec[0]][pos] != null ? PRIORS[spec[0]][pos] : 0.6;
    var t = p.tendencies || {}, vals = spec[1].map(function (k) { return typeof t[k] === 'number' ? t[k] : 50; });
    // shot types: the stronger of the tendencies (a driver or a rim attacker); roles: their mean
    var tend = spec[0] === 'flat' ? Math.max.apply(null, vals) : vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    var C = CONFIG.role;
    return C.base + C.prior * prior + C.tendency * clamp(tend, 0, 100) / 100;
  }

  /* --- the lineup a team takes into a game ------------------------------------------------------------ */

  /** The effective rotation (what the engine plays) as { minutes, positions, starters{PG..C} }. */
  function effectiveRotation(save, teamId) {
    var R = deps().Rot, rot = R.forEngine(save, teamId) ? R.get(save, teamId) : R.defaults(save, teamId);
    return { minutes: Object.assign({}, rot.minutes), positions: rot.positions || {}, starters: Object.assign({}, rot.units.starters), custom: !!R.forEngine(save, teamId) };
  }
  function fillStarters(starters, players, minutes) {
    var used = {}, out = {};
    POSITIONS.forEach(function (k) { if (starters[k] && players.some(function (p) { return p.id === starters[k]; }) && !used[starters[k]]) { out[k] = starters[k]; used[starters[k]] = 1; } });
    var pool = players.slice().sort(function (a, b) { return (minutes[b.id] || 0) - (minutes[a.id] || 0) || b.overall - a.overall || (a.id < b.id ? -1 : 1); });
    POSITIONS.forEach(function (k) {
      if (out[k]) return;
      var pick = pool.filter(function (p) { return !used[p.id] && p.position === k; })[0] || pool.filter(function (p) { return !used[p.id]; })[0];
      out[k] = pick ? pick.id : null; if (pick) used[pick.id] = 1;
    });
    return out;
  }

  /**
   * The team's lineup in a mode -> { players (available), out (injured, game-ready only), minutes{id},
   * starters{PG..C}, positions{id: pos}, custom (saved rotation in use) }
   */
  function lineup(save, teamId, mode) {
    var d = deps(), all = rosterOf(save, teamId), G = gameLength(save), rot = effectiveRotation(save, teamId);
    var ready = mode === 'ready', players = all, out = [], starters = rot.starters, minutes = rot.minutes;
    if (ready) {
      var gr = d.Inj.gameRoster(save, teamId, today(save));
      players = gr.players; out = gr.out; starters = gr.starters;
      var ids = {}; players.forEach(function (p) { ids[p.id] = 1; });
      var lost = 0; minutes = {};
      Object.keys(rot.minutes).forEach(function (id) { if (ids[id]) minutes[id] = rot.minutes[id]; else lost += rot.minutes[id] || 0; });
      players.forEach(function (p) { if (minutes[p.id] == null) minutes[p.id] = 0; });
      // share the missing minutes over the healthy rotation in proportion, never above the game length
      for (var guard = 0; lost > 0.01 && guard < 20; guard++) {
        var open = players.filter(function (p) { return minutes[p.id] > 0 && minutes[p.id] < G; });
        if (!open.length) open = players.filter(function (p) { return minutes[p.id] < G; }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 1);
        if (!open.length) break;
        var base = open.reduce(function (s, p) { return s + (minutes[p.id] || 1); }, 0), given = 0;
        open.forEach(function (p) { var add = Math.min(G - minutes[p.id], lost * (minutes[p.id] || 1) / base); minutes[p.id] += add; given += add; });
        lost -= given;
      }
    }
    starters = fillStarters(starters, players, minutes);
    var positions = {};
    players.forEach(function (p) { positions[p.id] = (rot.positions[p.id] && rot.positions[p.id].primary) || p.position; });
    POSITIONS.forEach(function (k) { if (starters[k]) positions[starters[k]] = k; });
    return { players: players, all: all, out: out, minutes: minutes, starters: starters, positions: positions, custom: rot.custom, G: G };
  }

  /* --- a team's profile ------------------------------------------------------------------------------- */

  function scopeWeights(lu, scope) {
    var list = [];
    if (scope === 'starters') POSITIONS.forEach(function (k) { var p = lu.players.filter(function (x) { return x.id === lu.starters[k]; })[0]; if (p) list.push({ p: p, w: 1 }); });
    else if (scope === 'roster') lu.players.forEach(function (p) { list.push({ p: p, w: 1 }); });
    else lu.players.forEach(function (p) { var m = lu.minutes[p.id] || 0; if (m > 0) list.push({ p: p, w: m }); });
    if (!list.length) lu.players.forEach(function (p) { list.push({ p: p, w: 1 }); });   // no rotation at all: fall back to the roster
    return list;
  }

  function wmean(list, f) {
    var s = 0, w = 0;
    list.forEach(function (x) { var v = f(x.p); if (v == null || isNaN(v)) return; s += v * x.w; w += x.w; });
    return w ? s / w : null;
  }

  function profile(save, teamId, scope, mode) {
    var d = deps(), lu = lineup(save, teamId, mode), ready = mode === 'ready', list = scopeWeights(lu, scope);
    var attrs = {};
    allKeys().forEach(function (k) {
      var s = 0, w = 0;
      list.forEach(function (x) {
        var v = rawValue(x.p, k, ready); if (v == null) return;
        var ww = x.w * roleWeight(x.p, k, lu.positions[x.p.id] || x.p.position);
        s += v * ww; w += ww;
      });
      attrs[k] = w ? s / w : null;
    });
    var cats = {};
    catalog().forEach(function (c) {
      var vals = c.keys.map(function (k) { return attrs[k]; }).filter(function (v) { return v != null; });
      cats[c.id] = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
    });
    return { teamId: teamId, scope: scope, mode: mode, attrs: attrs, categories: cats, construction: construction(save, lu, list), lineup: lu };
  }

  function construction(save, lu, list) {
    var d = deps(), G = lu.G, starterIds = POSITIONS.map(function (k) { return lu.starters[k]; }).filter(Boolean);
    var starters = lu.players.filter(function (p) { return starterIds.indexOf(p.id) !== -1; });
    var bench = lu.players.filter(function (p) { return starterIds.indexOf(p.id) === -1 && (lu.minutes[p.id] || 0) > 0; });
    var benchW = bench.map(function (p) { return { p: p, w: lu.minutes[p.id] }; });
    var rot = lu.players.filter(function (p) { return (lu.minutes[p.id] || 0) > 0; }).map(function (p) { return { p: p, w: lu.minutes[p.id] }; });
    var injured = lu.all.filter(function (p) { return d.Inj.isOut(save, p, today(save)); });
    var depth = {};
    POSITIONS.forEach(function (k) {
      var at = lu.players.filter(function (p) { return (lu.positions[p.id] || p.position) === k; }).sort(function (a, b) { return b.overall - a.overall; });
      depth[k] = { count: at.length, best: at.length ? at[0].overall : null, bestId: at.length ? at[0].id : null };
    });
    return {
      teamOverall: d.Roster.teamOverall(lu.players),
      startingOverall: starters.length ? starters.reduce(function (s, p) { return s + p.overall; }, 0) / starters.length : null,
      benchOverall: benchW.length ? wmean(benchW, function (p) { return p.overall; }) : null,
      benchMinutes: benchW.reduce(function (s, x) { return s + x.w; }, 0),
      rotationDepth: lu.players.filter(function (p) { return (lu.minutes[p.id] || 0) >= G * CONFIG.depthMinutes / 48 - 1e-9; }).length,
      height: wmean(list, function (p) { return p.heightIn; }),
      weight: wmean(list, function (p) { return p.weightLb; }),
      age: wmean(list, function (p) { return p.age; }),
      energy: rot.length ? wmean(rot, function (p) { return d.Energy.energyOf(p); }) : null,
      injured: injured.length, injuredIds: injured.map(function (p) { return p.id; }),
      rosterSize: lu.all.length, available: lu.players.length,
      count80: lu.players.filter(function (p) { return p.overall >= 80; }).length,
      count90: lu.players.filter(function (p) { return p.overall >= 90; }).length,
      depth: depth
    };
  }

  /* --- the league and the cache ----------------------------------------------------------------------- */

  var cache = { key: null, value: null };
  // cheap signature of everything a profile reads (FNV-1a over a compact string)
  function signature(save) {
    var parts = [save.id, today(save), (save.teams || []).length, gameLength(save)];
    (save.players || []).forEach(function (p) {
      if (!p.teamId) return;
      var a = 0, at = p.attributes || {}, m = p.mental || {};
      for (var k in at) a += at[k] * (k.length + 1);          // ratings edited in place (Team Management) change this
      for (var j in m) a += m[j] * (j.length + 7);
      parts.push(p.id, p.teamId, p.overall, p.position, a, Math.round(d0(p) * 10), p.injury && p.injury.returnDate || '');
    });
    parts.push(JSON.stringify(save.rotations || {}), JSON.stringify(save.lineups || {}));
    var s = parts.join('|'), h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + ':' + s.length;
  }
  function d0(p) { return deps().Energy.energyOf(p); }

  function stats(values) {
    var v = values.filter(function (x) { return x != null; });
    if (!v.length) return { mean: null, sd: null };
    var m = v.reduce(function (a, b) { return a + b; }, 0) / v.length;
    var sd = Math.sqrt(v.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / v.length);
    return { mean: m, sd: sd };
  }
  function rankOf(values, id, higherBetter) {
    var mine = values[id]; if (mine == null) return null;
    var better = 0;
    Object.keys(values).forEach(function (k) { var x = values[k]; if (x == null) return; if (higherBetter === false ? x < mine - 1e-9 : x > mine + 1e-9) better++; });
    return better + 1;
  }

  var CONSTRUCTION_RANKED = { teamOverall: true, startingOverall: true, benchOverall: true, rotationDepth: true, height: true, weight: null, age: null, energy: true, count80: true, count90: true, injured: false };

  /** Every team profiled in one scope and mode, with league means, SDs and ranks (cached). */
  function league(save, scope, mode) {
    scope = scope || 'rotation'; mode = mode || 'baseline';
    var key = signature(save) + '|' + scope + '|' + mode;
    if (cache.key === key) return cache.value;
    var teams = (save.teams || []).map(function (t) { return t.id; }), profiles = {};
    teams.forEach(function (id) { profiles[id] = profile(save, id, scope, mode); });
    var dist = { attrs: {}, categories: {}, construction: {} };
    function build(bucket, keys, get, higher) {
      keys.forEach(function (k) {
        var vals = {}; teams.forEach(function (id) { vals[id] = get(profiles[id], k); });
        var st = stats(teams.map(function (id) { return vals[id]; })), ranks = {};
        teams.forEach(function (id) { ranks[id] = rankOf(vals, id, higher ? higher(k) : true); });
        dist[bucket][k] = { mean: st.mean, sd: st.sd, ranks: ranks, values: vals };
      });
    }
    build('attrs', allKeys(), function (p, k) { return p.attrs[k]; });
    build('categories', catalog().map(function (c) { return c.id; }), function (p, k) { return p.categories[k]; });
    build('construction', Object.keys(CONSTRUCTION_RANKED), function (p, k) { return p.construction[k]; }, function (k) { return CONSTRUCTION_RANKED[k]; });
    var value = { scope: scope, mode: mode, teams: teams.length, profiles: profiles, dist: dist, key: key };
    cache = { key: key, value: value };
    return value;
  }
  function clearCache() { cache = { key: null, value: null }; }

  function z(L, bucket, k, id) {
    var d = L.dist[bucket][k]; if (!d) return null;
    var v = d.values[id]; if (v == null || d.mean == null) return null;
    return d.sd > 1e-9 ? (v - d.mean) / d.sd : 0;
  }

  /* --- strengths, weaknesses and matchup advantages --------------------------------------------------- */

  function strengthsFor(L, id) {
    var N = L.teams, top = Math.max(1, Math.ceil(N * CONFIG.strengthShare)), bottom = N - top + 1;
    var cats = catalog(), strong = [], weak = [];
    function consider(bucket, k, label, kind, catId) {
      var zz = z(L, bucket, k, id), rank = L.dist[bucket][k].ranks[id]; if (zz == null || rank == null) return;
      var item = { key: k, label: label, kind: kind, category: catId || null, rank: rank, of: N, z: r1(zz), value: r1(L.dist[bucket][k].values[id]), league: r1(L.dist[bucket][k].mean) };
      if (rank <= top && zz >= CONFIG.strengthZ) strong.push(item);
      else if (rank >= bottom && zz <= -CONFIG.strengthZ) weak.push(item);
    }
    cats.forEach(function (c) { consider('categories', c.id, c.label, 'category', c.id); });
    cats.forEach(function (c) { c.keys.forEach(function (k) { consider('attrs', k, labelOf(k), 'attribute', c.id); }); });
    consider('construction', 'benchOverall', 'Bench quality', 'roster');
    consider('construction', 'height', 'Size', 'roster');
    function pick(list) {
      // categories first; an attribute only when its category isn't already listed
      var cat = list.filter(function (x) { return x.kind !== 'attribute'; }).sort(function (a, b) { return Math.abs(b.z) - Math.abs(a.z); });
      var covered = {}; cat.forEach(function (x) { if (x.category) covered[x.category] = 1; });
      var att = list.filter(function (x) { return x.kind === 'attribute' && !covered[x.category]; }).sort(function (a, b) { return Math.abs(b.z) - Math.abs(a.z); });
      var seenCat = {};
      att = att.filter(function (x) { if (seenCat[x.category]) return false; seenCat[x.category] = 1; return true; });   // one per category
      return cat.concat(att).slice(0, CONFIG.listMax);
    }
    return { strengths: pick(strong), weaknesses: pick(weak) };
  }

  function mean(arr) { var v = arr.filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }
  // One team's offence (or edge) against the other's defence, both as league z-scores
  var PAIRS = [
    { id: 'inside', label: 'Inside scoring vs rim protection', off: function (L, id) { return z(L, 'categories', 'inside', id); }, def: function (L, id) { return mean([z(L, 'attrs', 'interiorDefense', id), z(L, 'attrs', 'blocks', id)]); } },
    { id: 'outside', label: 'Outside shooting vs perimeter defense', off: function (L, id) { return mean([z(L, 'attrs', 'threePoint', id), z(L, 'attrs', 'midRange', id)]); }, def: function (L, id) { return z(L, 'attrs', 'perimeterDefense', id); } },
    { id: 'glass', label: 'Offensive rebounding vs defensive rebounding', off: function (L, id) { return z(L, 'attrs', 'offensiveRebounding', id); }, def: function (L, id) { return z(L, 'attrs', 'defensiveRebounding', id); } },
    { id: 'ball', label: 'Ball security vs ball pressure', off: function (L, id) { return z(L, 'categories', 'playmaking', id); }, def: function (L, id) { return mean([z(L, 'attrs', 'steal', id), z(L, 'attrs', 'perimeterDefense', id)]); } },
    { id: 'size', label: 'Size', off: function (L, id) { return z(L, 'construction', 'height', id); }, def: function (L, id) { return z(L, 'construction', 'height', id); } }
  ];
  function advantages(L, aId, bId) {
    var out = [];
    PAIRS.forEach(function (pr) {
      [[aId, bId], [bId, aId]].forEach(function (ab) {
        var o = pr.off(L, ab[0]), dd = pr.def(L, ab[1]);
        if (o == null || dd == null) return;
        var gap = o - dd;
        if (gap >= CONFIG.advantageZ) out.push({ id: pr.id, label: pr.label, teamId: ab[0], against: ab[1], gap: r1(gap) });
      });
    });
    return out.sort(function (x, y) { return y.gap - x.gap; });
  }

  /* --- positional matchups ---------------------------------------------------------------------------- */

  function seasonLine(save, pid) {
    var d = deps(), Y = save.calendar.seasonYear;
    var b = d.LS && d.LS.bucket ? d.LS.bucket(save, Y, 'regular', false) : null;
    if (!b || !b.c.players[pid]) return null;
    var ss = b.c.players[pid].filter(function (s) { return s.seasonYear === Y && s.competition === 'regular' && s.g > 0; });
    if (!ss.length) return null;
    var L = d.CS.line(b.c, ss);
    return { g: L.totals.g, mpg: L.perGame.mp, pts: L.perGame.pts, reb: L.perGame.trb, ast: L.perGame.ast, stl: L.perGame.stl, blk: L.perGame.blk, ts: L.advanced.ts, per: L.advanced.per };
  }
  function att(p, k, ready) { var v = rawValue(p, k, ready); return v == null ? 0 : v; }
  function guardSlot(k) { return k === 'PG' || k === 'SG' || k === 'SF'; }
  function scoring(p, ready) { return Math.max(mean([att(p, 'dunk', ready), att(p, 'layups', ready), att(p, 'lowPost', ready)]), mean([att(p, 'threePoint', ready), att(p, 'midRange', ready)])); }
  function defending(p, k, ready) { return guardSlot(k) ? att(p, 'perimeterDefense', ready) : mean([att(p, 'interiorDefense', ready), att(p, 'blocks', ready)]); }

  function slots(save, A, B, mode) {
    var ready = mode === 'ready', C = CONFIG.slot;
    function playerOf(prof, k) { var id = prof.lineup.starters[k]; return id ? prof.lineup.players.filter(function (p) { return p.id === id; })[0] || null : null; }
    function card(p) {
      if (!p) return null;
      return { id: p.id, name: nameOf(p), overall: p.overall, age: p.age, heightIn: p.heightIn || null, weightLb: p.weightLb || null,
        archetype: p.archetype && deps().PR && deps().PR.archetypeLabel ? deps().PR.archetypeLabel(p.archetype) : null, position: p.position, energy: Math.round(deps().Energy.energyOf(p)), season: seasonLine(save, p.id),
        scoring: Math.round(scoring(p, ready)) };
    }
    return POSITIONS.map(function (k) {
      var a = playerOf(A, k), b = playerOf(B, k), notes = [], edge = null, edgeTeam = null;
      if (a && b) {
        var e = C.ovr * (a.overall - b.overall) + C.att * (scoring(a, ready) - defending(b, k, ready)) - C.att * (scoring(b, ready) - defending(a, k, ready));
        edge = r1(e); edgeTeam = Math.abs(e) < C.even ? null : e > 0 ? A.teamId : B.teamId;
        var dh = (a.heightIn || 0) - (b.heightIn || 0);
        if (a.heightIn && b.heightIn && Math.abs(dh) >= C.heightNote) notes.push({ kind: 'height', teamId: dh > 0 ? A.teamId : B.teamId, text: nameOf(dh > 0 ? a : b) + ' has ' + Math.abs(dh) + '″ on ' + nameOf(dh > 0 ? b : a) });
        var dv = a.overall - b.overall;
        if (Math.abs(dv) >= C.ovrNote) notes.push({ kind: 'overall', teamId: dv > 0 ? A.teamId : B.teamId, text: nameOf(dv > 0 ? a : b) + ' rates ' + Math.abs(dv) + ' overall points higher' });
        [[a, b, A.teamId], [b, a, B.teamId]].forEach(function (x) {
          var gap = defending(x[0], k, ready) - scoring(x[1], ready);
          if (gap >= C.defNote) notes.push({ kind: 'defense', teamId: x[2], text: nameOf(x[0]) + ' is a tough defensive assignment for ' + nameOf(x[1]) });
        });
      }
      return { slot: k, a: card(a), b: card(b), edge: edge, edgeTeamId: edgeTeam, notes: notes };
    });
  }

  /* --- header and the whole comparison ---------------------------------------------------------------- */

  function header(save, teamId) {
    var d = deps(), t = teamOf(save, teamId); if (!t) return null;
    var Y = save.calendar.seasonYear, rec = d.Schedule.record(save, Y, teamId, 'regular');
    var conf = ((save.league && save.league.conferences) || []).filter(function (c) { return c.id === t.conference; })[0];
    var div = ((save.league && save.league.divisions) || []).filter(function (x) { return x.id === t.division; })[0];
    var coach = d.Coaches && save.coaches ? d.Coaches.forTeam(save, teamId) : null;
    var all = rosterOf(save, teamId);
    return {
      id: t.id, fullName: t.fullName, abbreviation: t.abbreviation, logo: t.logo, colors: t.colors || {},
      conference: conf ? conf.name : null, division: div ? div.name : null,
      overall: d.Roster.teamOverall(all), record: { w: rec.w, l: rec.l },
      averageAge: all.length ? all.reduce(function (s, p) { return s + p.age; }, 0) / all.length : null,
      rosterSize: all.length, season: save.calendar.seasonLabel || String(Y),
      coach: coach ? d.Coaches.fullName(coach) : null,
      user: t.id === save.userTeamId
    };
  }

  /** The user's next scheduled opponent (first game not yet played this season), or null. */
  function nextOpponent(save, teamId) {
    var d = deps(); teamId = teamId || save.userTeamId;
    var list = d.Schedule.teamGames(save, save.calendar.seasonYear, teamId).filter(function (g) { return g.status !== 'final' && g.status !== 'canceled'; })
      .sort(function (a, b) { return d.Season.compareDates(a.date, b.date) || String(a.time).localeCompare(String(b.time)); });
    var g = list[0];
    if (!g) return null;
    return { teamId: g.homeId === teamId ? g.awayId : g.homeId, gameId: g.id, date: g.date, home: g.homeId === teamId };
  }

  /** Default pair: the user's team vs the next opponent (or the next team in the list). */
  function defaultPair(save) {
    var a = save.userTeamId, n = nextOpponent(save, a);
    var b = n ? n.teamId : ((save.teams || []).filter(function (t) { return t.id !== a; })[0] || {}).id;
    return { a: a, b: b, nextGame: n };
  }

  /**
   * compare(save, aId, bId, { scope, mode }) -> { scope, mode, teams, a, b (headers), categories[], strengths{a,b},
   * advantages[], construction{ a, b, ranks }, matchups[] }. Pure: the save is never written.
   */
  function compare(save, aId, bId, opts) {
    opts = opts || {};
    var scope = SCOPES.some(function (s) { return s.id === opts.scope; }) ? opts.scope : 'rotation';
    var mode = opts.mode === 'ready' ? 'ready' : 'baseline';
    if (!teamOf(save, aId) || !teamOf(save, bId)) return null;
    var L = league(save, scope, mode), A = L.profiles[aId], B = L.profiles[bId];
    var categories = catalog().map(function (c) {
      var dc = L.dist.categories[c.id];
      return {
        id: c.id, label: c.label, a: r1(A.categories[c.id]), b: r1(B.categories[c.id]), league: r1(dc.mean),
        rankA: dc.ranks[aId], rankB: dc.ranks[bId],
        attributes: c.keys.map(function (k) {
          var da = L.dist.attrs[k];
          return { key: k, label: labelOf(k), a: r1(A.attrs[k]), b: r1(B.attrs[k]), league: r1(da.mean), rankA: da.ranks[aId], rankB: da.ranks[bId], role: !!ROLE[k] };
        })
      };
    });
    var cranks = {};
    Object.keys(CONSTRUCTION_RANKED).forEach(function (k) { var dd = L.dist.construction[k]; cranks[k] = { a: dd.ranks[aId], b: dd.ranks[bId], league: r1(dd.mean), higherBetter: CONSTRUCTION_RANKED[k] }; });
    return {
      scope: scope, mode: mode, teams: L.teams, gameLength: gameLength(save),
      a: header(save, aId), b: header(save, bId),
      categories: categories,
      strengths: { a: strengthsFor(L, aId), b: strengthsFor(L, bId) },
      advantages: advantages(L, aId, bId),
      construction: { a: A.construction, b: B.construction, ranks: cranks },
      lineups: { a: { out: A.lineup.out.map(function (p) { return p.id; }), custom: A.lineup.custom }, b: { out: B.lineup.out.map(function (p) { return p.id; }), custom: B.lineup.custom } },
      matchups: slots(save, A, B, mode)
    };
  }

  return {
    POSITIONS: POSITIONS, SCOPES: SCOPES, MODES: MODES, CONFIG: CONFIG,
    catalog: catalog, labelOf: labelOf, roleWeight: roleWeight, lineup: lineup, profile: profile,
    league: league, clearCache: clearCache, compare: compare, nextOpponent: nextOpponent, defaultPair: defaultPair,
    header: header, signature: signature
  };
});
