/* ==========================================================================
   HOOPS DYNASTY — pregame matchup analysis (scripts/team-matchup.js, HDTeamMatchup)
   Read-only analysis for the Team Comparisons section (scripts/team-matchup-ui.js):
   no DOM, no save writes, no random numbers. Every number comes from completed games
   (save.schedule + the box scores in save.gameLog), the standings service, injuries,
   energy, rotations and HDTeamCompare. Anything the game doesn't record shows "—".

   game(save, aId, bId, gameId?)  the game this matchup is about: the given scheduled game,
                    else the next unplayed meeting this season, else null
   header(save, g)  pregame header: away / home, date, tip-off, arena, competition, records
                    (overall, home / road, last 10, streak), conference and division rank,
                    games back, rest, the schedule's existing point spread (projected or
                    locked) and the playoff series. The game computes no win probability,
                    so none is shown.
   stats(save, aId, bId, f)       traditional and advanced team stats from completed games with
                    league ranks (1 = best for the stat's direction; style stats like pace and
                    3PA rate are ranked high → low and never called better or worse) and an
                    edge when the gap is at least 0.3 league SD. Filters f: season, window
                    (season | last5 | last10 | last20 | home | away), competition (regular |
                    postseason | combined). Sample sizes are returned with every result.
   form(save, teamId, opts)       the last 10 results, last 5 / 10 records, streak, average margin,
                    last-10 net rating vs the season's
   headToHead(save, aId, bId)     this season's meetings (played and to come), the season series,
                    every meeting the schedule still holds by competition, the last meeting, the
                    top individual lines in this season's meetings (box scores)
   leaders(save, teamId)          the current roster's per-game leaders with this team this season
   availability(save, teamId, g)  every rostered player: out (injury, estimate, return date) /
                    day-to-day / available, energy and its tier, projected minutes (game-ready
                    lineup of HDTeamCompare), projected starter; rest and back-to-back context
   ratingsVsResults(save, teamId, f)   team-rating ranks (HDTeamCompare) next to the matching result
                    ranks (e.g. Outside Scoring vs 3P%); a gap of a third of the league is called
                    out; under 10 games: too early
   analysis(save, aId, bId, g)    short written notes built only from the numbers above (edges,
                    pace contrast, form, rest, injuries, the series, the spread), each tagged with
                    the team it favours; projections, not predictions
   Per-game totals are cached by save and game id (a final score never changes); league tables
   are cached per save, date, filters and the completed games' count and scores.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    function g(n, f) { return node ? require('./' + f) : root[n]; }
    return {
      S: g('HDSchedule', 'schedule.js'), Sn: g('HDSeason', 'season.js'), Log: g('HDGameLog', 'game-log.js'), CS: g('HDCareerStats', 'career-stats.js'),
      LS: g('HDLeagueStats', 'league-stats.js'), St: g('HDStandings', 'standings.js'), Inj: g('HDInjuries', 'injuries.js'), Energy: g('HDEnergy', 'energy.js'),
      TC: g('HDTeamCompare', 'team-compare.js'), Identity: g('HDPlayerIdentity', 'player-identity.js'), Rot: g('HDRotations', 'rotations.js')
    };
  });
  if (node) module.exports = api;
  else root.HDTeamMatchup = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var WINDOWS = [
    { id: 'season', label: 'Season' }, { id: 'last5', label: 'Last 5', n: 5 }, { id: 'last10', label: 'Last 10', n: 10 },
    { id: 'last20', label: 'Last 20', n: 20 }, { id: 'home', label: 'Home' }, { id: 'away', label: 'Road' }
  ];
  var COMPETITIONS = [
    { id: 'regular', label: 'Regular Season', phases: ['regular'] },
    { id: 'postseason', label: 'Postseason', phases: ['play-in', 'playoffs', 'finals'] },
    { id: 'combined', label: 'Regular + Postseason', phases: ['regular', 'play-in', 'playoffs', 'finals'] }
  ];
  var CONFIG = { edgeSD: 0.3, minGames: 10, gapShare: 1 / 3, injuryOverall: 75, streak: 4 };

  function r1(v) { return v == null || !isFinite(v) ? null : Math.round(v * 10) / 10; }
  function dv(a, b) { return b > 0 && isFinite(a) ? a / b : null; }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function nameOf(p) { var I = deps().Identity; return I && I.fullName ? I.fullName(p) : ((p.firstName || '') + ' ' + (p.lastName || '')).trim(); }
  function byDate(a, b) { var Sn = deps().Sn; return Sn.compareDates(a.date, b.date) || String(a.time || '').localeCompare(String(b.time || '')); }
  function isOpen(g) { return g.status !== 'final' && g.status !== 'canceled'; }
  function competition(id) { return COMPETITIONS.filter(function (c) { return c.id === id; })[0] || COMPETITIONS[0]; }
  function windowOf(id) { return WINDOWS.filter(function (w) { return w.id === id; })[0] || WINDOWS[0]; }

  /* --- the game -------------------------------------------------------------------------------------- */

  /** The scheduled game this matchup is about (given, or the next unplayed meeting this season). */
  function game(save, aId, bId, gameId) {
    var S = deps().S;
    if (gameId) {
      var g = S.get(save, gameId);
      if (g && isOpen(g) && ((g.homeId === aId && g.awayId === bId) || (g.homeId === bId && g.awayId === aId))) return g;
    }
    return S.teamGames(save, save.calendar.seasonYear, aId).filter(function (x) {
      return isOpen(x) && x.status !== 'if-necessary' && (x.homeId === bId || x.awayId === bId);
    }).sort(byDate)[0] || null;
  }

  function standingRow(st, id) { return st && st.teams ? st.teams[id] || null : null; }
  function gamesBack(st, row) {
    if (!st || !row) return null;
    var conf = (st.conferences || []).filter(function (c) { return c.id === row.conference; })[0];
    var lead = conf && conf.order.length ? st.teams[conf.order[0]] : null;
    if (!lead) return null;
    return ((lead.w - row.w) + (row.l - lead.l)) / 2;
  }

  /** Pregame header for a scheduled game. */
  function header(save, g) {
    if (!g) return null;
    var d = deps(), S = d.S, Y = g.seasonYear, st = null;
    try { st = d.St.compute(save, Y); } catch (e) { st = null; }
    function side(tid) {
      var t = S.identity(save, Y, tid), rec = S.record(save, Y, tid, 'regular'), row = standingRow(st, tid);
      var c = S.context ? S.context(save, g, tid) : null;
      return {
        id: tid, fullName: t.fullName, abbreviation: t.abbreviation, logo: t.secondaryLogo || t.logo, colors: t.colors || {},
        record: { w: rec.w, l: rec.l }, home: row ? row.home : null, away: row ? row.away : null, last10: rec.last10, streak: rec.streak,
        confRank: row && !st.provisional ? row.confRank : null, divRank: row && !st.provisional ? row.divRank : null,
        gamesBack: st && !st.provisional ? gamesBack(st, row) : null,
        conference: row ? ((st.conferences || []).filter(function (x) { return x.id === row.conference; })[0] || {}).name || null : null,
        division: row ? ((st.divisions || []).filter(function (x) { return x.id === row.division; })[0] || {}).name || null : null,
        rest: c ? { days: c.restDays, backToBack: c.backToBack, road: c.consecutiveRoad, miles: c.travelMiles } : null
      };
    }
    var arenaTeam = teamOf(save, g.arenaId || g.homeId), fav = S.favoriteLine(save, g), s = S.season(save, Y);
    var proj = g.spread || S.projection(save, g);
    return {
      gameId: g.id, date: g.date, time: g.time, tz: g.tz || null, phase: g.phase, status: g.status,
      competition: S.roundName(g, s), neutral: !!g.neutral,
      arena: arenaTeam && arenaTeam.arena ? { name: arenaTeam.arena.name, capacity: arenaTeam.arena.capacity } : null,
      away: side(g.awayId), home: side(g.homeId),
      spread: { text: fav.text, favoriteId: fav.teamId, value: fav.value, locked: !!(g.spread && g.spread.lockedAt), homeCourt: proj.inputs ? proj.inputs.homeCourt : null },
      series: g.seriesId ? S.seriesSummary(save, g.seriesId, Y) : null, gameNumber: g.gameNumber || null,
      provisional: !st || !!st.provisional
    };
  }

  /* --- per-game team totals --------------------------------------------------------------------------- */

  var gameCache = {}, gameCacheSave = null;
  var KEYS = ['pts', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'sec'];
  var EXTRA = ['paint', 'fastBreak', 'second', 'bench'];
  /** -> { ids: [t0, t1], tot: [T0, T1] } from the stored box score, or null */
  function gameTotals(save, g) {
    if (gameCacheSave !== save.id) { gameCache = {}; gameCacheSave = save.id; }   // game ids repeat across dynasties
    var key = g.id + ':' + g.awayScore + '-' + g.homeScore;
    if (gameCache[key] !== undefined) return gameCache[key];
    var rec = deps().Log.get(save, g.id), out = null;
    if (rec) {
      var bx = deps().Log.box(rec);
      out = { ids: [bx[0].teamId, bx[1].teamId], tot: bx.map(function (side) {
        var o = {}; KEYS.forEach(function (k) { o[k] = side.totals[k] || 0; });
        EXTRA.forEach(function (k) { o[k] = typeof side.totals[k] === 'number' ? side.totals[k] : null; });
        return o;
      }), lines: bx.map(function (side) { return side.lines; }) };
    }
    gameCache[key] = out;
    return out;
  }

  /** A team's completed games in a competition (oldest first), each with its box totals (if kept). */
  function teamGames(save, Y, teamId, comp) {
    var phases = competition(comp).phases;
    return deps().S.teamGames(save, Y, teamId).filter(function (g) { return g.status === 'final' && phases.indexOf(g.phase) !== -1; }).sort(byDate);
  }
  function windowed(list, teamId, win) {
    var w = windowOf(win);
    if (w.id === 'home') return list.filter(function (g) { return g.homeId === teamId; });
    if (w.id === 'away') return list.filter(function (g) { return g.awayId === teamId; });
    return w.n ? list.slice(-w.n) : list;
  }

  function aggregate(save, list, teamId) {
    var T = {}, O = {}, n = 0, missing = 0, w = 0, poss = 0, ex = { n: 0 };
    KEYS.forEach(function (k) { T[k] = 0; O[k] = 0; });
    EXTRA.forEach(function (k) { T[k] = 0; O[k] = 0; });
    list.forEach(function (g) {
      var gt = gameTotals(save, g); if (!gt) { missing++; return; }
      var t = gt.ids[0] === teamId ? 0 : 1, a = gt.tot[t], b = gt.tot[1 - t];
      KEYS.forEach(function (k) { T[k] += a[k]; O[k] += b[k]; });
      if (a.paint != null) { ex.n++; EXTRA.forEach(function (k) { T[k] += a[k] || 0; O[k] += b[k] || 0; }); }
      poss += deps().CS.possessions(a, b);
      if (a.pts > b.pts) w++;
      n++;
    });
    return { T: T, O: O, g: n, w: w, l: n - w, poss: poss, missing: missing, extraGames: ex.n };
  }

  // [id, label, group, better (1 higher, -1 lower, 0 style), format, compute(A)]
  var STATS = [
    ['pts', 'Points', 'traditional', 1, 'n1', function (A) { return dv(A.T.pts, A.g); }],
    ['oppPts', 'Opponent points', 'traditional', -1, 'n1', function (A) { return dv(A.O.pts, A.g); }],
    ['margin', 'Point differential', 'traditional', 1, 's1', function (A) { return A.g ? (A.T.pts - A.O.pts) / A.g : null; }],
    ['fgPct', 'FG%', 'traditional', 1, 'pct', function (A) { return dv(A.T.fg, A.T.fga); }],
    ['tpPct', '3P%', 'traditional', 1, 'pct', function (A) { return dv(A.T.tp, A.T.tpa); }],
    ['ftPct', 'FT%', 'traditional', 1, 'pct', function (A) { return dv(A.T.ft, A.T.fta); }],
    ['tp', '3-pointers made', 'traditional', 1, 'n1', function (A) { return dv(A.T.tp, A.g); }],
    ['tpa', '3-point attempts', 'traditional', 0, 'n1', function (A) { return dv(A.T.tpa, A.g); }],
    ['fta', 'Free-throw attempts', 'traditional', 1, 'n1', function (A) { return dv(A.T.fta, A.g); }],
    ['reb', 'Rebounds', 'traditional', 1, 'n1', function (A) { return dv(A.T.orb + A.T.drb, A.g); }],
    ['orb', 'Offensive rebounds', 'traditional', 1, 'n1', function (A) { return dv(A.T.orb, A.g); }],
    ['ast', 'Assists', 'traditional', 1, 'n1', function (A) { return dv(A.T.ast, A.g); }],
    ['stl', 'Steals', 'traditional', 1, 'n1', function (A) { return dv(A.T.stl, A.g); }],
    ['blk', 'Blocks', 'traditional', 1, 'n1', function (A) { return dv(A.T.blk, A.g); }],
    ['tov', 'Turnovers', 'traditional', -1, 'n1', function (A) { return dv(A.T.tov, A.g); }],
    ['pf', 'Fouls', 'traditional', -1, 'n1', function (A) { return dv(A.T.pf, A.g); }],
    ['paint', 'Points in the paint', 'traditional', 1, 'n1', function (A) { return A.extraGames ? A.T.paint / A.extraGames : null; }],
    ['fastBreak', 'Fast-break points', 'traditional', 1, 'n1', function (A) { return A.extraGames ? A.T.fastBreak / A.extraGames : null; }],
    ['second', 'Second-chance points', 'traditional', 1, 'n1', function (A) { return A.extraGames ? A.T.second / A.extraGames : null; }],
    ['bench', 'Bench points', 'traditional', 0, 'n1', function (A) { return A.extraGames ? A.T.bench / A.extraGames : null; }],
    ['pace', 'Pace', 'advanced', 0, 'n1', function (A) { return A.T.sec > 0 ? 48 * A.poss / (A.T.sec / 300) : null; }],
    ['ortg', 'Offensive rating', 'advanced', 1, 'n1', function (A) { return A.poss > 0 ? 100 * A.T.pts / A.poss : null; }],
    ['drtg', 'Defensive rating', 'advanced', -1, 'n1', function (A) { return A.poss > 0 ? 100 * A.O.pts / A.poss : null; }],
    ['net', 'Net rating', 'advanced', 1, 's1', function (A) { return A.poss > 0 ? 100 * (A.T.pts - A.O.pts) / A.poss : null; }],
    ['efg', 'Effective FG%', 'advanced', 1, 'pct', function (A) { return dv(A.T.fg + 0.5 * A.T.tp, A.T.fga); }],
    ['ts', 'True shooting %', 'advanced', 1, 'pct', function (A) { return dv(A.T.pts, 2 * (A.T.fga + 0.44 * A.T.fta)); }],
    ['tovPct', 'Turnover %', 'advanced', -1, 'pct', function (A) { return dv(A.T.tov, A.T.fga + 0.44 * A.T.fta + A.T.tov); }],
    ['orbPct', 'Offensive rebound %', 'advanced', 1, 'pct', function (A) { return dv(A.T.orb, A.T.orb + A.O.drb); }],
    ['drbPct', 'Defensive rebound %', 'advanced', 1, 'pct', function (A) { return dv(A.T.drb, A.T.drb + A.O.orb); }],
    ['ftr', 'Free-throw rate', 'advanced', 1, 'n3', function (A) { return dv(A.T.fta, A.T.fga); }],
    ['tpar', '3PA rate', 'advanced', 0, 'n3', function (A) { return dv(A.T.tpa, A.T.fga); }],
    ['astRate', 'Assisted FG%', 'advanced', 0, 'pct', function (A) { return dv(A.T.ast, A.T.fg); }],
    ['oppEfg', 'Opponent eFG%', 'advanced', -1, 'pct', function (A) { return dv(A.O.fg + 0.5 * A.O.tp, A.O.fga); }],
    ['oppTovPct', 'Opponent turnover %', 'advanced', 1, 'pct', function (A) { return dv(A.O.tov, A.O.fga + 0.44 * A.O.fta + A.O.tov); }]
  ].map(function (x) { return { id: x[0], label: x[1], group: x[2], better: x[3], fmt: x[4], f: x[5] }; });

  function finalsCount(save, Y) { return deps().S.games(save, Y).filter(function (g) { return g.status === 'final'; }).length; }
  /** Completed games and their combined score: a reloaded save with other results changes it. */
  function finalsSig(save, Y) { var n = 0, p = 0; deps().S.games(save, Y).forEach(function (g) { if (g.status === 'final') { n++; p += (g.homeScore || 0) * 3 + (g.awayScore || 0); } }); return n + ':' + p; }
  var tableCache = { key: null, value: null };
  /** Every team's stats under one filter -> { values{stat: {teamId: v}}, samples{teamId}, mean, sd, ranks } (cached). */
  function leagueTable(save, f) {
    var Y = f.season, key = [save.id, save.calendar.currentDate, Y, f.window, f.competition, finalsSig(save, Y), (save.teams || []).length].join('|');
    if (tableCache.key === key) return tableCache.value;
    var ids = (save.teams || []).map(function (t) { return t.id; }), agg = {}, values = {}, dist = {};
    ids.forEach(function (id) { agg[id] = aggregate(save, windowed(teamGames(save, Y, id, f.competition), id, f.window), id); });
    STATS.forEach(function (s) {
      var v = {}; ids.forEach(function (id) { var x = agg[id].g ? s.f(agg[id]) : null; v[id] = x == null || !isFinite(x) ? null : x; });
      values[s.id] = v;
      var list = ids.map(function (id) { return v[id]; }).filter(function (x) { return x != null; });
      var m = list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : null;
      var sd = list.length ? Math.sqrt(list.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / list.length) : null;
      var ranks = {};
      ids.forEach(function (id) {
        if (v[id] == null) { ranks[id] = null; return; }
        var dir = s.better === -1 ? -1 : 1;      // style stats: ranked high → low, no judgement
        ranks[id] = 1 + list.filter(function (x) { return dir > 0 ? x > v[id] + 1e-9 : x < v[id] - 1e-9; }).length;
      });
      dist[s.id] = { mean: m, sd: sd, ranks: ranks, n: list.length };
    });
    var value = { agg: agg, values: values, dist: dist, teams: ids.length };
    tableCache = { key: key, value: value };
    return value;
  }

  function filters(save, f) {
    f = f || {};
    return { season: f.season || save.calendar.seasonYear, window: windowOf(f.window).id, competition: competition(f.competition).id };
  }

  /** Seasons that have completed games in the schedule (newest first). */
  function seasons(save) { return deps().S.seasons(save).filter(function (y) { return finalsCount(save, y) > 0; }); }

  /** Side-by-side team stats with league ranks and edges. */
  function stats(save, aId, bId, f) {
    f = filters(save, f);
    var L = leagueTable(save, f), A = L.agg[aId], B = L.agg[bId];
    if (!A || !B) return null;
    var rows = STATS.map(function (s) {
      var d = L.dist[s.id], a = L.values[s.id][aId], b = L.values[s.id][bId], edge = null;
      if (s.better && a != null && b != null && d.sd > 1e-9 && Math.abs(a - b) >= CONFIG.edgeSD * d.sd) edge = (s.better > 0 ? a > b : a < b) ? 'a' : 'b';
      return { id: s.id, label: s.label, group: s.group, better: s.better, fmt: s.fmt, a: a, b: b, league: d.mean, rankA: d.ranks[aId], rankB: d.ranks[bId], edge: edge };
    });
    return { filters: f, teams: L.teams, rows: rows,
      sample: { a: { g: A.g, w: A.w, l: A.l, missing: A.missing }, b: { g: B.g, w: B.w, l: B.l, missing: B.missing } } };
  }

  /* --- form, head-to-head, leaders ------------------------------------------------------------------- */

  function resultOf(g, teamId) {
    var home = g.homeId === teamId, us = home ? g.homeScore : g.awayScore, them = home ? g.awayScore : g.homeScore;
    return { gameId: g.id, date: g.date, phase: g.phase, home: home, opponentId: home ? g.awayId : g.homeId, us: us, them: them, win: us > them, margin: us - them, ot: g.ot || 0 };
  }

  /** Recent form: last 10 results this season (regular + postseason), records, streak, margins, net rating. */
  function form(save, teamId, opts) {
    opts = opts || {};
    var Y = opts.season || save.calendar.seasonYear;
    var list = teamGames(save, Y, teamId, 'combined'), res = list.map(function (g) { return resultOf(g, teamId); });
    if (!res.length) return { games: 0, results: [], last5: null, last10: null, streak: null, margin10: null, net10: null, netSeason: null };
    function rec(n) { var x = res.slice(-n); return { w: x.filter(function (r) { return r.win; }).length, l: x.filter(function (r) { return !r.win; }).length, g: x.length }; }
    var streak = { type: res[res.length - 1].win ? 'W' : 'L', count: 0 };
    for (var i = res.length - 1; i >= 0 && (res[i].win ? 'W' : 'L') === streak.type; i--) streak.count++;
    var last = res.slice(-10), m10 = last.reduce(function (a, r) { return a + r.margin; }, 0) / last.length;
    function net(games) { var A = aggregate(save, games, teamId); return A.poss > 0 ? 100 * (A.T.pts - A.O.pts) / A.poss : null; }
    return { games: res.length, results: last.slice().reverse(), last5: rec(5), last10: rec(10), streak: streak, margin10: r1(m10),
      net10: r1(net(list.slice(-10))), netSeason: r1(net(list)) };
  }

  /** Every meeting the schedule holds, this season's in detail. */
  function headToHead(save, aId, bId) {
    var d = deps(), S = d.S, Y = save.calendar.seasonYear, all = [];
    S.seasons(save).forEach(function (y) {
      S.games(save, y).forEach(function (g) { if ((g.homeId === aId && g.awayId === bId) || (g.homeId === bId && g.awayId === aId)) all.push(g); });
    });
    all.sort(byDate);
    var finals = all.filter(function (g) { return g.status === 'final'; });
    function tally(list) { var w = 0, l = 0, m = 0; list.forEach(function (g) { var r = resultOf(g, aId); if (r.win) w++; else l++; m += r.margin; }); return { w: w, l: l, g: list.length, margin: list.length ? r1(m / list.length) : null }; }
    var season = all.filter(function (g) { return g.seasonYear === Y && g.status !== 'canceled'; });
    var seasonFinal = season.filter(function (g) { return g.status === 'final'; });
    // top individual lines in this season's meetings (game score: PTS + 0.4 FG − 0.7 FGA − 0.4 (FTA − FT) + 0.7 ORB + 0.3 DRB + STL + 0.7 AST + 0.7 BLK − 0.4 PF − TOV)
    var top = [];
    seasonFinal.forEach(function (g) {
      var gt = gameTotals(save, g); if (!gt) return;
      gt.lines.forEach(function (side, t) {
        side.forEach(function (l) {
          if (!l.played) return;
          var gs = l.pts + 0.4 * l.fg - 0.7 * l.fga - 0.4 * (l.fta - l.ft) + 0.7 * l.orb + 0.3 * l.drb + l.stl + 0.7 * l.ast + 0.7 * l.blk - 0.4 * l.pf - l.tov;
          top.push({ gameId: g.id, date: g.date, teamId: gt.ids[t], playerId: l.playerId, name: l.name, pts: l.pts, reb: l.reb, ast: l.ast, gameScore: r1(gs) });
        });
      });
    });
    top.sort(function (x, y) { return y.gameScore - x.gameScore; });
    var regular = finals.filter(function (g) { return g.phase === 'regular'; }), post = finals.filter(function (g) { return ['play-in', 'playoffs', 'finals'].indexOf(g.phase) !== -1; });
    var firstYear = S.seasons(save).slice(-1)[0];
    return {
      season: { meetings: season.map(function (g) { return g.status === 'final' ? resultOf(g, aId) : { gameId: g.id, date: g.date, phase: g.phase, home: g.homeId === aId, upcoming: true, status: g.status }; }), record: tally(seasonFinal) },
      allTime: { regular: tally(regular), postseason: tally(post), since: firstYear || null },
      last: finals.length ? Object.assign(resultOf(finals[finals.length - 1], aId), { seasonYear: finals[finals.length - 1].seasonYear }) : null,
      top: top.slice(0, 5)
    };
  }

  var LEADER_STATS = [['pts', 'Points'], ['trb', 'Rebounds'], ['ast', 'Assists'], ['stl', 'Steals'], ['blk', 'Blocks']];
  /** Per-game leaders among the current roster, with this team this season (regular season, then the postseason if that's all there is). */
  function leaders(save, teamId, opts) {
    var d = deps(), Y = (opts && opts.season) || save.calendar.seasonYear, roster = (save.players || []).filter(function (p) { return p.teamId === teamId; });
    var b = d.LS.bucket(save, Y, 'regular', false), type = 'regular';
    if ((!b || !Object.keys(b.c.players).length) && d.LS.bucket(save, Y, 'playoffs', false)) { b = d.LS.bucket(save, Y, 'playoffs', false); type = 'playoffs'; }
    if (!b) return { type: type, rows: [], minGames: 0 };
    var lines = roster.map(function (p) {
      var ss = (b.c.players[p.id] || []).filter(function (s) { return s.seasonYear === Y && s.teamId === teamId && s.g > 0; });
      if (!ss.length) return null;
      var L = d.CS.line(b.c, ss);
      return { id: p.id, name: nameOf(p), position: p.position, g: L.totals.g, mpg: L.perGame.mp, pg: L.perGame };
    }).filter(Boolean);
    var maxG = lines.reduce(function (m, x) { return Math.max(m, x.g); }, 0), minG = Math.max(1, Math.floor(maxG * 0.3));
    var pool = lines.filter(function (x) { return x.g >= minG; });
    return { type: type, minGames: minG, rows: LEADER_STATS.map(function (s) {
      var best = pool.slice().sort(function (x, y) { return (y.pg[s[0]] || 0) - (x.pg[s[0]] || 0); })[0];
      return { stat: s[0], label: s[1], player: best ? { id: best.id, name: best.name, position: best.position, value: r1(best.pg[s[0]]), g: best.g } : null };
    }) };
  }

  /* --- availability ---------------------------------------------------------------------------------- */

  function availability(save, teamId, g) {
    var d = deps(), date = g ? g.date : save.calendar.currentDate;
    if (d.Sn.compareDates(date, save.calendar.currentDate) < 0) date = save.calendar.currentDate;
    var lu = d.TC.lineup(save, teamId, 'ready'), starters = {};
    d.TC.POSITIONS.forEach(function (k) { if (lu.starters[k]) starters[lu.starters[k]] = k; });
    var roster = (save.players || []).filter(function (p) { return p.teamId === teamId; });
    var rows = roster.map(function (p) {
      var inj = d.Inj.status(save, p, date), e = d.Energy.energyOf(p);
      return {
        id: p.id, name: nameOf(p), position: p.position, overall: p.overall,
        status: !inj ? 'available' : inj.dayToDay ? 'day-to-day' : 'out',
        injury: inj ? { text: inj.text, label: inj.label, returnDate: inj.returnDate, seasonEnding: inj.seasonEnding } : null,
        energy: Math.round(e), tier: d.Energy.tier(e).label,
        minutes: lu.minutes[p.id] != null ? Math.round(lu.minutes[p.id]) : 0, starter: starters[p.id] || null
      };
    }).sort(function (a, b) { return (b.minutes - a.minutes) || (b.overall - a.overall); });
    var ctx = g && d.S.context ? d.S.context(save, g, teamId) : null;
    var rotation = rows.filter(function (r) { return r.minutes > 0; });
    return {
      date: date, rows: rows, out: rows.filter(function (r) { return r.status !== 'available'; }),
      energy: rotation.length ? Math.round(rotation.reduce(function (s, r) { return s + r.energy * r.minutes; }, 0) / rotation.reduce(function (s, r) { return s + r.minutes; }, 0)) : null,
      rest: ctx ? { days: ctx.restDays, backToBack: ctx.backToBack, road: ctx.consecutiveRoad, miles: ctx.travelMiles } : null,
      projectedFrom: g && d.Sn.compareDates(g.date, save.calendar.currentDate) > 0 ? 'today' : 'gameday'
    };
  }

  /* --- ratings vs results ---------------------------------------------------------------------------- */

  // a team-rating category (HDTeamCompare, rotation scope) next to the result it should drive
  var PAIRS = [
    ['outside', 'Outside Scoring', 'tpPct', '3P%'],
    ['inside', 'Inside Scoring', 'paint', 'Points in the paint'],
    ['playmaking', 'Playmaking', 'tovPct', 'Turnover %'],
    ['defense', 'Defense', 'drtg', 'Defensive rating'],
    ['rebounding', 'Rebounding', 'drbPct', 'Defensive rebound %'],
    ['overall', 'Team overall', 'net', 'Net rating']
  ];
  function ratingsVsResults(save, teamId, f) {
    f = filters(save, f);
    var d = deps(), L = leagueTable(save, f), A = L.agg[teamId];
    if (!A) return null;
    if (A.g < CONFIG.minGames) return { early: true, games: A.g, rows: [] };
    var T = d.TC.league(save, 'rotation', 'baseline'), N = L.teams, gap = Math.max(3, Math.round(N * CONFIG.gapShare));
    var ovr = {}; Object.keys(T.profiles).forEach(function (id) { ovr[id] = T.profiles[id].construction.teamOverall; });
    function ovrRank(id) { var v = ovr[id]; return 1 + Object.keys(ovr).filter(function (k) { return ovr[k] > v; }).length; }
    return { early: false, games: A.g, teams: N, rows: PAIRS.map(function (p) {
      var rr = p[0] === 'overall' ? ovrRank(teamId) : T.dist.categories[p[0]].ranks[teamId], sr = L.dist[p[2]].ranks[teamId];
      var verdict = rr == null || sr == null ? null : sr <= rr - gap ? 'over' : sr >= rr + gap ? 'under' : 'expected';
      return { id: p[0], rating: p[1], ratingRank: rr, stat: p[3], statId: p[2], statRank: sr, value: L.values[p[2]][teamId], verdict: verdict };
    }) };
  }

  /* --- written analysis ------------------------------------------------------------------------------ */

  function ord(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function analysis(save, aId, bId, g) {
    var d = deps(), out = [], names = {}, N = (save.teams || []).length;
    [aId, bId].forEach(function (id) { var t = teamOf(save, id); names[id] = t ? t.fullName : id; });
    var other = function (id) { return id === aId ? bId : aId; };
    // 1. offence vs defence, from completed games
    var st = stats(save, aId, bId, {});
    function row(id) { return st ? st.rows.filter(function (r) { return r.id === id; })[0] : null; }
    if (st && st.sample.a.g >= 5 && st.sample.b.g >= 5) {
      [[aId, 'rankA', 'rankB'], [bId, 'rankB', 'rankA']].forEach(function (x) {
        var o = row('ortg'), dd = row('drtg');
        if (o[x[1]] != null && dd[x[2]] != null && o[x[1]] <= Math.ceil(N / 3) && dd[x[2]] > N - Math.ceil(N / 3))
          out.push({ kind: 'offense', teamId: x[0], text: names[x[0]] + '’s offense (' + ord(o[x[1]]) + ' in offensive rating) meets a defense ranked ' + ord(dd[x[2]]) + '.' });
      });
      var pace = row('pace');
      if (pace.rankA != null && pace.rankB != null && Math.abs(pace.rankA - pace.rankB) >= Math.ceil(N / 2)) {
        var fast = pace.rankA < pace.rankB ? aId : bId;
        out.push({ kind: 'pace', teamId: null, text: 'Contrast in tempo: ' + names[fast] + ' play at the league’s ' + ord(Math.min(pace.rankA, pace.rankB)) + '-fastest pace, ' + names[other(fast)] + ' the ' + ord(Math.max(pace.rankA, pace.rankB)) + '.' });
      }
      var tp = row('tpPct');
      if (tp.edge) { var sh = tp.edge === 'a' ? aId : bId; out.push({ kind: 'shooting', teamId: sh, text: names[sh] + ' shoot it better from three (' + ord(tp.edge === 'a' ? tp.rankA : tp.rankB) + ' in 3P%).' }); }
      var rb = row('drbPct');
      if (rb.edge) { var rr = rb.edge === 'a' ? aId : bId; out.push({ kind: 'glass', teamId: rr, text: names[rr] + ' finish defensive possessions better (' + ord(rb.edge === 'a' ? rb.rankA : rb.rankB) + ' in defensive rebound %).' }); }
    }
    // 2. team ratings: the strongest edges of HDTeamCompare
    var cmp = d.TC.compare(save, aId, bId, { scope: 'rotation', mode: 'ready' });
    var EDGE = { inside: 'scoring inside against the other side’s rim protection', outside: 'outside shooting against the other side’s perimeter defense',
      glass: 'the offensive glass', ball: 'taking care of the ball against the other side’s pressure', size: 'size' };
    if (cmp) cmp.advantages.slice(0, 2).forEach(function (x) { out.push({ kind: 'ratings', teamId: x.teamId, text: 'On paper (player ratings), ' + names[x.teamId] + ' have the edge in ' + (EDGE[x.id] || x.label.toLowerCase()) + '.' }); });
    // 3. form
    [aId, bId].forEach(function (id) {
      var f = form(save, id);
      if (f.streak && f.streak.count >= CONFIG.streak) out.push({ kind: 'form', teamId: f.streak.type === 'W' ? id : other(id), text: names[id] + (f.streak.type === 'W' ? ' have won ' : ' have lost ') + f.streak.count + ' straight.' });
      else if (f.last10 && f.last10.g === 10 && (f.last10.w >= 8 || f.last10.w <= 2)) out.push({ kind: 'form', teamId: f.last10.w >= 8 ? id : other(id), text: names[id] + ' are ' + f.last10.w + '–' + f.last10.l + ' in their last 10.' });
    });
    // 4. rest and injuries
    if (g && d.S.context) [aId, bId].forEach(function (id) {
      var c = d.S.context(save, g, id);
      if (c && c.backToBack === 'second') out.push({ kind: 'rest', teamId: other(id), text: names[id] + ' are on the second night of a back-to-back.' });
    });
    [aId, bId].forEach(function (id) {
      var av = availability(save, id, g);
      var hurt = av.out.filter(function (r) { return r.status === 'out'; }).sort(function (a, b) { return b.overall - a.overall; }).filter(function (r) { return r.overall >= CONFIG.injuryOverall; });
      if (hurt.length) out.push({ kind: 'injury', teamId: other(id), text: names[id] + ' will be without ' + hurt.slice(0, 2).map(function (r) { return r.name + ' (' + r.overall + ')'; }).join(' and ') + (hurt.length > 2 ? ' and ' + (hurt.length - 2) + ' more' : '') + '.' });
    });
    // 5. the series and the spread
    var h = headToHead(save, aId, bId);
    if (h.season.record.g >= 1 && h.season.record.w !== h.season.record.l) {
      var lead = h.season.record.w > h.season.record.l ? aId : bId, hi = Math.max(h.season.record.w, h.season.record.l), lo = Math.min(h.season.record.w, h.season.record.l);
      out.push({ kind: 'series', teamId: lead, text: names[lead] + ' lead the season series ' + hi + '–' + lo + '.' });
    }
    if (g) {
      var fav = d.S.favoriteLine(save, g);
      out.push({ kind: 'spread', teamId: fav.teamId, text: fav.teamId ? names[fav.teamId] + ' are favoured (' + (g.spread && g.spread.lockedAt ? 'line ' : 'projected spread ') + fav.text + ').' : 'The projected spread is a pick’em.' });
    }
    return out;
  }

  return {
    WINDOWS: WINDOWS, COMPETITIONS: COMPETITIONS, CONFIG: CONFIG, STATS: STATS,
    game: game, header: header, stats: stats, seasons: seasons, form: form, headToHead: headToHead, leaders: leaders,
    availability: availability, ratingsVsResults: ratingsVsResults, analysis: analysis, filters: filters
  };
});
