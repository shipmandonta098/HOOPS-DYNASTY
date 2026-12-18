/* ==========================================================================
   HOOPS DYNASTY — pregame matchup snapshots (scripts/matchup-snapshots.js, HDMatchupSnapshots)
   save.pregameSnapshots = { version: 1, games: { gameId: snapshot } }

   A compact record of how a matchup stood at tip-off, written once by HDGameSim.start just
   before the engine runs (after the spread is locked) and never changed afterwards. It is
   what a completed game's Pregame tab shows, so a historical comparison never uses today's
   rosters, ratings or stats. A game without a snapshot (played before this was kept, or
   pruned) is shown as unavailable, never rebuilt.

   snapshot = { v, gameId, seasonYear, phase, date, series, gameNumber,
     spread: { text, teamId },                    the schedule's locked line (HDSchedule.favoriteLine)
     teams: [away, home] each {
       id, abbr, rec: [w, l], l10: [w, l], streak ('W3' | null),
       stats: [g, w, l, pts, oppPts, ortg, drtg, net, pace, efg, tpPct, tovPct, drbPct] | null
              (STAT_KEYS order; regular season to date, from box scores: HDTeamMatchup.teamStats;
              null in the preseason; view() expands it)
       post:  the same for the postseason to date (postseason games only)
       starters: [[playerId, name, position, overall] × 5]   as the engine started them
       out: [[playerId, name, position, overall, injury, estimate, returnDate, dayToDay 0|1]]
       energy: the dressed players' pregame energy weighted by planned minutes (engine v3+), or null
       rest: { days, b2b: 'first' | 'second' | null, road } | null } }

   No random numbers, no effect on the game. Retention (prune, daily; about 1 KB a game): other
   league games for CONFIG.leagueDays days; the user's games and the postseason for
   CONFIG.keepSeasons seasons in all.

     HDMatchupSnapshots.capture(save, game, engineState)  -> snapshot (idempotent: an existing one is kept)
     HDMatchupSnapshots.get(save, gameId)                 -> snapshot | null (as stored)
     HDMatchupSnapshots.view(save, gameId)                -> the snapshot with stats as objects | null
     HDMatchupSnapshots.prune(save)
     HDMatchupSnapshots.ensure(save) / isValid(store)
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    function g(n, f) { return node ? require('./' + f) : root[n]; }
    return { Sn: g('HDSeason', 'season.js'), S: g('HDSchedule', 'schedule.js'), Inj: g('HDInjuries', 'injuries.js'), TM: g('HDTeamMatchup', 'team-matchup.js'), Identity: g('HDPlayerIdentity', 'player-identity.js') };
  });
  if (node) module.exports = api;
  else root.HDMatchupSnapshots = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = { keepSeasons: 5, leagueDays: 30 };
  var POST = ['play-in', 'playoffs', 'finals'];
  var STAT_KEYS = ['g', 'w', 'l', 'pts', 'oppPts', 'ortg', 'drtg', 'net', 'pace', 'efg', 'tpPct', 'tovPct', 'drbPct'];
  function pack(o) { return o ? STAT_KEYS.map(function (k) { return o[k] == null ? null : o[k]; }) : null; }
  function unpack(a) { if (!a) return null; var o = {}; STAT_KEYS.forEach(function (k, i) { o[k] = a[i] == null ? null : a[i]; }); return o; }

  function ensure(save) {
    if (!save.pregameSnapshots || typeof save.pregameSnapshots.games !== 'object' || !save.pregameSnapshots.games) save.pregameSnapshots = { version: VERSION, games: {} };
    return save.pregameSnapshots;
  }
  function isValid(store) { return !!store && typeof store === 'object' && typeof store.games === 'object' && store.games !== null && !Array.isArray(store.games); }
  function get(save, gameId) { var s = save.pregameSnapshots; return s && s.games && s.games[gameId] || null; }
  function nameOf(p) { var I = deps().Identity; return I && I.fullName ? I.fullName(p) : ((p.firstName || '') + ' ' + (p.lastName || '')).trim(); }

  function side(save, g, tid, es, v) {
    var d = deps(), S = d.S, Y = g.seasonYear, pre = g.phase === 'preseason', post = POST.indexOf(g.phase) !== -1;
    var rec = S.record(save, Y, tid, pre ? 'preseason' : 'regular'), t = S.identity(save, Y, tid);
    var energy = null;
    if (es && v >= 3) {
      var sw = 0, sv = 0;
      es.players.forEach(function (r) { var c = r[10]; if (c && r[6] > 0) { sw += r[6]; sv += r[6] * c[0]; } });
      energy = sw > 0 ? Math.round(sv / sw) : null;
    }
    var out = (save.players || []).filter(function (p) { return p.teamId === tid; }).map(function (p) {
      var i = d.Inj.status(save, p, g.date);
      return i ? [p.id, nameOf(p), p.position, p.overall, i.text, i.label, i.returnDate, i.dayToDay ? 1 : 0] : null;
    }).filter(Boolean).sort(function (a, b) { return b[3] - a[3]; });
    var c = S.context ? S.context(save, g, tid) : null;
    return {
      id: tid, abbr: t.abbreviation, rec: [rec.w, rec.l], l10: rec.last10 ? [rec.last10.w, rec.last10.l] : null,
      streak: rec.streak && rec.streak.type ? rec.streak.type + rec.streak.count : null,
      stats: pre ? null : pack(d.TM.teamStats(save, Y, tid, 'regular')),
      post: post ? pack(d.TM.teamStats(save, Y, tid, 'postseason')) : undefined,
      starters: es ? es.players.filter(function (r) { return r[5]; }).map(function (r) { return [r[0], r[1], r[3], r[4]]; }) : [],
      out: out, energy: energy,
      rest: c ? { days: c.restDays, b2b: c.backToBack || null, road: c.consecutiveRoad || 0 } : null
    };
  }

  /** Record the pregame snapshot of a scheduled game about to tip off (st: the fresh engine state). */
  function capture(save, g, st) {
    var store = ensure(save);
    if (!g || store.games[g.id]) return g ? store.games[g.id] : null;
    var S = deps().S, es = st && st.snapshot ? st.snapshot : null, v = es ? es.v : 0;
    var fav = S.favoriteLine(save, g);
    var snap = {
      v: VERSION, gameId: g.id, seasonYear: g.seasonYear, phase: g.phase, date: g.date,
      series: g.seriesId && S.seriesSummary ? S.seriesSummary(save, g.seriesId, g.seasonYear) || null : null, gameNumber: g.gameNumber || null,
      spread: { text: fav.text, teamId: fav.teamId },
      teams: [side(save, g, g.awayId, es && es.teams[0], v), side(save, g, g.homeId, es && es.teams[1], v)]
    };
    store.games[g.id] = snap;
    return snap;
  }

  function view(save, gameId) {
    var s = get(save, gameId);
    if (!s) return null;
    var out = JSON.parse(JSON.stringify(s));
    out.teams.forEach(function (t) { t.stats = unpack(t.stats); t.post = unpack(t.post); });
    return out;
  }

  /** Other league games for leagueDays days; the user's games and the postseason for keepSeasons seasons. */
  function prune(save) {
    var store = save.pregameSnapshots;
    if (!store || !store.games) return;
    var year = save.calendar.seasonYear, user = save.userTeamId, cutoff = deps().Sn.addDays(save.calendar.currentDate, -CONFIG.leagueDays);
    Object.keys(store.games).forEach(function (id) {
      var s = store.games[id];
      if (!s) { delete store.games[id]; return; }
      var mine = s.teams && (s.teams[0].id === user || s.teams[1].id === user), post = POST.indexOf(s.phase) !== -1;
      if (s.seasonYear <= year - CONFIG.keepSeasons || (!mine && !post && s.date < cutoff)) delete store.games[id];
    });
  }

  return { VERSION: VERSION, CONFIG: CONFIG, STAT_KEYS: STAT_KEYS, ensure: ensure, isValid: isValid, get: get, view: view, capture: capture, prune: prune };
});
