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
                    Shot defense (group 'defense', engine version 23+): wide-open / open attempts
                    allowed, contested / heavily contested forced, the open-look share, open 3PA and
                    uncontested inside attempts allowed, opponent FG% by contest level (a style stat),
                    per game over the games that have contest levels (extra.sq in the game records;
                    sample.*.sqGames); "—" without any
                    Defensive tracking (group 'tracking', engine version 24+): deflections, contests, forced
                    turnovers (steals + charges), charges drawn, help rotations and closeouts (style stats),
                    breakdowns, per game over the games that have it (extra.dt; sample.*.dtGames)
   form(save, teamId, opts)       the last 10 results, last 5 / 10 records, streak, points for and
                    against and average margin over the last 10, last-10 net rating vs the season's
   headToHead(save, aId, bId)     this season's meetings (played and to come), the season series and
                    the top individual lines in its meetings (box scores); all-time from the
                    head-to-head records (HDHeadToHead, the one calculation every screen shares):
                    regular season, playoffs and play-in records with margins, playoff series won /
                    lost, the current head-to-head streak, the last meeting, the last five and every
                    completed meeting on record (history, newest first)
   leaders(save, teamId, opts)    the current roster's leaders with this team this season, top three
                    per LEADER_STATS category (points … minutes, PER, TS%, WS/48, BPM), each flagged
                    out / day-to-day on game day (opts.date)
   teamStats(save, Y, teamId, comp)   one team's key stats from its completed games, no league table
                    (the pregame snapshots' numbers, scripts/matchup-snapshots.js)
   availability(save, teamId, g)  every rostered player: out (injury, estimate, return date) /
                    day-to-day / available, energy and its tier, projected minutes (game-ready
                    lineup of HDTeamCompare), projected starter; rest and back-to-back context
   ratingsVsResults(save, teamId, f)   team-rating ranks (HDTeamCompare) next to the matching result
                    ranks (e.g. Outside Scoring vs 3P%); a gap of a third of the league is called
                    out; under 10 games: too early
   analysis(save, aId, bId, g)    short written notes built only from the numbers above (offense vs
                    defense, pace contrast, 3P% / DRB% edges, turnovers forced vs ball security,
                    rating edges "on paper", ratings and results that disagree, bench, projected
                    starting matchups, form, rest vs rest, a missing starter with what the team
                    loses against the replacement, other 75+ players out, the series, the spread),
                    each tagged with the team it favours (or none); no predictions
   GLOSSARY / define(id)          what each stat means and how it's computed (the stats table, the
                    leaders, ratings vs results, the pregame snapshot and the availability
                    columns), for the tooltips; null for an unknown id
   sortStats(rows, sort)          a stats table's rows in the order picked: sort = { key, dir } with
                    key order (the table's own order) | label (A–Z) | rankA | rankB (1st first)
                    | edge (Team A's edges, then even, then Team B's; style stats last) and dir
                    1 / -1 (-1 reverses); rows without a value stay last either way
   sortAvailability(rows, sort)   availability rows: key minutes (the model's order: projected
                    minutes, then overall) | name | status (available, day-to-day, out) |
                    energy | starter (PG … C, then the rest)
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
      TC: g('HDTeamCompare', 'team-compare.js'), Identity: g('HDPlayerIdentity', 'player-identity.js'), Rot: g('HDRotations', 'rotations.js'),
      H: g('HDHeadToHead', 'head-to-head.js'), SQ: g('HDShotQuality', 'shot-quality.js'), DF: g('HDDefense', 'defense-actions.js')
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
  function maternity() { return typeof module === 'object' && module.exports ? require('./maternity.js') : (typeof self !== 'undefined' ? self.HDMaternity : null); }
  function leaveStatus(save, p, date) { var M = save.maternity ? maternity() : null; return M ? M.status(save, p, date) : null; }
  function onLeave(save, p, date) { var s = leaveStatus(save, p, date); return !!(s && s.out); }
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

  var gameCache = {}, gameCacheSave = null, gameCacheSize = 0;
  var KEYS = ['pts', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'sec'];
  var EXTRA = ['paint', 'fastBreak', 'second', 'bench'];
  /** -> { ids: [t0, t1], tot: [T0, T1] } from the stored box score, or null */
  function gameTotals(save, g) {
    if (gameCacheSave !== save.id || gameCacheSize > 6000) { gameCache = {}; gameCacheSave = save.id; gameCacheSize = 0; }   // game ids repeat across dynasties; bounded
    var key = g.id + ':' + g.awayScore + '-' + g.homeScore;
    if (gameCache[key] !== undefined) return gameCache[key];
    var rec = deps().Log.get(save, g.id), out = null;
    if (rec) {
      var bx = deps().Log.box(rec);
      out = { ids: [bx[0].teamId, bx[1].teamId], tot: bx.map(function (side) {
        var o = {}; KEYS.forEach(function (k) { o[k] = side.totals[k] || 0; });
        EXTRA.forEach(function (k) { o[k] = typeof side.totals[k] === 'number' ? side.totals[k] : null; });
        o.sq = Array.isArray(side.totals.sqAllowed) ? side.totals.sqAllowed : null;   // shot defense (engine version 23+)
        o.dt = Array.isArray(side.totals.dt) ? side.totals.dt : null;                  // defensive tracking (engine version 24+)
        return o;
      }) };
    }
    gameCache[key] = out; gameCacheSize++;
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
    var T = {}, O = {}, n = 0, missing = 0, w = 0, poss = 0, ex = { n: 0 }, SQ = deps().SQ, sq = SQ ? SQ.blankTally() : null, sqG = 0, sqPoss = 0, dt = null, dtG = 0;
    KEYS.forEach(function (k) { T[k] = 0; O[k] = 0; });
    EXTRA.forEach(function (k) { T[k] = 0; O[k] = 0; });
    list.forEach(function (g) {
      var gt = gameTotals(save, g); if (!gt) { missing++; return; }
      var t = gt.ids[0] === teamId ? 0 : 1, a = gt.tot[t], b = gt.tot[1 - t];
      KEYS.forEach(function (k) { T[k] += a[k]; O[k] += b[k]; });
      if (a.paint != null) { ex.n++; EXTRA.forEach(function (k) { T[k] += a[k] || 0; O[k] += b[k] || 0; }); }
      poss += deps().CS.possessions(a, b);
      if (sq && a.sq) { SQ.addTally(sq, a.sq); sqG++; sqPoss += deps().CS.possessions(b, a); }
      if (a.dt) { if (!dt) dt = a.dt.map(function () { return 0; }); a.dt.forEach(function (x, j) { dt[j] += x || 0; }); dtG++; }
      if (a.pts > b.pts) w++;
      n++;
    });
    return { T: T, O: O, g: n, w: w, l: n - w, poss: poss, missing: missing, extraGames: ex.n,
      sqGames: sqG, sq: sqG ? SQ.summary(sq) : null, dtGames: dtG, dt: dtG && deps().DF ? deps().DF.toObject(dt) : null };
  }
  // defensive tracking per tracked game (engine version 24+); null when no game in the view has it
  function dtPer(A, f) { return A.dt && A.dtGames ? f(A.dt) / A.dtGames : null; }
  // shot defense per tracked game (engine version 23+); null when no game in the view has contest levels
  function sqPer(A, f) { return A.sq && A.sqGames ? f(A.sq) / A.sqGames : null; }
  function sqPct(A, made, att) { return A.sq ? dv(made(A.sq), att(A.sq)) : null;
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
    ['oppTovPct', 'Opponent turnover %', 'advanced', 1, 'pct', function (A) { return dv(A.O.tov, A.O.fga + 0.44 * A.O.fta + A.O.tov); }],
    // shot defense: how open the opponent's attempts were (engine version 23+). FG% by level is a style stat: at a
    // given level the defense doesn't change the make chance, only how often each level happens.
    ['sqWo', 'Wide-open attempts allowed', 'defense', -1, 'n1', function (A) { return sqPer(A, function (S) { return S.att[0]; }); }],
    ['sqOp', 'Open attempts allowed', 'defense', -1, 'n1', function (A) { return sqPer(A, function (S) { return S.att[1]; }); }],
    ['sqCt', 'Contested attempts forced', 'defense', 1, 'n1', function (A) { return sqPer(A, function (S) { return S.att[2]; }); }],
    ['sqHc', 'Heavily contested attempts forced', 'defense', 1, 'n1', function (A) { return sqPer(A, function (S) { return S.att[3]; }); }],
    ['sqOpenPct', 'Open-look share allowed', 'defense', -1, 'pct', function (A) { return sqPct(A, function (S) { return S.att[0] + S.att[1]; }, function (S) { return S.fga; }); }],
    ['sqOpen3', 'Open 3PA allowed', 'defense', -1, 'n1', function (A) { return sqPer(A, function (S) { return S.open3; }); }],
    ['sqUncIn', 'Uncontested inside attempts allowed', 'defense', -1, 'n1', function (A) { return sqPer(A, function (S) { return S.uncInside; }); }],
    ['sqFgWo', 'Opponent FG%, wide open', 'defense', 0, 'pct', function (A) { return sqPct(A, function (S) { return S.made[0]; }, function (S) { return S.att[0]; }); }],
    ['sqFgOp', 'Opponent FG%, open', 'defense', 0, 'pct', function (A) { return sqPct(A, function (S) { return S.made[1]; }, function (S) { return S.att[1]; }); }],
    ['sqFgCt', 'Opponent FG%, contested', 'defense', 0, 'pct', function (A) { return sqPct(A, function (S) { return S.made[2]; }, function (S) { return S.att[2]; }); }],
    ['sqFgHc', 'Opponent FG%, heavily contested', 'defense', 0, 'pct', function (A) { return sqPct(A, function (S) { return S.made[3]; }, function (S) { return S.att[3]; }); }],
    // defensive tracking (engine version 24+): what the defenders did. Help rotations and closeouts follow the scheme
    // (Aggressive Help helps more, Stay Home less) as much as the defenders: style stats.
    ['dtDefl', 'Deflections', 'tracking', 1, 'n1', function (A) { return dtPer(A, function (c) { return c.defl; }); }],
    ['dtCon', 'Contests', 'tracking', 1, 'n1', function (A) { return dtPer(A, function (c) { return c.con; }); }],
    ['dtFto', 'Forced turnovers (steals + charges)', 'tracking', 1, 'n1', function (A) { return dtPer(A, function (c) { return c.stl + c.chg; }); }],
    ['dtChg', 'Charges drawn', 'tracking', 1, 'n1', function (A) { return dtPer(A, function (c) { return c.chg; }); }],
    ['dtHelp', 'Help rotations', 'tracking', 0, 'n1', function (A) { return dtPer(A, function (c) { return c.help; }); }],
    ['dtClo', 'Closeouts after help', 'tracking', 0, 'n1', function (A) { return dtPer(A, function (c) { return c.clo; }); }],
    ['dtBrk', 'Defensive breakdowns', 'tracking', -1, 'n1', function (A) { return dtPer(A, function (c) { return c.brk; }); }]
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
      sample: { a: { g: A.g, w: A.w, l: A.l, missing: A.missing, sqGames: A.sqGames, dtGames: A.dtGames }, b: { g: B.g, w: B.w, l: B.l, missing: B.missing, sqGames: B.sqGames, dtGames: B.dtGames } } };
  }

  var SNAP_STATS = ['pts', 'oppPts', 'ortg', 'drtg', 'net', 'pace', 'efg', 'tpPct', 'tovPct', 'drbPct'];
  /** One team's key stats from its completed games (no league table): the pregame snapshot's numbers. */
  function teamStats(save, Y, teamId, comp) {
    var A = aggregate(save, teamGames(save, Y, teamId, comp), teamId), out = { g: A.g, w: A.w, l: A.l };
    SNAP_STATS.forEach(function (id) {
      var s = STATS.filter(function (x) { return x.id === id; })[0], v = A.g ? s.f(A) : null;
      out[id] = v == null || !isFinite(v) ? null : s.fmt === 'pct' ? Math.round(v * 1000) / 1000 : r1(v);
    });
    return out;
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
    if (!res.length) return { games: 0, results: [], last5: null, last10: null, streak: null, margin10: null, pts10: null, opp10: null, net10: null, netSeason: null };
    function rec(n) { var x = res.slice(-n); return { w: x.filter(function (r) { return r.win; }).length, l: x.filter(function (r) { return !r.win; }).length, g: x.length }; }
    var streak = { type: res[res.length - 1].win ? 'W' : 'L', count: 0 };
    for (var i = res.length - 1; i >= 0 && (res[i].win ? 'W' : 'L') === streak.type; i--) streak.count++;
    var last = res.slice(-10), m10 = last.reduce(function (a, r) { return a + r.margin; }, 0) / last.length;
    var p10 = last.reduce(function (a, r) { return a + r.us; }, 0) / last.length, o10 = last.reduce(function (a, r) { return a + r.them; }, 0) / last.length;
    function net(games) { var A = aggregate(save, games, teamId); return A.poss > 0 ? 100 * (A.T.pts - A.O.pts) / A.poss : null; }
    return { games: res.length, results: last.slice().reverse(), last5: rec(5), last10: rec(10), streak: streak, margin10: r1(m10), pts10: r1(p10), opp10: r1(o10),
      net10: r1(net(list.slice(-10))), netSeason: r1(net(list)) };
  }

  /** This season's meetings in detail (played and to come); everything all-time from HDHeadToHead. */
  function headToHead(save, aId, bId) {
    var d = deps(), S = d.S, H = d.H, Y = save.calendar.seasonYear;
    var season = S.games(save, Y).filter(function (g) { return ((g.homeId === aId && g.awayId === bId) || (g.homeId === bId && g.awayId === aId)) && g.status !== 'canceled'; });
    season.sort(byDate);
    var seasonFinal = season.filter(function (g) { return g.status === 'final'; });
    function tally(list) { var w = 0, l = 0, m = 0; list.forEach(function (g) { var r = resultOf(g, aId); if (r.win) w++; else l++; m += r.margin; }); return { w: w, l: l, g: list.length, margin: list.length ? r1(m / list.length) : null }; }
    // top individual lines in this season's meetings (game score: PTS + 0.4 FG − 0.7 FGA − 0.4 (FTA − FT) + 0.7 ORB + 0.3 DRB + STL + 0.7 AST + 0.7 BLK − 0.4 PF − TOV)
    var top = [];
    seasonFinal.forEach(function (g) {
      var rec = d.Log.get(save, g.id); if (!rec) return;
      d.Log.box(rec).forEach(function (sd) {
        sd.lines.forEach(function (l) {
          if (!l.played) return;
          var gs = l.pts + 0.4 * l.fg - 0.7 * l.fga - 0.4 * (l.fta - l.ft) + 0.7 * l.orb + 0.3 * l.drb + l.stl + 0.7 * l.ast + 0.7 * l.blk - 0.4 * l.pf - l.tov;
          top.push({ gameId: g.id, date: g.date, teamId: sd.teamId, playerId: l.playerId, name: l.name, pts: l.pts, reb: l.reb, ast: l.ast, gameScore: r1(gs) });
        });
      });
    });
    top.sort(function (x, y) { return y.gameScore - x.gameScore; });
    // all-time: the head-to-head records (scripts/head-to-head.js), one calculation for every screen
    var D = H.detail(save, aId, bId, { season: 'all', comp: 'combined' });
    function split(s) { return { w: s.w, l: s.l, g: s.g, margin: s.diff }; }
    var history = D.meetings.concat(H.results(save, aId, bId, { season: 'all', comp: 'playin' })).map(function (r) {
      return { gameId: r.gameId, date: r.date, phase: r.phase, home: r.home, opponentId: r.opponentId, us: r.us, them: r.them, win: r.win, margin: r.margin, ot: r.ot,
        seasonYear: r.seasonYear, postseason: r.comp !== 'regular', round: r.round, gameNumber: r.gameNumber, roundLabel: r.roundLabel || (r.comp === 'playin' ? 'Play-In' : null) };
    }).sort(function (x, y) { return x.date < y.date ? 1 : x.date > y.date ? -1 : (x.gameId < y.gameId ? 1 : -1); });
    var P = D.playoffs;
    return {
      season: { meetings: season.map(function (g) { return g.status === 'final' ? resultOf(g, aId) : { gameId: g.id, date: g.date, phase: g.phase, home: g.homeId === aId, upcoming: true, status: g.status }; }), record: tally(seasonFinal) },
      allTime: { regular: split(D.splits.regular), postseason: split(D.splits.playoffs), playin: split(D.splits.playin), since: D.coverage.first,
        series: { played: P.played, won: P.won, lost: P.lost, ongoing: P.ongoing.length }, streak: D.summary.streak },
      last: history[0] || null,
      last5: history.slice(0, 5),
      // every completed meeting on record, newest first (regular season and postseason kept apart by phase)
      history: history,
      top: top.slice(0, 5)
    };
  }

  // [id, label, source, format]: per-game box stats and season advanced stats (HDCareerStats.line)
  var LEADER_STATS = [
    ['pts', 'Points', 'pg', 'n1'], ['trb', 'Rebounds', 'pg', 'n1'], ['ast', 'Assists', 'pg', 'n1'], ['stl', 'Steals', 'pg', 'n1'],
    ['blk', 'Blocks', 'pg', 'n1'], ['tp', '3-pointers made', 'pg', 'n1'], ['mp', 'Minutes', 'pg', 'n1'],
    ['per', 'PER', 'adv', 'n1'], ['ts', 'True shooting %', 'adv', 'pct'], ['ws48', 'Win shares / 48', 'adv', 'n3'], ['bpm', 'Box plus-minus', 'adv', 's1']
  ].map(function (x) { return { id: x[0], label: x[1], source: x[2], fmt: x[3] }; });
  /**
   * Leaders among the current roster with this team this season (regular season, then the postseason if
   * that's all there is): per stat the top three, each with game-day availability. Minimum games = 30% of
   * the most anyone has played.
   */
  function leaders(save, teamId, opts) {
    opts = opts || {};
    var d = deps(), Y = opts.season || save.calendar.seasonYear, roster = (save.players || []).filter(function (p) { return p.teamId === teamId; });
    var date = opts.date || save.calendar.currentDate;
    if (d.Sn.compareDates(date, save.calendar.currentDate) < 0) date = save.calendar.currentDate;
    var b = d.LS.bucket(save, Y, 'regular', false), type = 'regular';
    if ((!b || !Object.keys(b.c.players).length) && d.LS.bucket(save, Y, 'playoffs', false)) { b = d.LS.bucket(save, Y, 'playoffs', false); type = 'playoffs'; }
    if (!b) return { type: type, rows: [], minGames: 0 };
    var lines = roster.map(function (p) {
      var ss = (b.c.players[p.id] || []).filter(function (s) { return s.seasonYear === Y && s.teamId === teamId && s.g > 0; });
      if (!ss.length) return null;
      var L = d.CS.line(b.c, ss), inj = d.Inj.status(save, p, date), ml = !inj && onLeave(save, p, date), su = !inj && !ml && d.Inj.isOut(save, p, date);
      return { id: p.id, name: nameOf(p), position: p.position, portrait: p.portrait || null, g: L.totals.g, pg: L.perGame, adv: L.advanced,
        status: ml || su ? 'out' : !inj ? 'available' : inj.dayToDay ? 'day-to-day' : 'out', injury: ml ? 'Maternity leave' : su ? 'Suspended' : inj ? inj.label : null };
    }).filter(Boolean);
    var maxG = lines.reduce(function (m, x) { return Math.max(m, x.g); }, 0), minG = Math.max(1, Math.floor(maxG * 0.3));
    var pool = lines.filter(function (x) { return x.g >= minG; });
    function val(x, s) { var v = x[s.source][s.id]; return typeof v === 'number' && isFinite(v) ? v : null; }
    return { type: type, minGames: minG, rows: LEADER_STATS.map(function (s) {
      var top = pool.filter(function (x) { return val(x, s) != null; }).sort(function (x, y) { return val(y, s) - val(x, s); }).slice(0, 3).map(function (x) {
        return { id: x.id, name: x.name, position: x.position, portrait: x.portrait, value: s.fmt === 'n1' || s.fmt === 's1' ? r1(val(x, s)) : val(x, s), g: x.g, status: x.status, injury: x.injury };
      });
      return { stat: s.id, label: s.label, fmt: s.fmt, player: top[0] || null, top: top };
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
      var inj = d.Inj.status(save, p, date), e = d.Energy.energyOf(p), ms = !inj ? leaveStatus(save, p, date) : null;
      return {
        id: p.id, name: nameOf(p), position: p.position, overall: p.overall,
        status: ms && ms.out ? 'out' : !inj ? 'available' : inj.dayToDay ? 'day-to-day' : 'out',
        injury: inj ? { text: inj.text, label: inj.label, returnDate: inj.returnDate, seasonEnding: inj.seasonEnding } : null,
        leave: ms && ms.out ? { label: ms.label, returnDate: ms.returnDate } : null,           // maternity leave: not an injury (scripts/maternity.js)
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

  var SLOT_NAME = { PG: 'point guard', SG: 'shooting guard', SF: 'small forward', PF: 'power forward', C: 'center' };
  var CAT_PHRASE = { inside: 'inside scoring', outside: 'outside shooting', playmaking: 'playmaking', defense: 'defense', rebounding: 'rebounding', athleticism: 'athleticism', mental: 'decision-making' };
  function list(xs) { return xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; }
  /** The categories where a replacement falls furthest short of the player they replace (≥ 5 points, two at most). */
  function categoryLoss(gone, rep) {
    function cat(p, keys) { var v = keys.map(function (k) { var a = p.attributes && p.attributes[k] != null ? p.attributes[k] : p.mental ? p.mental[k] : null; return a; }).filter(function (x) { return typeof x === 'number'; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }
    return deps().TC.catalog().map(function (c) { var a = cat(gone, c.keys), b = cat(rep, c.keys); return { id: c.id, gap: a != null && b != null ? a - b : 0 }; })
      .filter(function (x) { return x.gap >= 5 && CAT_PHRASE[x.id]; }).sort(function (x, y) { return y.gap - x.gap; }).slice(0, 2).map(function (x) { return CAT_PHRASE[x.id]; });
  }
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
      // shot defense: a defense that takes away open looks (or gives them up), from the contest levels (version 23+)
      var ol = row('sqOpenPct');
      if (ol) [[aId, 'rankA'], [bId, 'rankB']].forEach(function (x) {
        var rk = ol[x[1]], sixth = Math.ceil(N / 6);
        if (rk == null || st.sample[x[1] === 'rankA' ? 'a' : 'b'].g < 5) return;
        if (rk <= sixth) out.push({ kind: 'shotDefense', teamId: x[0], text: names[x[0]] + '’s defense takes away open looks: ' + ord(rk) + ' in the share of opponent shots that are open or wide open.' });
        else if (rk > N - sixth) out.push({ kind: 'shotDefense', teamId: other(x[0]), text: names[x[0]] + ' give up open looks: ' + ord(rk) + ' in the share of opponent shots that are open or wide open.' });
      });
      // defensive tracking: a defense that lives in passing lanes (deflections, version 24+)
      var dfl = row('dtDefl');
      if (dfl && dfl.edge) [[aId, 'rankA', 'a'], [bId, 'rankB', 'b']].forEach(function (x) {
        if (dfl.edge !== x[2] || st.sample[x[2]].dtGames < 5 || dfl[x[1]] > Math.ceil(N / 6)) return;
        out.push({ kind: 'deflections', teamId: x[0], text: names[x[0]] + ' get their hands on the ball: ' + ord(dfl[x[1]]) + ' in deflections per game.' });
      });
      // turnover production against the other side's ball security
      var force = row('oppTovPct'), give = row('tovPct'), third = Math.ceil(N / 3);
      [[aId, 'rankA', 'rankB'], [bId, 'rankB', 'rankA']].forEach(function (x) {
        if (force[x[1]] != null && give[x[2]] != null && force[x[1]] <= third && give[x[2]] > N - third)
          out.push({ kind: 'turnovers', teamId: x[0], text: names[x[0]] + ' force turnovers (' + ord(force[x[1]]) + ' in opponent turnover %), and ' + names[other(x[0])] + ' rank ' + ord(give[x[2]]) + ' in ball security.' });
      });
    }
    // 2. team ratings: the strongest edges of HDTeamCompare
    var cmp = d.TC.compare(save, aId, bId, { scope: 'rotation', mode: 'ready' });
    var EDGE = { inside: 'scoring inside against the other side’s rim protection', outside: 'outside shooting against the other side’s perimeter defense',
      glass: 'the offensive glass', ball: 'taking care of the ball against the other side’s pressure', size: 'size' };
    if (cmp) cmp.advantages.slice(0, 2).forEach(function (x) { out.push({ kind: 'ratings', teamId: x.teamId, text: 'On paper (player ratings), ' + names[x.teamId] + ' have the edge in ' + (EDGE[x.id] || x.label.toLowerCase()) + '.' }); });
    if (cmp && st && st.sample.a.g >= CONFIG.minGames && st.sample.b.g >= CONFIG.minGames) {
      // ratings and results that point opposite ways (theory vs this season's games)
      [['defense', 'drtg', 'defensive', 'Defensive Rating'], ['outside', 'tpPct', 'outside-shooting', '3P%']].forEach(function (x) {
        var c = cmp.categories.filter(function (k) { return k.id === x[0]; })[0], r = row(x[1]);
        if (!c || !r || !r.edge || c.a == null || c.b == null || Math.abs(c.a - c.b) < 2) return;
        var onPaper = c.a > c.b ? aId : bId, inGames = r.edge === 'a' ? aId : bId;
        if (onPaper !== inGames) out.push({ kind: 'contrast', teamId: null, text: names[onPaper] + ' have the stronger ' + x[2] + ' ratings, but ' + names[inGames] + ' have posted the better ' + x[3] + ' this season.' });
      });
    }
    if (cmp) {
      var ba = cmp.construction.a.benchOverall, bb = cmp.construction.b.benchOverall;
      if (ba != null && bb != null && Math.abs(ba - bb) >= 3) {
        var deep = ba > bb ? aId : bId;
        out.push({ kind: 'bench', teamId: deep, text: names[deep] + ' have the stronger bench (reserves’ minutes-weighted overall ' + Math.round(Math.max(ba, bb)) + ' vs ' + Math.round(Math.min(ba, bb)) + ').' });
      }
      var spots = {}; spots[aId] = []; spots[bId] = [];
      cmp.matchups.forEach(function (m) { if (m.edgeTeamId) spots[m.edgeTeamId].push(m.slot); });
      [aId, bId].forEach(function (id) {
        if (spots[id].length >= 3) out.push({ kind: 'positions', teamId: id, text: 'In the projected starting matchups, ' + names[id] + ' have the edge ' + (spots[id].length === d.TC.POSITIONS.length ? 'at every position' : 'at ' + list(spots[id])) + '.' });
      });
    }
    // 3. form
    [aId, bId].forEach(function (id) {
      var f = form(save, id);
      if (f.streak && f.streak.count >= CONFIG.streak) out.push({ kind: 'form', teamId: f.streak.type === 'W' ? id : other(id), text: names[id] + (f.streak.type === 'W' ? ' have won ' : ' have lost ') + f.streak.count + ' straight.' });
      else if (f.last10 && f.last10.g === 10 && (f.last10.w >= 8 || f.last10.w <= 2)) out.push({ kind: 'form', teamId: f.last10.w >= 8 ? id : other(id), text: names[id] + ' are ' + f.last10.w + '–' + f.last10.l + ' in their last 10.' });
    });
    // 4. rest and injuries
    if (g && d.S.context) [aId, bId].forEach(function (id) {
      var c = d.S.context(save, g, id);
      if (!c || c.backToBack !== 'second') return;
      var o = d.S.context(save, g, other(id)), rest = o && o.restDays >= 1 ? ', while ' + names[other(id)] + ' have had ' + o.restDays + (o.restDays === 1 ? ' day' : ' days') + ' of rest' : '';
      out.push({ kind: 'rest', teamId: other(id), text: names[id] + ' are on the second night of a back-to-back' + rest + '.' });
    });
    [aId, bId].forEach(function (id) {
      var av = availability(save, id, g), out0 = av.out.filter(function (r) { return r.status === 'out'; });
      if (!out0.length) return;
      // a missing starter: who steps in, and what the team loses (the player against the replacement, by category)
      var base = d.TC.lineup(save, id, 'baseline'), ready = d.TC.lineup(save, id, 'ready'), slotOf = {};
      d.TC.POSITIONS.forEach(function (k) { if (base.starters[k]) slotOf[base.starters[k]] = k; });
      var said = {};
      out0.filter(function (r) { return slotOf[r.id]; }).sort(function (x, y) { return y.overall - x.overall; }).slice(0, 2).forEach(function (r) {
        var k = slotOf[r.id], repId = ready.starters[k], rep = repId ? (save.players || []).filter(function (p) { return p.id === repId; })[0] : null;
        var gone = (save.players || []).filter(function (p) { return p.id === r.id; })[0];
        var lost = gone && rep ? categoryLoss(gone, rep) : [];
        out.push({ kind: 'injury', teamId: other(id), text: names[id] + ' will be without their starting ' + (SLOT_NAME[k] || k) + ', ' + r.name + ' (' + r.overall + ')' +
          (lost.length ? ', potentially reducing their ' + list(lost) : '') + (rep ? '; ' + nameOf(rep) + ' (' + rep.overall + ') projects to start.' : '.') });
        said[r.id] = true;
      });
      var hurt = out0.filter(function (r) { return !said[r.id] && r.overall >= CONFIG.injuryOverall; }).sort(function (a, b) { return b.overall - a.overall; });
      if (hurt.length) out.push({ kind: 'injury', teamId: other(id), text: names[id] + (Object.keys(said).length ? ' will also be without ' : ' will be without ') + hurt.slice(0, 2).map(function (r) { return r.name + ' (' + r.overall + ')'; }).join(' and ') + (hurt.length > 2 ? ' and ' + (hurt.length - 2) + ' more' : '') + '.' });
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

  /* --- glossary and table sorting (pure: no save) --------------------------------------------------- */

  var GLOSSARY = {
    pts: 'Points scored per game.',
    oppPts: 'Points allowed per game. Lower is better.',
    margin: 'Average point differential: points scored minus points allowed, per game.',
    fgPct: 'Field-goal percentage: field goals made ÷ field goals attempted (2s and 3s).',
    tpPct: '3-point percentage: 3-pointers made ÷ 3-pointers attempted.',
    ftPct: 'Free-throw percentage: free throws made ÷ free throws attempted.',
    tp: '3-pointers made per game.',
    tpa: '3-point attempts per game. A style stat: more isn’t better or worse.',
    fta: 'Free-throw attempts per game.',
    reb: 'Total rebounds (offensive + defensive) per game.',
    trb: 'Total rebounds (offensive + defensive) per game.',
    orb: 'Offensive rebounds per game.',
    ast: 'Assists per game: passes that led directly to a made basket.',
    stl: 'Steals per game.',
    blk: 'Blocked shots per game.',
    tov: 'Turnovers per game. Lower is better.',
    pf: 'Personal fouls per game. Lower is better.',
    paint: 'Points scored in the paint per game (games with a full box score).',
    fastBreak: 'Fast-break points per game (games with a full box score).',
    second: 'Second-chance points per game: scored after an offensive rebound (games with a full box score).',
    bench: 'Points by players who didn’t start, per game. A style stat.',
    pace: 'Pace: possessions per 48 minutes. A style stat: faster isn’t better or worse.',
    ortg: 'Offensive rating: points scored per 100 possessions.',
    drtg: 'Defensive rating: points allowed per 100 possessions. Lower is better.',
    net: 'Net rating: offensive rating minus defensive rating (point differential per 100 possessions).',
    efg: 'Effective field-goal percentage: (FG + 0.5 × 3P) ÷ FGA, crediting a 3-pointer as 1.5 makes.',
    ts: 'True shooting percentage: points ÷ (2 × (FGA + 0.44 × FTA)), shooting efficiency including free throws.',
    tovPct: 'Turnover percentage: turnovers ÷ (FGA + 0.44 × FTA + turnovers), the share of possessions lost. Lower is better.',
    orbPct: 'Offensive rebound percentage: offensive rebounds ÷ (offensive rebounds + the opponent’s defensive rebounds).',
    drbPct: 'Defensive rebound percentage: defensive rebounds ÷ (defensive rebounds + the opponent’s offensive rebounds).',
    ftr: 'Free-throw rate: free-throw attempts ÷ field-goal attempts.',
    tpar: '3PA rate: 3-point attempts ÷ field-goal attempts, the share of shots from three. A style stat.',
    astRate: 'Assisted FG%: assists ÷ field goals made, the share of baskets that came off a pass. A style stat.',
    oppEfg: 'Opponent effective field-goal percentage allowed. Lower is better.',
    oppTovPct: 'Opponent turnover percentage: the share of the opponent’s possessions that end in a turnover.',
    sqWo: 'Wide-open field-goal attempts the opponent got per game: no defender close, often after a defensive breakdown. Lower is better.',
    sqOp: 'Open field-goal attempts allowed per game: a defender near but not bothering the shot. Lower is better.',
    sqCt: 'Contested field-goal attempts forced per game: a hand up, the shot altered.',
    sqHc: 'Heavily contested field-goal attempts forced per game: smothered, in the shooter’s face.',
    sqOpenPct: 'The share of the opponent’s field-goal attempts that were wide open or open. Lower is better.',
    sqOpen3: 'Wide-open and open three-point attempts allowed per game. Lower is better.',
    sqUncIn: 'Uncontested (wide-open) attempts at the rim and in close allowed per game. Lower is better.',
    sqFgWo: 'Opponent FG% on wide-open attempts. A style stat: how open a shot is depends on the defense; whether it goes in depends on the shooter.',
    sqFgOp: 'Opponent FG% on open attempts (a style stat, see wide open).',
    sqFgCt: 'Opponent FG% on contested attempts (a style stat, see wide open).',
    sqFgHc: 'Opponent FG% on heavily contested attempts (a style stat, see wide open).',
    dtDefl: 'Deflections per game: passes and dribbles tipped, steals included (the box score’s DEFL).',
    dtCon: 'Contests per game: field-goal attempts the defender of record contested or heavily contested, plus shots contested by a helper.',
    dtFto: 'Forced turnovers per game: steals plus charges drawn (a turnover names no other defender).',
    dtChg: 'Charges drawn per game: offensive fouls drawn by a defender planted in front of the ball.',
    dtHelp: 'Help rotations per game: a defender coming over on a drive or sending the double-team on a post-up. A style stat: it follows the scheme (Aggressive Help, Stay Home) as much as the defense.',
    dtClo: 'Closeouts per game: the next defender rotating to the open shooter in time after the help. A style stat, as help rotations.',
    dtBrk: 'Defensive breakdowns per game: a missed rotation or assignment, a late closeout, a defender lost on a screen. Lower is better.',
    mp: 'Minutes played per game.',
    per: 'Player Efficiency Rating: per-minute production adjusted for pace, league average 15.',
    ws48: 'Win shares per 48 minutes: the wins a player produced, per 48 minutes played. League average is about .100.',
    bpm: 'Box plus-minus: points per 100 possessions a player adds over a league-average player, from the box score.',
    energy: 'Energy today: how rested the player is going into the game (100% = fully rested), with its tier.',
    minutes: 'Projected minutes in the game-ready rotation (injured players out, energy counted).',
    starter: 'The position the player is projected to start at.'
  };
  function define(id) { return GLOSSARY[id] || null; }

  function sortStats(rows, sort) {
    var key = sort && sort.key || 'order', dir = sort && sort.dir === -1 ? -1 : 1;
    var list = rows.map(function (r, i) { return { r: r, i: i }; });
    function edgeVal(r) { return !r.better ? null : r.edge === 'a' ? 0 : r.edge === 'b' ? 2 : r.a == null || r.b == null ? null : 1; }
    function val(x) {
      var r = x.r;
      if (key === 'label') return r.label.toLowerCase();
      if (key === 'rankA') return r.rankA == null ? null : r.rankA;
      if (key === 'rankB') return r.rankB == null ? null : r.rankB;
      if (key === 'edge') return edgeVal(r);
      return x.i;
    }
    list.sort(function (x, y) {
      var a = val(x), b = val(y);
      if (a == null || b == null) return a == null && b == null ? x.i - y.i : a == null ? 1 : -1;   // missing values last either way
      var c = a < b ? -1 : a > b ? 1 : 0;
      if (!c && key === 'edge') c = (x.r.rankA == null ? 99 : x.r.rankA - (x.r.rankB || 0)) - (y.r.rankA == null ? 99 : y.r.rankA - (y.r.rankB || 0));   // biggest rank gap first
      return (c * dir) || (x.i - y.i);
    });
    return list.map(function (x) { return x.r; });
  }

  var STATUS_ORDER = { available: 0, 'day-to-day': 1, out: 2 };
  var SLOT_ORDER = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
  function sortAvailability(rows, sort) {
    var key = sort && sort.key || 'minutes', dir = sort && sort.dir === -1 ? -1 : 1;
    var list = rows.map(function (r, i) { return { r: r, i: i }; });
    function val(x) {
      var r = x.r;
      if (key === 'name') return (r.name || '').toLowerCase();
      if (key === 'status') return STATUS_ORDER[r.status] != null ? STATUS_ORDER[r.status] : 3;
      if (key === 'energy') return r.energy == null ? null : -r.energy;   // most rested first
      if (key === 'starter') return r.starter ? SLOT_ORDER[r.starter] : 5;
      return x.i;
    }
    list.sort(function (x, y) {
      var a = val(x), b = val(y);
      if (a == null || b == null) return a == null && b == null ? x.i - y.i : a == null ? 1 : -1;
      var c = a < b ? -1 : a > b ? 1 : 0;
      return (c * dir) || (x.i - y.i);
    });
    return list.map(function (x) { return x.r; });
  }

  return {
    GLOSSARY: GLOSSARY, define: define, sortStats: sortStats, sortAvailability: sortAvailability,
    WINDOWS: WINDOWS, COMPETITIONS: COMPETITIONS, CONFIG: CONFIG, STATS: STATS, LEADER_STATS: LEADER_STATS, teamStats: teamStats,
    game: game, header: header, stats: stats, seasons: seasons, form: form, headToHead: headToHead, leaders: leaders,
    availability: availability, ratingsVsResults: ratingsVsResults, analysis: analysis, filters: filters
  };
});
