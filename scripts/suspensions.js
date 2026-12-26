/* ==========================================================================
   HOOPS DYNASTY — suspensions (model: no DOM)

   Player suspensions issued by the league office (Commissioner Mode: the
   commissioner UI is the only caller of issue / lift; nothing in the
   simulation suspends anyone on its own).

   STORE  save.suspensions = { version, items: [item] }
          item = { id 'susp-<n>', playerId, teamId (at issue), games, served,
                   gameIds[] (the team games he sat out), reason, date,
                   seasonYear, status 'active' | 'served' | 'lifted',
                   endDate | null }
   A suspension is served in his team's games: regular season, play-in and
   playoffs (never preseason or All-Star events). While it's active the
   player is unavailable exactly like an injured one: HDInjuries.isOut /
   gameRoster leave him out of the game snapshot (and never use him as an
   emergency fill-in), so lineups, rotations, matchups and the engine follow
   with no engine change (pregame setup draws no randomness). HDGameSim.finish
   calls afterGame(save, game) once per final; it counts the game for every
   active suspension of a player on either team and closes the suspension on
   its last game. A free agent serves nothing until he signs; a suspension
   carries over into the next season.

   REASONS  conduct, technicals (an accumulation of technical fouls),
   altercation, other. technicals(save, seasonYear) lists the season's
   technical fouls by player (from HDCareerStats stints: regular season and
   playoffs), most first, for the discipline list.

   NEWS  issuing reports "The league suspends X N games for ..." under League
   Office (the All feed and the ticker); the commissioner is never named.

   API  VERSION, REASONS, ensure, isValid, active, isOut, remaining, list,
        issue, lift, afterGame, technicals, label
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? function (n) { return require('./' + n + '.js'); } : null, root);
  if (node) module.exports = api;
  else root.HDSuspensions = api;
})(typeof self !== 'undefined' ? self : this, function (req, root) {
  'use strict';

  var VERSION = 1;
  var G = { news: 'HDNews', season: 'HDSeason', 'player-identity': 'HDPlayerIdentity' };
  function mod(n) { return req ? req(n) : root[G[n]]; }

  var REASONS = Object.freeze({
    conduct: { label: 'Conduct detrimental to the league', news: 'conduct detrimental to the league' },
    technicals: { label: 'Accumulated technical fouls', news: 'an accumulation of technical fouls' },
    altercation: { label: 'On-court altercation', news: 'an on-court altercation' },
    other: { label: 'Violation of league rules', news: 'violating league rules' }
  });
  var COUNTS = { regular: true, 'play-in': true, playoffs: true, finals: true };
  var MAX_GAMES = 82;

  function ensure(save) {
    if (!save.suspensions || typeof save.suspensions !== 'object') save.suspensions = { version: VERSION, items: [] };
    if (!Array.isArray(save.suspensions.items)) save.suspensions.items = [];
    save.suspensions.version = VERSION;
    return save.suspensions;
  }
  function isValid(s) {
    if (s === undefined) return true;
    if (!s || typeof s !== 'object' || !Array.isArray(s.items)) return false;
    var ids = {};
    return s.items.every(function (x) {
      if (!x || typeof x.id !== 'string' || ids[x.id] || typeof x.playerId !== 'string') return false;
      ids[x.id] = true;
      return Number.isInteger(x.games) && x.games >= 1 && Number.isInteger(x.served) && x.served >= 0 && x.served <= x.games &&
        Array.isArray(x.gameIds) && REASONS[x.reason] && ['active', 'served', 'lifted'].indexOf(x.status) !== -1;
    });
  }

  function items(save) { return (save && save.suspensions && save.suspensions.items) || []; }
  /** The player's active suspension, or null. */
  function active(save, pid) {
    var list = items(save);
    for (var i = 0; i < list.length; i++) if (list[i].playerId === pid && list[i].status === 'active') return list[i];
    return null;
  }
  function isOut(save, p) { return !!(p && save && save.suspensions && active(save, p.id)); }
  function remaining(x) { return x ? Math.max(0, x.games - x.served) : 0; }
  /** Every suspension of a player (or all), newest first. */
  function list(save, pid) { return items(save).filter(function (x) { return !pid || x.playerId === pid; }).slice().reverse(); }
  function label(x) { var n = remaining(x); return 'Suspended · ' + n + (n === 1 ? ' game' : ' games') + ' left'; }

  function find(save, pid) {
    var pools = [save.players || [], save.freeAgents || []];
    for (var i = 0; i < pools.length; i++) for (var j = 0; j < pools[i].length; j++) if (pools[i][j].id === pid) return pools[i][j];
    return null;
  }

  /**
   * spec { playerId, games 1–82, reason, date? } -> { ok, errors, item }
   * Effective immediately: today's games he hasn't started go on without him.
   */
  function issue(save, spec) {
    spec = spec || {};
    var p = find(save, spec.playerId), errors = {};
    if (!p) errors.playerId = 'Only active players and free agents can be suspended.';
    else if (active(save, p.id)) errors.playerId = 'Already suspended (' + remaining(active(save, p.id)) + ' games left).';
    if (!Number.isInteger(spec.games) || spec.games < 1 || spec.games > MAX_GAMES) errors.games = 'A suspension is 1–' + MAX_GAMES + ' games.';
    if (!REASONS[spec.reason]) errors.reason = 'Choose a reason.';
    if (Object.keys(errors).length) return { ok: false, errors: errors };
    var st = ensure(save), date = spec.date || save.calendar.currentDate;
    var n = st.items.length + 1, id;
    do { id = 'susp-' + n++; } while (st.items.some(function (x) { return x.id === id; }));   // eslint-disable-line no-loop-func
    var item = { id: id, playerId: p.id, teamId: p.teamId || null, games: spec.games, served: 0, gameIds: [], reason: spec.reason,
      date: date, seasonYear: save.calendar.seasonYear, status: 'active', endDate: null };
    st.items.push(item);
    var N = mod('news');
    if (N && N.record) N.record(save, { type: 'suspension', key: id, date: date, data: { playerId: p.id, teamId: p.teamId || null, games: spec.games, reason: spec.reason } });
    return { ok: true, item: item, newsKey: 'suspension:' + id };
  }

  /** Ends an active suspension early. */
  function lift(save, id, date) {
    var x = items(save).filter(function (s) { return s.id === id; })[0];
    if (!x || x.status !== 'active') return { ok: false, errors: { _: 'No active suspension.' } };
    x.status = 'lifted';
    x.endDate = date || save.calendar.currentDate;
    return { ok: true, item: x };
  }

  /** After a final (HDGameSim.finish): count it for suspended players on either team. Idempotent per game. */
  function afterGame(save, g) {
    if (!g || !save.suspensions || !COUNTS[g.phase]) return [];
    var done = [];
    items(save).forEach(function (x) {
      if (x.status !== 'active' || x.gameIds.indexOf(g.id) !== -1) return;
      var p = (save.players || []).filter(function (q) { return q.id === x.playerId; })[0];
      if (!p || (p.teamId !== g.awayId && p.teamId !== g.homeId)) return;
      x.gameIds.push(g.id);
      x.served += 1;
      if (x.served >= x.games) { x.status = 'served'; x.endDate = g.date; done.push(x); }
    });
    return done;
  }

  /** The season's technical fouls by player (regular season + playoffs), most first. -> [{ playerId, tf }] */
  function technicals(save, seasonYear) {
    var c = save.careerStats && save.careerStats.players, out = [];
    if (!c) return out;
    Object.keys(c).forEach(function (pid) {
      var tf = c[pid].reduce(function (a, s) { return s.seasonYear === seasonYear && s.competition !== 'preseason' ? a + (s.tf || 0) : a; }, 0);
      if (tf > 0) out.push({ playerId: pid, tf: tf });
    });
    return out.sort(function (a, b) { return b.tf - a.tf || (a.playerId < b.playerId ? -1 : 1); });
  }

  return {
    VERSION: VERSION, REASONS: REASONS, MAX_GAMES: MAX_GAMES,
    ensure: ensure, isValid: isValid, active: active, isOut: isOut, remaining: remaining, list: list, label: label,
    issue: issue, lift: lift, afterGame: afterGame, technicals: technicals
  };
});
