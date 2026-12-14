/* ==========================================================================
   HOOPS DYNASTY — League Records and League History models. No DOM.
   Two record books: 'regular' (regular season) and 'postseason' (playoffs, Finals and the
   Play-In, which player profiles and career stats count inside the playoffs).

   SINGLE-GAME RECORDS (the only stored part)
     League box scores are pruned after two seasons (game-log.js), so the best single games
     are kept here as games finish (HDGameSim.finish, next to HDGameHighs):
       save.leagueRecords = { version, games: { book: { stat: [Entry] } }, partial: { book: [seasonYear] },
                              teams: { teamId: { book: { stat: [Entry] } } }, teamsPartial: { book: [seasonYear] } }
       Entry = [value, playerId, teamId, gameId, date, seasonYear]     best first, KEEP per stat
       (more when tied at the cut-off, never more than KEEP_MAX). `teams` is the same book per
       franchise (KEEP_TEAM, max KEEP_TEAM_MAX) for Team History's franchise records: the league
       list alone can't hold every franchise's top 10. Schema 42 (store version 2) added it,
       filled the same way as below; `teamsPartial` lists the seasons that fill couldn't see whole.
     Values are one box score line each (HDGameHighs.values: a game needs minutes > 0).
     Migration 40 → 41 fills it from the box scores the game log still keeps and, for older
     seasons, from HDGameHighs (each player's best game per season and competition, with the
     games that produced it). For those seasons a player's second-best big game of the season
     isn't known, so they are listed in `partial` and the UI says so.
   SINGLE-SEASON and CAREER RECORDS (derived from save.careerStats, never stored)
     Season: HDCareerStats.qualifiedValues per season (the league-leader minimums: games for
     per-game, shots for percentages, minutes for rate metrics, scaled to the season's games).
     Career: HDCareerStats.line over every season of the competition (Win Shares and VORP
     summed by the career-stats module). Retired players keep their records (career stats are
     kept by player id; names from players, free agents and retirees).
   TEAM RECORDS (derived from the schedule's results)
     Most / fewest regular-season wins (completed regular seasons only), longest winning and
     losing streaks (within one season / one postseason), highest-scoring game (a team's points),
     largest margin of victory, most championships (completed Finals).
   LEAGUE HISTORY
     One row per season: champion and Finals runner-up with the series score (only once the
     Finals end), best regular-season record (only once the regular season is complete; ties
     listed), the award winners frozen by HDAwards (save.awards.seasons[Y].winners), and the
     season's draft (draft year Y + 1) once it has been held.

     HDLeagueRecords.GAME_STATS / SEASON_STATS / CAREER_STATS / TEAM_RECORDS / BOOKS
     HDLeagueRecords.recordGame(save, rec)            store a finished game (idempotent)
     HDLeagueRecords.backfill(save)                   once (schema 41)
     HDLeagueRecords.backfillTeams(save)              once (schema 42): the per-franchise books
     HDLeagueRecords.gameRecords(save, book, stat, n, teamId?) -> { rows, partial }
     HDLeagueRecords.seasonRecords(save, book, key, n, teamId?) -> { rows }
     HDLeagueRecords.careerRecords(save, book, stat, n, teamId?) -> { rows }
     HDLeagueRecords.teamRecords(save, book, id, n, teamId?)   -> { rows }
   With teamId, every list is that franchise's alone: single games played for it, seasons and
   careers counting only what the player did for it (career-stats stints by team; season
   qualification uses the same minimums on that franchise's games), its own team records.
     HDLeagueRecords.history(save)                    -> [ season rows, newest first ]
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { CS: require('./career-stats.js'), GH: require('./game-highs.js'), GL: require('./game-log.js'), Standings: require('./standings.js'),
      Identity: require('./player-identity.js'), Season: require('./season.js') }
      : { CS: root.HDCareerStats, GH: root.HDGameHighs, GL: root.HDGameLog, Standings: root.HDStandings, Identity: root.HDPlayerIdentity, Season: root.HDSeason };
  });
  if (node) module.exports = api;
  else root.HDLeagueRecords = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cachedDeps = null;
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }

  var VERSION = 2, KEEP = 25, KEEP_MAX = 50, KEEP_TEAM = 10, KEEP_TEAM_MAX = 25;
  var BOOKS = [['regular', 'Regular Season'], ['postseason', 'Postseason']];
  var BOOK_OF_PHASE = { regular: 'regular', playoffs: 'postseason', finals: 'postseason', 'play-in': 'postseason' };
  var GH_COMPS = { regular: ['regular'], postseason: ['playoffs', 'playin'] };
  var CS_COMP = { regular: 'regular', postseason: 'playoffs' };
  // [key, label, title, format]
  var GAME_STATS = [['pts', 'Points', 'Points', 'n'], ['trb', 'Rebounds', 'Total rebounds', 'n'], ['ast', 'Assists', 'Assists', 'n'],
    ['stl', 'Steals', 'Steals', 'n'], ['blk', 'Blocks', 'Blocks', 'n'], ['tp', '3-Pointers', 'Three-pointers made', 'n'],
    ['fg', 'Field Goals', 'Field goals made', 'n'], ['ft', 'Free Throws', 'Free throws made', 'n'], ['mp', 'Minutes', 'Minutes played', 'd1']];
  var SEASON_STATS = [['tot.pts', 'Points', 'Total points', 'n'], ['tot.trb', 'Rebounds', 'Total rebounds', 'n'], ['tot.ast', 'Assists', 'Total assists', 'n'],
    ['tot.stl', 'Steals', 'Total steals', 'n'], ['tot.blk', 'Blocks', 'Total blocks', 'n'], ['tot.tp', '3-Pointers', 'Total three-pointers made', 'n'],
    ['pg.pts', 'PPG', 'Points per game', 'd1'], ['pg.trb', 'RPG', 'Rebounds per game', 'd1'], ['pg.ast', 'APG', 'Assists per game', 'd1'],
    ['pg.stl', 'SPG', 'Steals per game', 'd1'], ['pg.blk', 'BPG', 'Blocks per game', 'd1'],
    ['pct.fg', 'FG%', 'Field goal percentage', 'pct'], ['pct.tp', '3P%', 'Three-point percentage', 'pct'], ['pct.ft', 'FT%', 'Free throw percentage', 'pct'],
    ['adv.ts', 'TS%', 'True shooting percentage', 'pct'], ['adv.per', 'PER', 'Player efficiency rating', 'd1'], ['adv.ws', 'WS', 'Win Shares', 'd1'],
    ['adv.ws48', 'WS/48', 'Win Shares per 48 minutes', 'd3'], ['adv.bpm', 'BPM', 'Box Plus/Minus', 'd1'], ['adv.vorp', 'VORP', 'Value over replacement player', 'd1']];
  var CAREER_STATS = [['g', 'Games', 'Games played', 'n'], ['gs', 'Starts', 'Games started', 'n'], ['mp', 'Minutes', 'Minutes played', 'n'],
    ['pts', 'Points', 'Points', 'n'], ['trb', 'Rebounds', 'Total rebounds', 'n'], ['ast', 'Assists', 'Assists', 'n'], ['stl', 'Steals', 'Steals', 'n'],
    ['blk', 'Blocks', 'Blocks', 'n'], ['fg', 'Field Goals', 'Field goals made', 'n'], ['tp', '3-Pointers', 'Three-pointers made', 'n'],
    ['ft', 'Free Throws', 'Free throws made', 'n'], ['ws', 'Win Shares', 'Win Shares', 'd1'], ['vorp', 'VORP', 'Value over replacement player', 'd1']];
  var TEAM_RECORDS = {
    regular: [['mostWins', 'Most wins', 'Most regular-season wins (completed seasons)'], ['fewestWins', 'Fewest wins', 'Fewest regular-season wins (completed seasons)'],
      ['winStreak', 'Winning streak', 'Longest winning streak within a regular season'], ['loseStreak', 'Losing streak', 'Longest losing streak within a regular season'],
      ['highScore', 'Highest-scoring game', 'Most points by a team in a game'], ['margin', 'Largest margin', 'Largest margin of victory'],
      ['titles', 'Championships', 'Most league championships']],
    postseason: [['winStreak', 'Winning streak', 'Longest winning streak within one postseason'], ['highScore', 'Highest-scoring game', 'Most points by a team in a postseason game'],
      ['margin', 'Largest margin', 'Largest postseason margin of victory'], ['titles', 'Championships', 'Most league championships']]
  };

  /* --- the single-game store ----------------------------------------------------------------- */

  function ensure(save) {
    if (!save.leagueRecords || typeof save.leagueRecords !== 'object') save.leagueRecords = { version: VERSION, games: {}, partial: {} };
    var r = save.leagueRecords;
    if (!r.games || typeof r.games !== 'object') r.games = {};
    if (!r.partial || typeof r.partial !== 'object') r.partial = {};
    if (!r.teams || typeof r.teams !== 'object') r.teams = {};
    if (!r.teamsPartial || typeof r.teamsPartial !== 'object') r.teamsPartial = {};
    BOOKS.forEach(function (b) {
      if (!Array.isArray(r.teamsPartial[b[0]])) r.teamsPartial[b[0]] = [];
      if (!r.games[b[0]]) r.games[b[0]] = {};
      GAME_STATS.forEach(function (s) { if (!Array.isArray(r.games[b[0]][s[0]])) r.games[b[0]][s[0]] = []; });
      if (!Array.isArray(r.partial[b[0]])) r.partial[b[0]] = [];
    });
    return r;
  }
  function teamBook(r, teamId, book) {
    var t = r.teams[teamId] || (r.teams[teamId] = {});
    var b = t[book] || (t[book] = {});
    GAME_STATS.forEach(function (s) { if (!Array.isArray(b[s[0]])) b[s[0]] = []; });
    return b;
  }
  function insert(list, e, keep, max) {
    keep = keep || KEEP; max = max || KEEP_MAX;
    if (!(e[0] > 0)) return false;
    if (list.some(function (x) { return x[1] === e[1] && x[3] === e[3]; })) return false;   // this player's game is in already
    var cut = list.length >= keep ? list[keep - 1][0] : -Infinity;
    if (e[0] < cut) return false;
    list.push(e);
    list.sort(function (a, b) { return b[0] - a[0] || (a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : 0); });   // ties: the earlier game first
    if (list.length > keep) {
      var c = list[keep - 1][0], n = keep;
      while (n < list.length && list[n][0] === c && n < max) n++;
      list.length = n;
    }
    return true;
  }
  function insertBoth(r, book, stat, e, leagueToo) {
    if (leagueToo) insert(r.games[book][stat], e);
    if (e[2]) insert(teamBook(r, e[2], book)[stat], e, KEEP_TEAM, KEEP_TEAM_MAX);
  }
  function recordGame(save, rec, opts) {
    var book = rec && BOOK_OF_PHASE[rec.phase];
    if (!book || !rec.teams) return { recorded: false, reason: 'not a record-book game' };
    var r = ensure(save), D = deps(), sides;
    try { sides = D.GL.box(rec); } catch (e) { return { recorded: false, reason: 'no box score' }; }
    sides.forEach(function (side, t) {
      side.lines.forEach(function (l) {
        var v = l.playerId ? D.GH.values(l) : null;
        if (!v) return;
        GAME_STATS.forEach(function (s) { insertBoth(r, book, s[0], [v[s[0]], l.playerId, rec.teams[t].id, rec.id, rec.date, rec.seasonYear], !(opts && opts.teamsOnly)); });
      });
    });
    return { recorded: true };
  }
  var byId = typeof WeakMap === 'function' ? new WeakMap() : { get: function () { return null; }, set: function () {} };   // season -> { id: game } (never stored)
  function scheduleGame(save, Y, id) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    if (!s) return null;
    var m = byId.get(s);
    if (!m || m.n !== s.games.length) { m = { n: s.games.length, ids: {} }; s.games.forEach(function (g) { m.ids[g.id] = g; }); byId.set(s, m); }
    return m.ids[id] || null;
  }
  /** Once (schema 41): from the box scores still kept, then each player's per-season bests (HDGameHighs). */
  function backfill(save, opts) {
    var r = ensure(save), games = save.gameLog && save.gameLog.games || {}, league = !(opts && opts.teamsOnly);
    Object.keys(games).forEach(function (id) { recordGame(save, games[id], opts); });
    var gh = save.gameHighs && save.gameHighs.players || {};
    Object.keys(gh).forEach(function (pid) {
      Object.keys(gh[pid]).forEach(function (key) {
        var parts = key.split('|'), Y = +parts[0], comp = parts[1];
        var book = GH_COMPS.regular.indexOf(comp) !== -1 ? 'regular' : GH_COMPS.postseason.indexOf(comp) !== -1 ? 'postseason' : null;
        if (!book) return;
        var rec = gh[pid][key];
        GAME_STATS.forEach(function (s) {
          var h = rec.h && rec.h[s[0]];
          if (!h || !(h[0] > 0)) return;
          h.slice(2).forEach(function (sid) {
            var id = sid.charAt(0) === 'g' && sid.indexOf('-') !== -1 ? sid : 'g' + Y + '-' + sid, g = scheduleGame(save, Y, id);
            if (!g) return;
            var both = [g.homeId, g.awayId], mine = (rec.t || []).filter(function (t) { return both.indexOf(t) !== -1; });
            insertBoth(r, book, s[0], [h[0], pid, mine.length === 1 ? mine[0] : null, id, g.date, Y], league);
          });
        });
      });
    });
    // seasons whose final games aren't all in the box scores still kept: only each player's season best is known
    Object.keys(save.schedule && save.schedule.seasons || {}).forEach(function (y) {
      var s = save.schedule.seasons[y];
      BOOKS.forEach(function (b) {
        var missing = (s.games || []).some(function (g) { return g.status === 'final' && BOOK_OF_PHASE[g.phase] === b[0] && !games[g.id]; });
        if (!missing) return;
        if (league && r.partial[b[0]].indexOf(+y) === -1) r.partial[b[0]].push(+y);
        if (r.teamsPartial[b[0]].indexOf(+y) === -1) r.teamsPartial[b[0]].push(+y);
      });
    });
    BOOKS.forEach(function (b) { r.partial[b[0]].sort(function (a, c) { return a - c; }); r.teamsPartial[b[0]].sort(function (a, c) { return a - c; }); });
    return true;
  }
  /** Once (schema 42): the per-franchise books, from the same sources (the league book is left alone). */
  function backfillTeams(save) { var r = ensure(save); r.version = VERSION; return backfill(save, { teamsOnly: true }); }
  function isValid(r) {
    if (!r || typeof r !== 'object' || r.version !== VERSION || !r.games || !r.partial || !r.teams || typeof r.teams !== 'object' || !r.teamsPartial) return false;
    function okList(l) { return Array.isArray(l) && l.every(function (e) { return Array.isArray(e) && e.length === 6 && typeof e[0] === 'number'; }); }
    return BOOKS.every(function (b) {
      var g = r.games[b[0]];
      return g && GAME_STATS.every(function (s) { return okList(g[s[0]]); }) && Array.isArray(r.partial[b[0]]) && Array.isArray(r.teamsPartial[b[0]]);
    }) && Object.keys(r.teams).every(function (t) {
      var x = r.teams[t];
      return x && typeof x === 'object' && Object.keys(x).every(function (b) { return (b === 'regular' || b === 'postseason') && GAME_STATS.every(function (s) { return x[b][s[0]] === undefined || okList(x[b][s[0]]); }); });
    });
  }

  /* --- helpers --------------------------------------------------------------------------------- */

  function findPlayer(save, pid) {
    var pools = [save.players, save.freeAgents, save.retiredPlayers];
    for (var i = 0; i < pools.length; i++) { var p = (pools[i] || []).filter(function (x) { return x.id === pid; })[0]; if (p) return p; }
    return null;
  }
  function nameOf(p) { var I = deps().Identity; return p ? (I && I.fullName ? I.fullName(p) : [p.firstName, p.lastName].join(' ')) : 'Unknown player'; }
  function playerInfo(save, pid) { var p = findPlayer(save, pid); return { id: pid, name: nameOf(p), portrait: p ? p.portrait || null : null, retired: !!(p && (save.retiredPlayers || []).indexOf(p) !== -1) }; }
  function seasonTeam(save, Y, id) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y], snap = s && s.teams && s.teams[id];
    var t = (save.teams || []).filter(function (x) { return x.id === id; })[0];
    return snap ? { id: id, fullName: snap.fullName, abbreviation: snap.abbreviation, logo: snap.logo } : t ? { id: id, fullName: t.fullName, abbreviation: t.abbreviation, logo: t.logo } : null;
  }
  // competition ranks: ties share a rank
  function ranked(list, n) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var rank = i && list[i].value === list[i - 1].value ? out[i - 1].rank : i + 1;
      if (rank > n) break;
      out.push(Object.assign({ rank: rank }, list[i]));
    }
    return out;
  }
  function years(save) { return Object.keys(save.schedule && save.schedule.seasons || {}).map(Number).sort(function (a, b) { return a - b; }); }

  /* --- player records ------------------------------------------------------------------------- */

  function gameRecords(save, book, stat, n, teamId) {
    var r = save.leagueRecords || ensure(save);
    var src = teamId ? (r.teams && r.teams[teamId] && r.teams[teamId][book]) : r.games[book], list = (src && src[stat]) || [];
    var rows = ranked(list.map(function (e) {
      var g = scheduleGame(save, e[5], e[3]);
      return { value: e[0], player: playerInfo(save, e[1]), teamId: e[2], team: e[2] ? seasonTeam(save, e[5], e[2]) : null, gameId: e[3], date: e[4], seasonYear: e[5],
        opponent: g && e[2] ? seasonTeam(save, e[5], g.homeId === e[2] ? g.awayId : g.homeId) : null, home: g ? g.homeId === e[2] : null };
    }), n || 10);
    return { rows: rows, partial: ((teamId ? r.teamsPartial && r.teamsPartial[book] : r.partial[book]) || []).slice() };
  }

  var seasonMemo = { id: null, data: {} };
  function seasonValues(save, Y, comp, teamId) {
    var cur = save.calendar.seasonYear, k = Y + '|' + comp + '|' + (teamId || '');
    if (seasonMemo.id !== save.id) seasonMemo = { id: save.id, data: {} };
    if (Y < cur && seasonMemo.data[k]) return seasonMemo.data[k];
    var v = deps().CS.qualifiedValues(save, Y, comp, teamId || null);
    if (Y < cur) seasonMemo.data[k] = v;
    return v;
  }
  function teamsOf(save, pid, Y, comp) {
    var c = save.careerStats && save.careerStats.players && save.careerStats.players[pid] || [];
    return c.filter(function (s) { return s.seasonYear === Y && s.competition === comp; }).map(function (s) { return s.teamId; }).filter(function (t, i, a) { return t && a.indexOf(t) === i; });
  }
  function seasonRecords(save, book, key, n, teamId) {
    var comp = CS_COMP[book], all = [];
    years(save).forEach(function (Y) {
      if (teamId && !(save.schedule.seasons[Y].teams || {})[teamId]) return;
      (seasonValues(save, Y, comp, teamId)[key] || []).forEach(function (x) { all.push({ pid: x.pid, value: x.v, seasonYear: Y }); });
    });
    all.sort(function (a, b) { return b.value - a.value || a.seasonYear - b.seasonYear; });
    return { rows: ranked(all.slice(0, (n || 10) * 3), n || 10).map(function (x) {
      var tids = teamId ? [teamId] : teamsOf(save, x.pid, x.seasonYear, comp);
      return Object.assign(x, { player: playerInfo(save, x.pid), teams: tids.map(function (t) { return seasonTeam(save, x.seasonYear, t); }).filter(Boolean),
        current: x.seasonYear === save.calendar.seasonYear });
    }) };
  }

  var careerMemo = { id: null, n: -1, lines: {} };
  function careerLines(save, comp, teamId) {
    var c = save.careerStats, n = c && c.games ? Object.keys(c.games).length : 0, k = comp + '|' + (teamId || '');
    if (careerMemo.id !== save.id || careerMemo.n !== n) careerMemo = { id: save.id, n: n, lines: {} };
    if (careerMemo.lines[k]) return careerMemo.lines[k];
    var CS = deps().CS, out = [];
    Object.keys(c && c.players || {}).forEach(function (pid) {
      var st = c.players[pid].filter(function (s) { return s.competition === comp && (!teamId || s.teamId === teamId); });
      if (!st.length) return;
      var l = CS.line(c, st), seasons = st.map(function (s) { return s.seasonYear; }).filter(function (y, i, a) { return a.indexOf(y) === i; }).sort();
      out.push({ pid: pid, t: l.totals, d: l.derived, a: l.advanced, from: seasons[0], to: seasons[seasons.length - 1], seasons: seasons.length });
    });
    careerMemo.lines[k] = out;
    return out;
  }
  function careerRecords(save, book, stat, n, teamId) {
    var lines = careerLines(save, CS_COMP[book], teamId);
    var all = lines.map(function (x) {
      var v = stat === 'trb' ? x.d.trb : stat === 'ws' || stat === 'vorp' ? x.a[stat] : x.t[stat];
      return v == null || !isFinite(v) ? null : { pid: x.pid, value: v, from: x.from, to: x.to, seasons: x.seasons, games: x.t.g };
    }).filter(Boolean);
    all.sort(function (a, b) { return b.value - a.value || (a.pid < b.pid ? -1 : 1); });
    return { rows: ranked(all.slice(0, (n || 10) * 3), n || 10).map(function (x) { return Object.assign(x, { player: playerInfo(save, x.pid) }); }) };
  }

  /* --- team records ------------------------------------------------------------------------------- */

  function isFinal(g) { return g.status === 'final' && typeof g.homeScore === 'number' && typeof g.awayScore === 'number'; }
  function sortGames(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1 : 0; }
  function champions(save) {
    var out = {}, last = {};
    years(save).forEach(function (Y) { var s = save.schedule.seasons[Y], c = s.postseason && s.postseason.champion; if (c) { out[c] = (out[c] || 0) + 1; last[c] = Y; } });
    return { count: out, last: last };
  }
  function teamRecords(save, book, id, n, teamId) {
    n = n || 10;
    var rows = [];
    if (id === 'titles' && teamId) return { rows: [] };              // a franchise's titles are in its header
    if (id === 'titles') {
      var ch = champions(save);
      rows = Object.keys(ch.count).map(function (t) { return { teamId: t, team: seasonTeam(save, ch.last[t], t), value: ch.count[t], seasonYear: ch.last[t] }; });
      rows.sort(function (a, b) { return b.value - a.value || a.seasonYear - b.seasonYear; });
      return { rows: ranked(rows, n) };
    }
    var inBook = function (g) { return book === 'regular' ? g.phase === 'regular' : BOOK_OF_PHASE[g.phase] === 'postseason'; };
    years(save).forEach(function (Y) {
      var s = save.schedule.seasons[Y], gs = (s.games || []).filter(function (g) { return inBook(g) && g.status !== 'canceled'; });
      var fin = gs.filter(isFinal).sort(sortGames);
      if (id === 'mostWins' || id === 'fewestWins') {
        if (!gs.length || fin.length !== gs.length) return;                    // completed regular seasons only
        var st = deps().Standings.compute(save, Y);
        Object.keys(st.teams).forEach(function (t) { rows.push({ teamId: t, team: seasonTeam(save, Y, t), value: st.teams[t].w, w: st.teams[t].w, l: st.teams[t].l, seasonYear: Y }); });
      } else if (id === 'winStreak' || id === 'loseStreak') {
        var run = {}, want = id === 'winStreak';
        function close(t) { var x = run[t]; if (x && x.n > 0) rows.push({ teamId: t, team: seasonTeam(save, Y, t), value: x.n, from: x.from, to: x.to, seasonYear: Y, open: !!x.open }); run[t] = null; }
        fin.forEach(function (g) {
          [[g.homeId, g.homeScore > g.awayScore], [g.awayId, g.awayScore > g.homeScore]].forEach(function (p) {
            var t = p[0], hit = p[1] === want;
            if (hit) { var x = run[t] || (run[t] = { n: 0, from: g.date }); x.n++; x.to = g.date; }
            else close(t);
          });
        });
        Object.keys(run).forEach(function (t) { if (run[t]) { run[t].open = fin.length < gs.length; close(t); } });
      } else if (id === 'highScore' || id === 'margin') {
        fin.forEach(function (g) {
          if (id === 'highScore') {
            [[g.homeId, g.homeScore, g.awayId, g.awayScore], [g.awayId, g.awayScore, g.homeId, g.homeScore]].forEach(function (p) {
              rows.push({ teamId: p[0], team: seasonTeam(save, Y, p[0]), value: p[1], gameId: g.id, date: g.date, seasonYear: Y, opponent: seasonTeam(save, Y, p[2]), score: p[1] + '–' + p[3], ot: g.ot || 0 });
            });
          } else {
            var hw = g.homeScore > g.awayScore, w = hw ? g.homeId : g.awayId, l = hw ? g.awayId : g.homeId;
            rows.push({ teamId: w, team: seasonTeam(save, Y, w), value: Math.abs(g.homeScore - g.awayScore), gameId: g.id, date: g.date, seasonYear: Y, opponent: seasonTeam(save, Y, l),
              score: Math.max(g.homeScore, g.awayScore) + '–' + Math.min(g.homeScore, g.awayScore) });
          }
        });
      }
    });
    if (teamId) rows = rows.filter(function (x) { return x.teamId === teamId; });
    var asc = id === 'fewestWins';
    rows.sort(function (a, b) { return (asc ? a.value - b.value : b.value - a.value) || a.seasonYear - b.seasonYear || ((a.date || '') < (b.date || '') ? -1 : 1); });
    return { rows: ranked(rows, n) };
  }

  /* --- league history --------------------------------------------------------------------------- */

  // season Y's draft is held in June of Y + 1 (the draft year)
  function draftDone(save, D) {
    var y = save.draft && save.draft.years && save.draft.years[D];
    if (y && y.status === 'complete') return true;
    return (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).some(function (p) { return p.draft && !p.draft.undrafted && p.draft.year === D; });
  }
  var AWARD_COLS = ['MVP', 'DPOY', 'ROY', 'SMOY', 'MIP', 'COTY', 'EOTY'];
  function history(save) {
    var D = deps();
    return years(save).slice().reverse().map(function (Y) {
      var s = save.schedule.seasons[Y], reg = (s.games || []).filter(function (g) { return g.phase === 'regular' && g.status !== 'canceled'; });
      var regDone = reg.length > 0 && reg.every(isFinal);
      var champ = s.postseason && s.postseason.champion || null, fin = null;
      if (champ) {
        var f = (s.series || []).filter(function (x) { return x.round === 'finals' && x.winnerId === champ; })[0];
        if (f) {
          var ru = f.winnerId === f.topId ? f.bottomId : f.topId, w = f.wins || {};
          fin = { runnerUp: ru, runnerUpTeam: seasonTeam(save, Y, ru), score: (w[champ] || 0) + '–' + (w[ru] || 0) };
        }
      }
      var best = null;
      if (regDone) {
        var st = D.Standings.compute(save, Y), top = null;
        Object.keys(st.teams).forEach(function (t) { var r = st.teams[t]; if (!top || r.w > top) top = r.w; });
        best = Object.keys(st.teams).filter(function (t) { return st.teams[t].w === top; }).sort().map(function (t) { return { teamId: t, team: seasonTeam(save, Y, t), w: st.teams[t].w, l: st.teams[t].l }; });
      }
      var aw = save.awards && save.awards.seasons && save.awards.seasons[Y], winners = {};
      if (aw && aw.finalized) AWARD_COLS.forEach(function (k) { if (aw.winners && aw.winners[k]) winners[k] = aw.winners[k]; });
      return { seasonYear: Y, current: Y === save.calendar.seasonYear, regularComplete: regDone, champion: champ, championTeam: champ ? seasonTeam(save, Y, champ) : null,
        finals: fin, best: best, awards: winners, awardsFinal: !!(aw && aw.finalized), postseasonStarted: !!(s.postseason && s.postseason.generated),
        draftYear: draftDone(save, Y + 1) ? Y + 1 : null };
    });
  }

  return { VERSION: VERSION, KEEP: KEEP, BOOKS: BOOKS, BOOK_OF_PHASE: BOOK_OF_PHASE, GAME_STATS: GAME_STATS, SEASON_STATS: SEASON_STATS, CAREER_STATS: CAREER_STATS,
    TEAM_RECORDS: TEAM_RECORDS, AWARD_COLS: AWARD_COLS, KEEP_TEAM: KEEP_TEAM, ensure: ensure, recordGame: recordGame, backfill: backfill, backfillTeams: backfillTeams, isValid: isValid,
    gameRecords: gameRecords, seasonRecords: seasonRecords, careerRecords: careerRecords, teamRecords: teamRecords, history: history };
});
