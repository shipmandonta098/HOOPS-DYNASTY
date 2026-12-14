/* ==========================================================================
   HOOPS DYNASTY — League Trends model (how the game is played, season by season).
   No DOM; nothing stored. Every value comes from the league statistics database
   (HDLeagueStats buckets: the box totals of every recorded game), summed over all
   teams of one season and competition:

     totals      the league's sums (both teams of every game)
     perGame     per team per game: sum ÷ team games (each game counts twice)
     per100      per 100 possessions: sum ÷ possessions × 100 (Basketball-Reference
                 possession estimate per team, as the Stats section's team table)

   Percentages and ratings come from the aggregate made / attempted (never an
   average of player or team percentages) and don't change with the mode:
     FG% = FG / FGA, 3P% = 3P / 3PA, 2P% = (FG − 3P) / (FGA − 3PA), FT% = FT / FTA,
     eFG% = (FG + 0.5 × 3P) / FGA, TS% = PTS / (2 × (FGA + 0.44 × FTA)),
     3PA rate = 3PA / FGA, assisted = AST / FG (an assist is only credited on a made
     field goal), ORtg = DRtg = 100 × PTS / possessions league-wide, pace = possessions
     per 48 minutes (team minutes ÷ 5).
   Minutes per game (team minutes ÷ 5 ÷ team games) shows the league's game length
   that season (overtime included), so a season played with shorter quarters reads as
   such; per-game values are never rescaled to 48 minutes.
   Points in the paint and fast-break points: the engine's per-game extras, summed by
   HDLeagueStats in bucket.ex over the games that have them (coverage reported; older
   league games whose box scores were pruned before schema 40 have none).
   Mid-range frequency, isolation and post-up frequency: the engine's shot zones and play
   types are not kept for every game (play-by-play is rebuilt only for retained games),
   so they are reported unavailable, never estimated.

     HDLeagueTrends.STATS                      [ { id, label, title, kind: 'count'|'pct'|'rate'|'extra', fmt } ]
     HDLeagueTrends.UNAVAILABLE                [ { id, label, reason } ]
     HDLeagueTrends.seasons(save, type)        -> [ { seasonYear, label, games, teamGames, minutes, coverage, values: { mode: { statId: v|null } } } ]
     HDLeagueTrends.series(save, statId, mode, type) -> [ { seasonYear, label, value } ]
   Past seasons are memoised per dynasty (a completed season's buckets never change).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { LS: require('./league-stats.js'), CS: require('./career-stats.js') } : { LS: root.HDLeagueStats, CS: root.HDCareerStats };
  });
  if (node) module.exports = api;
  else root.HDLeagueTrends = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cachedDeps = null;
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }

  function S(id, label, title, kind, fmt) { return { id: id, label: label, title: title, kind: kind, fmt: fmt }; }
  var STATS = [
    S('pts', 'PTS', 'Points', 'count', 1), S('pace', 'Pace', 'Possessions per 48 minutes', 'rate', 1),
    S('ortg', 'ORtg', 'Offensive rating: points per 100 possessions', 'rate', 1), S('drtg', 'DRtg', 'Defensive rating: points allowed per 100 possessions', 'rate', 1),
    S('fg', 'FG', 'Field goals made', 'count', 1), S('fga', 'FGA', 'Field goal attempts', 'count', 1), S('fgp', 'FG%', 'Field goal percentage', 'pct', 1),
    S('tp', '3P', 'Three-pointers made', 'count', 1), S('tpa', '3PA', 'Three-point attempts', 'count', 1), S('tpp', '3P%', 'Three-point percentage', 'pct', 1),
    S('twa', '2PA', 'Two-point attempts', 'count', 1), S('twp', '2P%', 'Two-point percentage', 'pct', 1),
    S('fta', 'FTA', 'Free throw attempts', 'count', 1), S('ftp', 'FT%', 'Free throw percentage', 'pct', 1),
    S('ts', 'TS%', 'True shooting percentage', 'pct', 1), S('efg', 'eFG%', 'Effective field goal percentage', 'pct', 1),
    S('orb', 'ORB', 'Offensive rebounds', 'count', 1), S('drb', 'DRB', 'Defensive rebounds', 'count', 1), S('trb', 'TRB', 'Total rebounds', 'count', 1),
    S('ast', 'AST', 'Assists', 'count', 1), S('stl', 'STL', 'Steals', 'count', 1), S('blk', 'BLK', 'Blocks', 'count', 1),
    S('tov', 'TOV', 'Turnovers', 'count', 1), S('pf', 'PF', 'Personal fouls', 'count', 1),
    S('tpar', '3PA%', 'Share of field goal attempts from three', 'pct', 1), S('astp', 'AST%', 'Share of field goals assisted', 'pct', 1),
    S('paint', 'PITP', 'Points in the paint', 'extra', 1), S('fb', 'FBP', 'Fast-break points', 'extra', 1)
  ];
  var UNAVAILABLE = [
    { id: 'mid', label: 'Mid-range frequency', reason: 'Shot locations are kept only for games with retained play-by-play.' },
    { id: 'iso', label: 'Isolation frequency', reason: 'Play types are not recorded.' },
    { id: 'post', label: 'Post-up frequency', reason: 'Play types are not recorded.' }
  ];
  var MODES = ['perGame', 'totals', 'per100'];
  var MODE_LABELS = { perGame: 'Per Team Game', totals: 'League Totals', per100: 'Per 100 Possessions' };
  var COUNT = ['pts', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf'];

  function dv(a, b) { return b > 0 && isFinite(a) ? a / b : null; }
  function label(Y) { return Y + '–' + String((Y + 1) % 100).padStart(2, '0'); }

  // One season / competition summed over every team
  function summarize(save, Y, type) {
    var LS = deps().LS, CS = deps().CS, b = LS.bucket(save, Y, type, false);
    if (!b || !b.c || !b.c.teams) return null;
    var comp = LS.csType(type), sum = {}, poss = 0, mp = 0, teamGames = 0;
    COUNT.forEach(function (k) { sum[k] = 0; });
    Object.keys(b.c.teams).forEach(function (key) {
      var parts = key.split('|'); if (+parts[0] !== Y || parts[1] !== comp) return;
      var ts = b.c.teams[key];
      COUNT.forEach(function (k) { sum[k] += ts.team[k] || 0; });
      poss += CS.possessions(ts.team, ts.opp); mp += ts.mp || 0; teamGames += ts.g || 0;
    });
    if (!teamGames) return null;
    var games = Object.keys(b.c.games || {}).length, ex = b.ex || { games: 0, paint: 0, fastBreak: 0 };
    sum.trb = sum.orb + sum.drb; sum.twa = sum.fga - sum.tpa;
    var values = {};
    MODES.forEach(function (mode) {
      var den = mode === 'perGame' ? teamGames : mode === 'per100' ? poss / 100 : 1, v = {};
      COUNT.concat(['trb', 'twa']).forEach(function (k) { v[k] = dv(sum[k], den); });
      v.fgp = dv(sum.fg, sum.fga); v.tpp = dv(sum.tp, sum.tpa); v.twp = dv(sum.fg - sum.tp, sum.fga - sum.tpa); v.ftp = dv(sum.ft, sum.fta);
      v.efg = dv(sum.fg + 0.5 * sum.tp, sum.fga); v.ts = dv(sum.pts, 2 * (sum.fga + 0.44 * sum.fta));
      v.tpar = dv(sum.tpa, sum.fga); v.astp = dv(sum.ast, sum.fg);
      v.ortg = v.drtg = poss > 0 ? 100 * sum.pts / poss : null;
      v.pace = mp > 0 ? 48 * poss / (mp / 5) : null;
      // extras cover ex.games games (2 team games each); totals only when every game has them
      var exDen = mode === 'perGame' ? 2 * ex.games : mode === 'per100' ? (ex.games === games ? poss / 100 : 0) : (ex.games === games ? 1 : 0);
      v.paint = ex.games ? dv(ex.paint, exDen) : null; v.fb = ex.games ? dv(ex.fastBreak, exDen) : null;
      values[mode] = v;
    });
    return { seasonYear: Y, label: label(Y), games: games, teamGames: teamGames, minutes: dv(mp / 5, teamGames), possessions: poss,
      coverage: { extra: ex.games, games: games }, values: values };
  }

  var memo = { id: null, rows: {} };
  function seasons(save, type) {
    type = type || 'regular';
    var LS = deps().LS, cur = save.calendar && save.calendar.seasonYear;
    if (memo.id !== save.id) memo = { id: save.id, rows: {} };
    return LS.years(save).filter(function (Y) { return LS.bucket(save, Y, type, false); }).map(function (Y) {
      var k = Y + '|' + type;
      if (Y < cur && memo.rows[k] !== undefined) return memo.rows[k];          // a completed season never changes
      var r = summarize(save, Y, type);
      if (Y < cur) memo.rows[k] = r;
      return r;
    }).filter(Boolean).sort(function (a, b) { return a.seasonYear - b.seasonYear; });   // oldest first
  }
  function series(save, statId, mode, type) {
    return seasons(save, type).map(function (r) { return { seasonYear: r.seasonYear, label: r.label, value: r.values[mode || 'perGame'][statId] }; });
  }

  return { STATS: STATS, UNAVAILABLE: UNAVAILABLE, MODES: MODES, MODE_LABELS: MODE_LABELS, seasons: seasons, series: series, summarize: summarize };
});
